import {base64url} from 'jose';
import type {Auth, Profile} from '../annual';
import type {AnnualWindow} from '../AnnualDates';
import {annualRequest, overseasRequest} from '../annualTransport';
import {validId} from '../registrationId';

type Signup = Pick<AnnualWindow, 'eventId' | 'eventVersion' | 'programRevision' | 'surfaceRevision'> &
  {kind: Profile['kind']; draft?: true};
type Edit = {eventId: string; entryId: string} & ({scopeId: string; eventVersion: string} | {scopeId?: never});
export type ScanScope =
  | {auth: Auth; subjectId: string; request: Signup | Edit}
  | {Group: string; Expected: string; Entry?: string};
export type PassportLighting = 'glare' | 'shadow';
type Reading = {
  number: string; expiry: string;
  family?: string; given?: string; issuer?: string; nationality?: string;
};

// Only for an explicitly authorized scan. Reuse an already normalized attachment.
// For text-only corrections keep its bytes out of form state and storage.
export async function scanPassport(file: File, signal: AbortSignal, onUnreadable: (issue: PassportLighting) => void,
  scope: ScanScope, imageBase64?: string): Promise<Reading | undefined> {
  signal.throwIfAborted();
  if (!imageBase64) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      signal.throwIfAborted();
      imageBase64 = base64url.encode(bytes);
    } finally {
      bytes.fill(0);
    }
  }
  const response = await send(scope, imageBase64, signal) as {status?: unknown; reading?: Partial<Reading>} | undefined;
  signal.throwIfAborted();
  if (response?.status === 'glare' || response?.status === 'shadow') onUnreadable(response.status);
  if (response?.status !== 'ok' || !response.reading) return;
  const {number, expiry, family, given, issuer, nationality} = response.reading;
  if (typeof number !== 'string' || !/^[A-Z0-9]{1,20}$/.test(number) ||
      typeof expiry !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
      !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0, 10) !== expiry) return;
  const reading: Reading = {number, expiry};
  if (typeof family === 'string' && typeof given === 'string' &&
      /^[A-Z][A-Z '-]{0,63}$/.test(family) && /^[A-Z][A-Z '-]{0,63}$/.test(given)) {
    reading.family = family;
    reading.given = given;
  }
  if (typeof issuer === 'string' && /^[A-Z]{2}$/.test(issuer)) reading.issuer = issuer;
  if (typeof nationality === 'string' && /^[A-Z]{2}$/.test(nationality)) reading.nationality = nationality;
  return reading;
}

function send(scope: ScanScope, imageBase64: string, signal: AbortSignal) {
  if ('auth' in scope) {
    return annualRequest({action: 'annual_photo_scan', subjectId: scope.subjectId, ...scope.request,
      dataUseConsent: true, imageBase64}, scope.auth, signal);
  }
  if (!validId(scope.Group) || scope.Group !== location.hash.slice(1)) return;
  return overseasRequest({Action: 'scan', Operation: crypto.randomUUID(), Group: scope.Group, Expected: scope.Expected,
    ...(scope.Entry && {Entry: scope.Entry}), Consent: true, ImageBase64: imageBase64}, signal, true);
}
