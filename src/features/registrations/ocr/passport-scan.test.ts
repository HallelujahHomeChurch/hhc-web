import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Auth} from '../annual';
import {annualRequest, overseasRequest} from '../annualTransport';
import {scanPassport, type ScanScope} from './passport-scan';

vi.mock('../annualTransport', () => ({annualRequest: vi.fn(), overseasRequest: vi.fn()}));

const auth = {getAccessToken: vi.fn()} as unknown as Auth;
const eventId = crypto.randomUUID();
const subjectId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const eventVersion = crypto.randomUUID();
const Group = crypto.randomUUID();
const Expected = crypto.randomUUID();
const file = new File([Uint8Array.of(255, 216, 255, 217)], 'never-include.jpg', {type: 'image/jpeg'});
const text = {auth, subjectId, request: {eventId, entryId}};
const signal = new AbortController().signal;
const hint = vi.fn();
const partial = {number: 'TEST1', expiry: '2032-10-24'};

beforeEach(() => {vi.resetAllMocks();});
afterEach(() => {history.replaceState({}, '', location.pathname);});

it('sends the prepared attachment to the annual photo action only and returns safe suggestions', async () => {
  const request = {eventId, kind: 'child' as const, eventVersion, programRevision: crypto.randomUUID(),
    surfaceRevision: crypto.randomUUID(), draft: true as const};
  const scope: ScanScope = {auth, subjectId, request};
  const reading = {...partial, family: 'LEE', given: 'YI EN', nationality: 'TW', issuer: 'TW'};
  vi.mocked(annualRequest).mockResolvedValue({status: 'ok', reading: {...reading, raw: 'not-for-display'}});
  const read = vi.spyOn(file, 'arrayBuffer');
  expect(await scanPassport(file, signal, hint, scope, 'prepared')).toEqual(reading);
  expect(read).not.toHaveBeenCalled();
  expect(annualRequest).toHaveBeenCalledExactlyOnceWith({
    action: 'annual_photo_scan', ...request, subjectId, dataUseConsent: true, imageBase64: 'prepared',
  }, auth, signal);
  expect(overseasRequest).not.toHaveBeenCalled();
});

it.each([text, {...text, request: {...text.request, scopeId: crypto.randomUUID(), eventVersion}}])(
  'binds corrections to the current entry, including a shared order', async scope => {
    vi.mocked(annualRequest).mockResolvedValue({status: 'ok', reading: {...partial, given: 'UNPAIRED'}});
    expect(await scanPassport(file, signal, hint, scope)).toEqual(partial);
    expect(annualRequest).toHaveBeenCalledExactlyOnceWith({
      action: 'annual_photo_scan', ...scope.request, subjectId, dataUseConsent: true, imageBase64: '_9j_2Q',
    }, auth, signal);
  },
);

it.each([undefined, entryId])('uses the same overseas group and expected revision for entry %s', async Entry => {
  history.replaceState({}, '', '#' + Group);
  vi.mocked(overseasRequest).mockResolvedValue({status: 'ok', reading: partial});
  expect(await scanPassport(file, signal, hint, {Group, Expected, Entry})).toEqual(partial);
  expect(overseasRequest).toHaveBeenCalledExactlyOnceWith({
    Action: 'scan', Operation: expect.any(String), Group, Expected, ...(Entry && {Entry}), Consent: true, ImageBase64: '_9j_2Q',
  }, signal, true);
  expect(annualRequest).not.toHaveBeenCalled();
});

it('discards stale group selections and aborted jobs before transmission', async () => {
  history.replaceState({}, '', '#' + crypto.randomUUID());
  expect(await scanPassport(file, signal, hint, {Group, Expected})).toBeUndefined();
  await expect(scanPassport(file, AbortSignal.abort(), hint, text)).rejects.toThrow();
  expect(overseasRequest).not.toHaveBeenCalled();
  expect(annualRequest).not.toHaveBeenCalled();
});

it.each(['glare','shadow','manual','busy','timeout','unavailable','conflict'])('does not autofill on %s', async status => {
  vi.mocked(annualRequest).mockResolvedValue({status, reading: partial});
  expect(await scanPassport(file, signal, hint, text)).toBeUndefined();
  if (status === 'glare' || status === 'shadow') expect(hint).toHaveBeenCalledExactlyOnceWith(status);
  else expect(hint).not.toHaveBeenCalled();
});

it.each([undefined, {}, {expiry: partial.expiry}, {...partial, expiry:'2032-02-31'}, {...partial, number:['TEST1']}])(
  'rejects invalid or missing essential fields', async reading => {
    vi.mocked(annualRequest).mockResolvedValue({status:'ok', reading});
    expect(await scanPassport(file, signal, hint, text)).toBeUndefined();
  },
);
