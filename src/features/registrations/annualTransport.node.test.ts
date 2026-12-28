import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {base64url, compactDecrypt, CompactEncrypt, exportJWK, generateKeyPair} from 'jose';
import {checkAnnualAuthorization, profiles, saveProfile} from './annual';
import {annualRequest} from './annualTransport';

const url = '/api/account/v1/registrations/annual';
const kid = 'synthetic';
const subject = crypto.randomUUID();
const sessionId = 'd'.repeat(64);
const action = 'annual_self';
const encoder = new TextEncoder();
let pair: Awaited<ReturnType<typeof generateKeyPair>>;
let jwk: Awaited<ReturnType<typeof exportJWK>>;

beforeAll(async () => {
  pair = await generateKeyPair('RSA-OAEP-256', {modulusLength: 3072});
  jwk = await exportJWK(pair.publicKey);
}, 60000);
afterEach(() => { vi.unstubAllGlobals(); });

type Reply = (payload: Record<string, unknown>) => {status?: number; payload: unknown};
function setup(scenario = '', waitForCookie?: Promise<void>, reply?: Reply, serverOffset = 600) {
  const controller = new AbortController();
  const auth = {getAccessToken: vi.fn(async (): Promise<string | null> => 'synthetic'), refreshAfterUnauthorized: vi.fn()};
  const messages = new Set<string>();
  const keys = new Set<string>();
  const requests: {path: string; init: RequestInit}[] = [];
  const now = Math.floor(Date.now() / 1000) + serverOffset;
  const server = vi.fn(async (path: string, init: RequestInit) => {
    requests.push({path, init});
    if (path === '/api/account/v1/csrf-token') {
      await waitForCookie;
      init.signal?.throwIfAborted();
      return Response.json({csrf_token: scenario === 'csrf' ? '' : 'proof'});
    }
    if (path === url + '/transport-key') {
      if (scenario === 'changed') auth.getAccessToken.mockResolvedValue('other');
      if (scenario === 'abort') controller.abort();
      return Response.json({version: 1, subject, sessionId, keyId: kid, expiresAt: now + (scenario === 'expired' ? 0 : 120),
        publicJwk: {...jwk, alg: 'RSA-OAEP-256', kid, use: 'enc'}}, {headers: {'X-HHC-Member-Server-Time': String(now)}});
    }
    if (scenario === 'lost') throw new Error('synthetic private detail');
    if (scenario === 'plaintext') return Response.json({subjectId: subject});
    if (scenario === 'oversized') return new Response('a'.repeat(128 * 1024 + 1), {headers: {'content-type': 'application/jose'}});
    const {protectedHeader, plaintext} = await compactDecrypt(String(init.body), pair.privateKey);
    expect(protectedHeader).toEqual({alg: 'RSA-OAEP-256', enc: 'A256GCM', typ: 'hhc-member-request+jwe', kid});
    const req = JSON.parse(new TextDecoder().decode(plaintext));
    expect(req).toMatchObject({version: 1, subject, sessionId, path, method: 'POST', precondition: null,
      issuedAt: now, expiresAt: now + 120, payload: {action: reply ? expect.any(String) : action, purpose: 'member_edit'}});
    messages.add(req.messageId);
    keys.add(req.responseKey);
    const custom = reply?.(req.payload);
    const status = custom?.status ?? (scenario === 'denied' ? 403 : 200);
    const response = {version: 1, subject, sessionId, method: 'POST', path, operationId: req.operationId,
      messageId: req.messageId, issuedAt: now, expiresAt: now + 120, status, etag: '',
      payload: custom?.payload ?? (status === 200 ? {subjectId: subject} : {error_code: 'ACC_DENIED'})};
    if (scenario in response) Object.assign(response, {[scenario]: 'wrong'});
    if (scenario === 'stale') response.expiresAt = now;
    if (scenario === 'switched') auth.getAccessToken.mockResolvedValue(null);
    const wire = await new CompactEncrypt(encoder.encode(JSON.stringify(response)))
      .setProtectedHeader({alg: 'dir', enc: 'A256GCM', typ: 'hhc-member-response+jwe'})
      .encrypt(scenario === 'key' ? new Uint8Array(32) : base64url.decode(req.responseKey));
    return new Response(wire, {status, headers: {'content-type': 'application/jose'}});
  });
  vi.stubGlobal('fetch', server);
  return {requests, messages, keys, auth, call: (payload: Record<string, unknown> = {action}) =>
    annualRequest(payload, auth, controller.signal)};
}

describe('annual www transport', () => {
  it('binds every encrypted exchange to its own message, response key, bearer and CSRF proof', async () => {
    const {call, requests, keys, messages} = setup();
    await expect(call()).resolves.toEqual({subjectId: subject});
    await expect(call({purpose: 'member_edit', action})).resolves.toEqual({subjectId: subject});
    expect(keys.size).toBe(2);
    expect(messages.size).toBe(2);
    expect(requests.map(r => r.path)).toEqual(Array(2).fill(['/api/account/v1/csrf-token', url + '/transport-key', url]).flat());
    for (const {path, init} of requests) {
      expect(init).toMatchObject({mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
        redirect: 'error', referrerPolicy: 'strict-origin', method: path === url ? 'POST' : 'GET'});
      const headers = new Headers(init.headers);
      if (path.startsWith(url)) expect(headers.get('Authorization')).toBe('Bearer synthetic');
      if (path === url) {
        expect(headers.get('X-CSRF-Token')).toBe('proof');
        expect(headers.get('Content-Type')).toBe('application/jose');
        expect(String(init.body)).not.toContain(action);
      }
    }
  });
  it('shares only the first cookie request, never the message or response key', async () => {
    const {call, requests, keys, messages} = setup();
    await Promise.all([call(), call(), call()]);
    expect(requests.filter(r => r.path.endsWith('/csrf-token'))).toHaveLength(1);
    expect(requests.filter(r => r.path === url)).toHaveLength(3);
    expect(keys.size).toBe(3);
    expect(messages.size).toBe(3);
  });

  it('cancels one waiter immediately without aborting another request', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const {auth, call, requests} = setup('', gate);
    const first = new AbortController();
    const pending = annualRequest({action}, auth, first.signal);
    const other = call();
    await vi.waitFor(() => expect(requests.map(r => r.path)).toEqual([
      '/api/account/v1/csrf-token', url + '/transport-key', url + '/transport-key',
    ]));
    first.abort();
    await expect(pending).rejects.toBe(first.signal.reason);
    expect(requests[0].init.signal?.aborted).toBe(false);
    release();
    await expect(other).resolves.toEqual({subjectId: subject});
    expect(requests.filter(r => r.path === url)).toHaveLength(1);
  });

  it('drops an abandoned lookup and allows a new request with the same login', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const {auth, call, requests} = setup('', gate);
    const first = new AbortController();
    const pending = annualRequest({action}, auth, first.signal);
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    first.abort();
    await expect(pending).rejects.toBe(first.signal.reason);
    expect(requests[0].init.signal?.aborted).toBe(true);
    const next = call();
    release();
    await expect(next).resolves.toEqual({subjectId: subject});
    expect(requests.filter(r => r.path.endsWith('/csrf-token'))).toHaveLength(2);
  });

  it('does not share a cookie lookup across bearer changes', async () => {
    const {auth, call, requests} = setup();
    await Promise.all([call(), annualRequest({action}, {...auth, getAccessToken: async () => 'different'}, new AbortController().signal)]);
    expect(requests.filter(r => r.path.endsWith('/csrf-token'))).toHaveLength(2);
  });

  it('clears shared failures without automatically retrying', async () => {
    const {call, requests} = setup('csrf');
    expect((await Promise.allSettled([call(), call()])).map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(requests.filter(r => r.path.endsWith('/csrf-token'))).toHaveLength(1);
    await expect(call()).rejects.toThrow();
    expect(requests.filter(r => r.path.endsWith('/csrf-token'))).toHaveLength(2);
    expect(requests.every(r => r.init.method === 'GET')).toBe(true);
  });

  it('requires explicit consent for the scoped general profile check', async () => {
    const body = {
      action: 'general_review', mode: 'live', subjectId: subject, fields: ['name'],
      eventId: crypto.randomUUID(), eventVersion: crypto.randomUUID(),
      programRevision: crypto.randomUUID(), surfaceRevision: crypto.randomUUID(),
    };
    const {call, requests} = setup('', undefined, (payload) => {
      expect(payload).toEqual({...body, dataUseConsent: true, purpose: 'member_edit'});
      return {payload: {available: ['name'], expiresAt: 42}};
    });
    await expect(call(body)).rejects.toThrow();
    await expect(call({...body, dataUseConsent: false})).rejects.toThrow();
    await expect(call({...body, mode: 'trial', dataUseConsent: true})).rejects.toThrow();
    expect(requests).toHaveLength(0);
    await expect(call({...body, dataUseConsent: true})).resolves.toEqual({available: ['name'], expiresAt: 42});
  });

  it('never sends a generic profile request, factor or oversized answer', async () => {
    const {call, requests} = setup();
    await expect(call({action: 'subjects'})).rejects.toThrow();
    await expect(call({action, purpose: 'registration'})).rejects.toThrow();
    await expect(call({action, toJSON: () => ({action: 'subjects'})})).rejects.toThrow();
    await expect(call({action, mfaCode: 'unused'})).rejects.toThrow();
    await expect(call({action, note: '字'.repeat(30000)})).rejects.toMatchObject({status: 413});
    expect(requests).toHaveLength(0);
  });
  it('requires a signed-in account before requesting CSRF or a key', async () => {
    const {auth, call, requests} = setup();
    auth.getAccessToken.mockResolvedValue(null);
    await expect(call()).rejects.toMatchObject({status: 401});
    expect(requests).toHaveLength(0);
  });
  it.each(['csrf', 'expired', 'changed', 'abort'])('stops before POST on %s', async scenario => {
    const {call, requests} = setup(scenario);
    await expect(call()).rejects.toThrow();
    expect(requests.some(request => request.path === url)).toBe(false);
  });
  it.each(['key', 'subject', 'sessionId', 'operationId', 'messageId', 'path', 'method', 'status', 'stale',
    'switched', 'plaintext', 'oversized', 'denied', 'lost'])('rejects %s without replay or disclosure', async scenario => {
    const {call, requests, auth} = setup(scenario);
    await expect(call()).rejects.toMatchObject({message: 'Annual registration request failed',
      status: scenario === 'denied' ? 403 : scenario === 'switched' ? 401 : 0});
    expect(requests.filter(request => request.path === url)).toHaveLength(1);
    expect(auth.refreshAfterUnauthorized).not.toHaveBeenCalled();
  });
});

describe('annual applicant profile', () => {
  const row = {eventId: crypto.randomUUID(), eventVersion: crypto.randomUUID(),
    programRevision: crypto.randomUUID(), surfaceRevision: crypto.randomUUID()};
  const signal = new AbortController().signal;
  const original = {registrationName: 'Sample Person', mobile: '+886900000000',
    gender: 'female', birthDate: '1990-01-01', email: 'synthetic@example.invalid'};
  const changed = {...original, mobile: '+886900000123'};
  it.each([-840, 600])('uses server time for review and submission (server offset %i)', async offset => {
    const operationId = crypto.randomUUID();
    const now = Math.floor(Date.now()/1000) + offset;
    let expiresAt = now + 100;
    const {auth, call} = setup('', undefined, body => {
      if (body.action === 'annual_self') return {payload: {subjectId: subject}};
      if (body.action === 'annual_review') return {payload: {...original, editable: original,
        basicVersion: crypto.randomUUID(), additionalVersion: crypto.randomUUID(),
        values: {phone: original.mobile}, expiresAt}};
      return {payload: {operationId, expiresAt}};
    }, offset);
    expect((await profiles(row, auth, signal)).editable).toEqual(original);
    const authorize = async (action: string) => {
      const result = await call({action, dataUseConsent: true, ...(action === 'annual_authorize_photo' && {imageBase64: 'AAAA'})});
      checkAnnualAuthorization(result as {operationId: string; expiresAt: number}, operationId);
    };
    for (const action of ['annual_authorize', 'annual_authorize_photo', 'annual_resume']) {
      await authorize(action);
    }
    expiresAt = now - 1;
    await expect(profiles(row, auth, signal)).rejects.toThrow();
    await expect(authorize('annual_resume')).rejects.toThrow();
  });

  it('keeps only unambiguous usable family profiles and ignores malformed passport prefill', async () => {
    const child = {kind:'child', subjectId:crypto.randomUUID(), registrationName:'Child',
      basicVersion:crypto.randomUUID(), additionalVersion:crypto.randomUUID()};
    const incomplete = {...child, subjectId:crypto.randomUUID(), missingFields:['birthday'],
      additionalVersion:'00000000-0000-0000-0000-000000000000'};
    const elder = {...child, kind:'elder', subjectId:crypto.randomUUID(), registrationName:'Elder'};
    const {auth} = setup('', undefined, body => body.action === 'annual_self' ? {payload:{subjectId:subject}} :
      {payload:{editable:original, registrationName:original.registrationName, values:{phone:original.mobile},
        basicVersion:crypto.randomUUID(), additionalVersion:crypto.randomUUID(), travelVersion:crypto.randomUUID(),
        expiresAt:Math.floor(Date.now()/1000)+100, passport:{}, dependents:[
          null, {...child,subjectId:subject}, child, {...child,registrationName:'Conflict'}, elder, incomplete,
          {...child,subjectId:crypto.randomUUID(),additionalVersion:undefined},
        ]}}, 0);
    for (const purpose of ['signup','picker'] as const) {
      const data = await profiles(row,auth,signal,purpose);
      expect(data.family.map(p=>p.subjectId)).toEqual([subject,elder.subjectId,incomplete.subjectId]);
      expect(data.passport).toBeUndefined();
      if (purpose==='signup') expect(data.family[0].travelVersion).toBeUndefined();
    }
  });

  function fixture(mode = '') {
    let written = false;
    const writes: Record<string, unknown>[] = [];
    const basicVersion = crypto.randomUUID();
    const additionalVersion = crypto.randomUUID();
    const next = crypto.randomUUID();
    const {auth, requests} = setup('', undefined, body => {
      if (body.action === 'annual_self') return {payload: {subjectId: subject}};
      if (body.action === 'annual_profile_update') {
        writes.push(body);
        if (mode === 'conflict') return {status: 412, payload: {error_code: 'ACC_CONFLICT'}};
        written = true;
        return {payload: {subjectId: subject, basicVersion: next, additionalVersion}};
      }
      if (body.action !== 'annual_review') throw Error();
      if (written && mode === 'lost') throw Error();
      const {registrationName, ...editable} = written && mode !== 'mismatch' ? changed : original;
      return {payload: {
        editable: mode === 'invalidFields' ? {...editable, birthDate:'2026-02-31', mobile:'bad', gender:'unknown'} :
          mode === 'missing' ? undefined : mode === 'transition'
          ? {...editable, familyName: 'Member', givenName: 'Example'} : editable,
        ...(mode === 'transition' && {dependents: [
          {kind: 'child', subjectId: crypto.randomUUID(), name: 'Display only', missingFields: ['name']},
          {kind: 'elder', subjectId: crypto.randomUUID(), name: 'Do not copy', registrationName: 'Event Name',
            basicVersion, additionalVersion},
        ]}),
        registrationName: mode === 'noNameContract' ? undefined : registrationName,
        values: {name: registrationName, phone: editable.mobile},
        expiresAt: Math.floor(Date.now() / 1000) + 100,
        basicVersion: mode === 'invalidVersion' ? 'bad' : written && mode !== 'race' ? next : mode === 'empty' ? undefined : basicVersion,
        additionalVersion: !written && mode === 'empty' ? undefined : additionalVersion,
        missingFields: !written && mode === 'empty' ? ['birthday'] : undefined,
        passportSync: mode === 'photo' ? undefined : {version: mode === 'bad' ? '' : null},
      }};
    }, 0);
    return {auth, requests, writes, basicVersion, additionalVersion, next};
  }
  it('writes only editable applicant data once, then reads back the new versions', async () => {
    const {auth, requests, writes, basicVersion, additionalVersion, next} = fixture();
    const initial = await profiles(row, auth, signal);
    expect(initial.editable).toEqual(original);
    expect(initial.passportSync).toEqual({version: null});
    const extra = {...changed, email: 'ignore@example.invalid', passportNumber: 'never'};
    const saved = await saveProfile(row, initial, extra, auth, signal);
    expect(saved.editable).toEqual(changed);
    expect(saved.family[0].basicVersion).toBe(next);
    expect(writes).toEqual([{action: 'annual_profile_update', purpose: 'member_edit', ...row,
      subjectId: subject, basicVersion, additionalVersion, updateProfile: true,
      editable: { mobile: changed.mobile,
        gender: 'female', birthDate: '1990-01-01'}}]);
    expect(requests.filter(r => r.path === url)).toHaveLength(5);
    expect(JSON.stringify(requests)).not.toContain(changed.mobile);
  });
  it('L13-9 reads the transition profile and sends exactly three member fields', async () => {
    const {auth,writes} = fixture('transition');
    const initial = await profiles(row, auth, signal);
    expect(initial.editable).toEqual(original);
    expect(initial.family.map(p=>p.registrationName)).toEqual(['Sample Person','','Event Name']);
    expect(JSON.stringify(initial)).not.toMatch(/familyName|givenName|Display only|Do not copy/);
    await saveProfile(row, initial, {...changed,registrationName:'For conference only'}, auth, signal);
    expect(writes).toHaveLength(1);
    expect(writes[0].editable).toEqual({gender:changed.gender,birthDate:changed.birthDate,mobile:changed.mobile});
  });
  it('uses explicit null preconditions if the applicant has no saved sections', async () => {
    const {auth, writes} = fixture('empty');
    const initial = await profiles(row, auth, signal);
    await saveProfile(row, initial, changed, auth, signal);
    expect(writes).toMatchObject([{basicVersion: null, additionalVersion: null}]);
  });
  it('refuses to write a dependent as the applicant', async () => {
    const {auth, writes} = fixture();
    const initial = await profiles(row, auth, signal);
    initial.family[0].kind = 'child';
    await expect(saveProfile(row, initial, changed, auth, signal)).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });
  it('leaves a photo-protected passport untouched and skips unchanged data', async () => {
    const {auth, writes} = fixture('photo');
    const initial = await profiles(row, auth, signal);
    expect(initial.passportSync).toBeUndefined();
    await expect(saveProfile(row, initial, original, auth, signal)).resolves.toBe(initial);
    expect(writes).toHaveLength(0);
  });
  it('leaves an unusable name blank without inferring it from display fields', async () => {
    const data = await profiles(row, fixture('noNameContract').auth, signal);
    expect(data.editable).toEqual({...original,registrationName:''});
  });
  it('clears unusable editable values but retains the verified email and name', async () => {
    const data = await profiles(row, fixture('invalidFields').auth, signal);
    expect(data.editable).toEqual({...original, mobile:'', gender:'', birthDate:''});
  });
  it('never offers passport sync with an invalid precondition', async () => {
    const data = await profiles(row, fixture('bad').auth, signal);
    expect(data.passportSync).toBeUndefined();
    expect(data.family[0].travelVersion).toBeUndefined();
  });
  it.each(['missing', 'invalidVersion'])('rejects a malformed editor response: %s', async mode => {
    await expect(profiles(row, fixture(mode).auth, signal)).rejects.toThrow();
  });
  it('does not replay or report a conflicting write as saved', async () => {
    const {auth, writes} = fixture('conflict');
    const initial = await profiles(row, auth, signal);
    await expect(saveProfile(row, initial, changed, auth, signal)).rejects.toMatchObject({status: 412});
    expect(writes).toHaveLength(1);
  });
  it.each(['lost', 'race', 'mismatch'])('distinguishes an acknowledged write from readback failure: %s', async mode => {
    const {auth, writes} = fixture(mode);
    const initial = await profiles(row, auth, signal);
    await expect(saveProfile(row, initial, changed, auth, signal)).rejects.toMatchObject({saved: true});
    expect(writes).toHaveLength(1);
  });
});

it('uses a separate encrypted endpoint for photo authorization and scanning', async () => {
  const imageBase64 = 'A'.repeat(160000);
  const {call, requests} = setup('', undefined, payload => ({payload:{received:payload.imageBase64===imageBase64}}));
  await expect(call({action:'annual_photo_scan',dataUseConsent:false,imageBase64})).rejects.toThrow();
  await expect(call({action:'annual_photo_scan',dataUseConsent:true})).rejects.toThrow();
  await expect(call({action:'annual_authorize'})).rejects.toThrow();
  await expect(call({action:'annual_authorize_photo',dataUseConsent:false,imageBase64})).rejects.toThrow();
  await expect(call({action:'annual_authorize', dataUseConsent:true, imageBase64})).rejects.toThrow();
  await expect(call({action:'annual_authorize_photo', dataUseConsent:true, imageBase64:'data:image/jpeg,...'})).rejects.toThrow();
  await expect(call({action:'annual_authorize_photo', dataUseConsent:true, imageBase64:'A'.repeat(2796204)})).rejects.toThrow();
  expect(requests).toHaveLength(0);
  await expect(call({action:'annual_authorize_photo', dataUseConsent:true, photoVersion:null, imageBase64})).resolves.toEqual({received:true});
  expect(requests.map(r=>r.path)).toEqual(['/api/account/v1/csrf-token',url+'/transport-key',url+'/passport-photo']);
  expect(requests.at(-1)?.init.body).not.toContain(imageBase64);
  await expect(call({action:'annual_photo_scan', dataUseConsent:true, imageBase64})).resolves.toEqual({received:true});
  expect(requests.at(-1)?.path).toBe(url+'/passport-photo');
  expect(requests.at(-1)?.init.body).not.toContain(imageBase64);
});

it.each([null, crypto.randomUUID()])('sends a reviewed photo version %s only for the applicant’s text correction', async photoVersion => {
  const personal = {kind: 'self', choice: 'office', updatePassport: true, passport: {passportGivenName: 'SAMPLE'}};
  const body = {action: 'annual_authorize', dataUseConsent: true, participants: [personal], photoVersion};
  const {requests, call} = setup('', undefined, payload => {
    expect(payload).toMatchObject(body);
    return {payload: {received: true}};
  });
  for (const invalid of [
    {action: 'annual_review'}, {photoVersion: 'wrong'}, {imageBase64: 'AAAA'},
    {participants: [{...personal, kind: 'child'}]}, {participants: [{...personal, updatePassport: false}]},
  ]) await expect(call({...body, ...invalid})).rejects.toThrow();
  expect(requests).toHaveLength(0);
  await expect(call(body)).resolves.toEqual({received: true});
  expect(requests.at(-1)?.path).toBe(url);
});

it('keeps self confirmation bound to the current encrypted annual ticket exchange', async () => {
  const revision = crypto.randomUUID();
  const body = {action: 'annual_ticket_confirm', subjectId: subject, eventId: crypto.randomUUID(),
    entryId: crypto.randomUUID(), revision, delegateToOffice: true, passportConfirmed: true};
  const {call, requests} = setup('', undefined, payload => {
    expect(payload).toMatchObject(body);
    return {payload: {revision, state: 'ready'}};
  });
  await expect(call(body)).resolves.toMatchObject({revision, state: 'ready'});
  expect(JSON.stringify(requests)).not.toContain(revision);
});

it('keeps emergency contact corrections inside the encrypted annual request', async () => {
  const emergencyContact = {name: 'Synthetic', phone: '+886900000000'};
  const body = {action: 'annual_emergency_update', subjectId: subject, eventId: crypto.randomUUID(),
    entryId: crypto.randomUUID(), participantId: crypto.randomUUID(), emergencyContact};
  const {call, requests} = setup('', undefined, payload => {
    expect(payload).toMatchObject(body);
    return {payload: {saved: true}};
  });
  await expect(call(body)).resolves.toEqual({saved: true});
  expect(JSON.stringify(requests)).not.toMatch(/Synthetic|886900000000/);
});

it('sends the confirmed passport version in the protected photo request and surfaces stale writes', async () => {
  const passportVersion = crypto.randomUUID();
  const {requests, call} = setup('', undefined, body => {
    expect(body.passportVersion).toBe(passportVersion);
    return {status: 412, payload: {}};
  });
  const photo = {action: 'annual_photo_supplement', dataUseConsent: true, samePassport: true, imageBase64: '_9j_2Q'};
  await expect(call(photo)).rejects.toMatchObject({status: 0});
  expect(requests).toHaveLength(0);
  await expect(call({...photo, passportVersion})).rejects.toMatchObject({status: 412});
  expect(requests.at(-1)?.path).toBe(url + '/passport-photo');
});
