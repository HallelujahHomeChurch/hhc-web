import {base64url, CompactEncrypt, compactDecrypt, importJWK} from 'jose';
import type {useAccountAuthorization} from '@/components/layout/AccountControl';
import {validId} from './registrationId';
import {accountSessionBaseUrlForBrowser} from '@/lib/account-origin';

const base = accountSessionBaseUrlForBrowser();
const path = base + '/registrations/annual';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal: true});
const actions = new Set([
  'annual_household',
  'annual_confirm_contact',
  'annual_guests',
  'annual_people',
  'annual_emergency_update',
  'annual_basic_update',
  'annual_event_passport',
  'annual_save_guest',
  'annual_self',
  'annual_review',
  'general_review',
  'annual_profile_update',
  'annual_authorize',
  'annual_authorize_photo',
  'annual_photo_stage',
  'annual_photo_scan',
  'annual_photo_preview',
  'annual_photo_source_preview',
  'annual_photo_supplement',
  'annual_photo_supplement_source_preview',
  'annual_resume',
  'annual_result',
  'annual_ticket_status',
  'annual_ticket_confirm',
  'annual_ticket_manual',
  'annual_ticket_amend',
]);

export class AnnualTransportError extends Error {
  constructor(readonly status = 0) {
    super('Annual registration request failed');
  }
}

function exact(value: unknown, fields: string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

async function read(response: Response, type: string, limit: number) {
  if (response.redirected || response.headers.get('content-type')?.split(';')[0] !== type || !response.body) {
    throw new AnnualTransportError(response.ok ? 0 : response.status);
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) return decoder.decode(bytes.subarray(0, size));
      if (size + value.length > limit) {
        void reader.cancel().catch(() => undefined);
        throw new AnnualTransportError();
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
    bytes.fill(0);
  }
}

const sameOrigin = {
  method: 'GET',
  mode: 'same-origin',
  credentials: 'same-origin',
  referrerPolicy: 'strict-origin',
  cache: 'no-store',
  redirect: 'error',
} satisfies RequestInit;

async function fetchCsrf(signal: AbortSignal) {
  const response = await fetch(base + '/csrf-token', {...sameOrigin, signal});
  if (!response.ok) throw new AnnualTransportError(response.status);
  const data: unknown = JSON.parse(await read(response, 'application/json', 4096));
  if (!exact(data, ['csrf_token']) || typeof data.csrf_token !== 'string' || !data.csrf_token)
    throw new AnnualTransportError();
  return data.csrf_token;
}

// The endpoint sets the first cookie. Only concurrent callers in this origin
// with the same bearer share that GET. Never retain a completed proof.
type Flight = {controller: AbortController; proof: Promise<string>; users: number};
const csrfFlights = new Map<string, Flight>();

async function csrfFor(token: string, signal: AbortSignal) {
  signal.throwIfAborted();
  let flight = csrfFlights.get(token);
  if (!flight) {
    const controller = new AbortController();
    const proof = fetchCsrf(controller.signal).finally(() => {
      if (csrfFlights.get(token)?.controller === controller) csrfFlights.delete(token);
    });
    flight = {controller, proof, users: 0};
    csrfFlights.set(token, flight);
  }
  flight.users++;
  let cancel!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, {once: true});
  });
  try {
    return await Promise.race([flight.proof, aborted]);
  } finally {
    signal.removeEventListener('abort', cancel);
    if (--flight.users === 0 && csrfFlights.get(token) === flight) {
      csrfFlights.delete(token);
      flight.controller.abort();
    }
  }
}

async function bootstrap(init: RequestInit) {
  const start = performance.now();
  const response = await fetch(path + '/transport-key', init);
  if (!response.ok) throw new AnnualTransportError(response.status);
  const data: unknown = JSON.parse(await read(response, 'application/json', 4096));
  const received = performance.now();
  const wall = Date.now();
  const stamp = response.headers.get('X-HHC-Member-Server-Time');
  if (stamp !== null && !/^[1-9]\d{0,11}$/.test(stamp)) throw new AnnualTransportError();
  const issuedAt = stamp === null ? Math.floor(wall / 1000) : Number(stamp);
  if (
    !Number.isSafeInteger(issuedAt) ||
    issuedAt <= 0 ||
    !exact(data, ['version', 'subject', 'sessionId', 'keyId', 'publicJwk', 'expiresAt']) ||
    data.version !== 1 ||
    typeof data.subject !== 'string' ||
    data.subject === '00000000-0000-0000-0000-000000000000' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.subject) ||
    typeof data.sessionId !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.sessionId) ||
    typeof data.keyId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(data.keyId) ||
    typeof data.expiresAt !== 'number' ||
    !Number.isSafeInteger(data.expiresAt) ||
    data.expiresAt > issuedAt + 120 ||
    !exact(data.publicJwk, ['alg', 'kty', 'kid', 'use', 'n', 'e']) ||
    data.publicJwk.kid !== data.keyId ||
    data.publicJwk.alg !== 'RSA-OAEP-256' ||
    data.publicJwk.use !== 'enc' ||
    data.publicJwk.kty !== 'RSA' ||
    data.publicJwk.e !== 'AQAB' ||
    typeof data.publicJwk.n !== 'string' ||
    !/^[A-Za-z0-9_-]{512}$/.test(data.publicJwk.n)
  ) {
    throw new AnnualTransportError();
  }
  const {keyId, subject, sessionId, expiresAt} = data;
  // Include one second of server rounding and the entire bootstrap round trip.
  function check(expiry = expiresAt) {
    const elapsed = Math.max(0, performance.now() - received, Date.now() - wall);
    if (issuedAt + 1 + (received - start + elapsed) / 1000 >= expiry) throw new AnnualTransportError();
    return issuedAt + Math.floor(elapsed / 1000);
  }
  check();
  const key = await importJWK({kty: 'RSA', e: 'AQAB', n: data.publicJwk.n}, 'RSA-OAEP-256');
  return {key, keyId, check, subject, sessionId, issuedAt, expiresAt, clockOffset: Math.floor(wall / 1000) - issuedAt};
}

// Each mounted event uses a fresh authorization wrapper. A second login, even
// by the same account, cannot see or submit an in-memory draft from the first.
type AnnualAuth = ReturnType<typeof useAccountAuthorization> & {
  registration?: {binding?: string; expire: () => void};
};

// No automatic replay, including on a lost authorization response. The caller
// can explicitly reconcile the original submission using annual_resume.
export async function annualRequest(
  payload: Record<string, unknown>,
  authorization: AnnualAuth,
  signal: AbortSignal,
): Promise<unknown> {
  const responseKey = crypto.getRandomValues(new Uint8Array(32));
  try {
    signal.throwIfAborted();
    // Snapshot the exact answer set before any asynchronous token or key lookup.
    const serialized = JSON.stringify({purpose: 'member_edit', ...payload});
    const size = encoder.encode(serialized).length;
    const photoLimit = Math.ceil((2 * 1024 * 1024 * 4) / 3);
    if (size > 80 * 1024 + photoLimit) throw new AnnualTransportError(413);
    const body = JSON.parse(serialized) as Record<string, unknown>;
    if (
      typeof body.action !== 'string' ||
      !actions.has(body.action) ||
      'mfaCode' in body ||
      body.purpose !== 'member_edit'
    )
      throw new AnnualTransportError();
    if (body.action === 'general_review' && body.mode !== 'live') throw new AnnualTransportError();
    const stage = body.action === 'annual_photo_stage';
    const supplement = body.action === 'annual_photo_supplement';
    const first = supplement && !('passportVersion' in body) && !!body.imageBase64 &&
      !('pendingPhotoVersion' in body || 'sourcePhotoVersion' in body) &&
      (validId(body.travelVersion) || (!!body.passport && typeof body.passport === 'object'));
    if (supplement && !first && !validId(body.passportVersion)) throw new AnnualTransportError();
    const preview = body.action === 'annual_photo_preview' || body.action === 'annual_photo_source_preview' || body.action==='annual_photo_supplement_source_preview';
    const photo = body.action === 'annual_authorize_photo' || body.action === 'annual_photo_scan' || stage || preview || supplement;
    if (((photo && !preview) || body.action === 'annual_authorize' || body.action === 'general_review') && body.dataUseConsent !== true)
      throw new AnnualTransportError();
    const image = body.imageBase64;
    // A version is a precondition for editing text without uploading a photo.
    const applicant = Array.isArray(body.participants) ? body.participants[0] : undefined;
    const textCorrection =
      body.action === 'annual_authorize' &&
      applicant?.kind === 'self' && applicant.choice === 'office' && applicant.updatePassport === true &&
      (body.photoVersion === null || validId(body.photoVersion));
    if (
      photo && !preview && !((stage || supplement) && validId(body.sourcePhotoVersion)) && !(supplement && validId(body.pendingPhotoVersion))
        ? typeof image !== 'string' ||
          !image.length ||
          image.length > photoLimit ||
          !/^[A-Za-z0-9_-]+$/.test(image)
        : 'imageBase64' in body || ('photoVersion' in body && !textCorrection)
    )
      throw new AnnualTransportError();
    if (size > 80 * 1024 + (photo && typeof image === 'string' ? image.length : 0)) throw new AnnualTransportError(413);
    const target = photo ? path + '/passport-photo' : path;
    const token = await authorization.getAccessToken();
    if (!token) throw new AnnualTransportError(401);
    signal.throwIfAborted();
    const init = {...sameOrigin, signal};
    const bearer = {Authorization: 'Bearer ' + token};
    // Both GETs are independent. Each encrypted POST still needs its own fresh binding.
    const [csrf, {key, keyId, check, subject, sessionId, issuedAt, expiresAt, clockOffset}] = await Promise.all([
      csrfFor(token, signal),
      bootstrap({...init, headers: bearer}),
    ]);
    signal.throwIfAborted();
    const guard = authorization.registration;
    if (guard) {
      const scope = subject + '/' + sessionId;
      if (guard.binding && guard.binding !== scope) {
        guard.expire();
        throw new AnnualTransportError(401);
      }
      guard.binding = scope;
    }
    const binding = {
      version: 1,
      subject,
      sessionId,
      method: 'POST',
      path: target,
      operationId: issuedAt + '.' + crypto.randomUUID(),
      messageId: crypto.randomUUID(),
    };
    const plain = encoder.encode(
      JSON.stringify({
        ...binding,
        issuedAt,
        expiresAt,
        precondition: null,
        responseKey: base64url.encode(responseKey),
        payload: body,
      }),
    );
    let wire: string;
    try {
      wire = await new CompactEncrypt(plain)
        .setProtectedHeader({
          alg: 'RSA-OAEP-256',
          enc: 'A256GCM',
          typ: 'hhc-member-request+jwe',
          kid: keyId,
        })
        .encrypt(key);
    } finally {
      plain.fill(0);
    }
    if (wire.length > (photo ? 4 * 1024 * 1024 : 128 * 1024)) throw new AnnualTransportError(413);
    if ((await authorization.getAccessToken()) !== token) throw new AnnualTransportError(401);
    signal.throwIfAborted();
    check();
    const response = await fetch(target, {
      ...init,
      method: 'POST',
      body: wire,
      headers: {
        ...bearer,
        'X-CSRF-Token': csrf,
        'Content-Type': 'application/jose',
        Accept: 'application/jose',
      },
    });
    const {plaintext, protectedHeader} = await compactDecrypt(
      await read(response, 'application/jose', preview ? 4 * 1024 * 1024 : 128 * 1024),
      responseKey,
      {keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM']},
    );
    let result: unknown;
    try {
      if (
        !exact(protectedHeader, ['alg', 'enc', 'typ']) ||
        protectedHeader.typ !== 'hhc-member-response+jwe' ||
        plaintext.length > (preview ? 2800 * 1024 : 84 * 1024)
      )
        throw new AnnualTransportError();
      result = JSON.parse(decoder.decode(plaintext));
    } finally {
      plaintext.fill(0);
    }
    if ((await authorization.getAccessToken()) !== token) throw new AnnualTransportError(401);
    signal.throwIfAborted();
    const now = check();
    if (
      !exact(result, [...Object.keys(binding), 'issuedAt', 'expiresAt', 'status', 'etag', 'payload']) ||
      result.status !== response.status ||
      result.etag !== '' ||
      response.headers.has('etag') ||
      !Number.isSafeInteger(result.issuedAt) ||
      !Number.isSafeInteger(result.expiresAt) ||
      Number(result.issuedAt) < now - 150 ||
      Number(result.issuedAt) > now + 30 ||
      Number(result.expiresAt) <= Number(result.issuedAt) ||
      Number(result.expiresAt) > Number(result.issuedAt) + 120 ||
      Number(result.expiresAt) > expiresAt
    )
      throw new AnnualTransportError();
    for (const [field, value] of Object.entries(binding)) {
      if (result[field] !== value) throw new AnnualTransportError();
    }
    check(Number(result.expiresAt));
    if (!response.ok) throw new AnnualTransportError(response.status);
    // Review and submission use a local deadline, including the pending lease kept in
    // sessionStorage. Convert only these Unix timestamps, using this exchange's clock.
    const data = result.payload;
    if (['annual_review', 'annual_authorize', 'annual_authorize_photo', 'annual_resume'].includes(body.action) &&
        data && typeof data === 'object' && 'expiresAt' in data) {
      if (typeof data.expiresAt !== 'number' || !Number.isSafeInteger(data.expiresAt)) throw new AnnualTransportError();
      check(data.expiresAt);
      return {...data, expiresAt: data.expiresAt + clockOffset};
    }
    return data;
  } catch (error) {
    signal.throwIfAborted();
    throw error instanceof AnnualTransportError ? error : new AnnualTransportError();
  } finally {
    responseKey.fill(0);
  }
}

export async function overseasRequest<T>(body: object, signal: AbortSignal, photo = false): Promise<T> {
  const csrf = await fetchCsrf(signal);
  const response = await fetch(base + '/registrations/overseas' + (photo ? '/passport-photo' : ''), {
    ...sameOrigin, method: 'POST', signal,
    headers: {'Content-Type': 'application/json', 'X-CSRF-Token': csrf},
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new AnnualTransportError(response.status);
  return JSON.parse(await read(response, 'application/json', 1024 * 1024)) as T;
}
