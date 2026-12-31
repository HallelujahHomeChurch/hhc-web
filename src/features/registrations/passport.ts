import type {Person} from './annual';

const passportNameParts = ['passportFamilyName', 'passportGivenName'] as const;
export const passportNameKeys = [...passportNameParts, 'passportNameBlank'] as const;
export const passportDetails = [
  'passportNumber',
  'passportExpiry',
  'nationality',
  'issuingCountry',
] as const;
export const passportKeys = [...passportNameKeys, 'passportAlias', ...passportDetails] as const;
export const passportInputKeys = [...passportNameParts, ...passportDetails] as const;
export const passportDisplayKeys = [...passportNameParts, 'passportAlias', ...passportDetails] as const;
export type Passport = Partial<Record<(typeof passportKeys)[number], string>>;
export type PassportDocument = Required<Pick<Passport, (typeof passportInputKeys)[number]>> &
  Pick<Passport, 'passportNameBlank' | 'passportAlias'>;

export function isPassportDraft(p: unknown): p is Passport {
  return !!p && typeof p === 'object' && !Array.isArray(p) &&
    Object.entries(p).every(([key, value]) => passportKeys.some(k => key === k) && typeof value === 'string');
}
export function isPassportDocument(p: unknown): p is PassportDocument {
  return isPassportDraft(p) && passportInputKeys.every(key => Object.hasOwn(p, key));
}

export function readPassport(value: unknown): PassportDocument | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const fields = value as Record<string, unknown>;
  const passport = Object.fromEntries(passportKeys.filter(key => Object.hasOwn(fields, key)).map(key => [key, fields[key]]));
  return isPassportDocument(passport) ? passport : undefined;
}

export function passportBlankPart(p?: Passport) {
  const family = p?.passportFamilyName?.trim(), given = p?.passportGivenName?.trim();
  if (family && !given) return 'given';
  if (given && !family) return 'family';
}
// The MRZ normalizes punctuation. Preserve the saved printed name as
// one unit unless the member explicitly chooses a proposed correction.
export function keepScannedName(fields: Passport, preserve?: Passport) {
  if (preserve?.passportFamilyName?.trim() || preserve?.passportGivenName?.trim() ||
      !fields.passportFamilyName || !fields.passportGivenName)
    for (const key of passportNameKeys) delete fields[key];
}
const invalidPassportNameText = /[\p{Cc}\p{Cs}\uFFFE\uFFFF]|(?![\u200c\u200d])\p{Cf}|_x[0-9a-f]{4}_/iu;

export function passportIssue(key: (typeof passportDetails)[number], value?: string) {
  if (!value || !value.trim() || value.trim() !== value) return true;
  if (key === 'passportExpiry') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return true;
    const expiry = new Date(value + 'T00:00:00Z');
    return !Number.isFinite(expiry.getTime()) || expiry.toISOString().slice(0, 10) !== value;
  }
  return (
    value.length >
    (key === 'passportNumber' ? 64 : key === 'nationality' || key === 'issuingCountry' ? 96 : 128)
  );
}
export function passportPartIssue(value = '') {
  const part = value.trim();
  return !part || [...part].length > 128 || invalidPassportNameText.test(value);
}
export function nameIssue(p: Passport) {
  const family = p.passportFamilyName?.trim(), given = p.passportGivenName?.trim();
  if (p.passportNameBlank) {
    if (passportBlankPart(p) !== p.passportNameBlank) return true;
    const text = family || given || '';
    const limit = p.passportNameBlank === 'family' ? 257 : 128;
    return [...text].length > limit || !/\p{L}/u.test(text) || invalidPassportNameText.test(text);
  }
  return passportPartIssue(p.passportFamilyName) || passportPartIssue(p.passportGivenName);
}
export function passportAliasIssue(value?: string) {
  const alias = value?.trim() ?? '';
  return [...alias].length > 128 || invalidPassportNameText.test(alias);
}
export function completePassportDetails(p: Passport) {
  return !passportAliasIssue(p.passportAlias) && passportDetails.every((k) => !passportIssue(k, p[k]));
}
export function completePassportInput(p?: Passport) {
  return !!p && !nameIssue(p) && completePassportDetails(p);
}

// Expiry is a renewal requirement, separate from complete form input.
export function passportNeedsRenewal(p?: Passport, minimumExpiry?: string, now = Date.now()) {
  const expiry = p?.passportExpiry;
  return !!expiry && !passportIssue('passportExpiry', expiry) && (
    Date.parse(expiry + 'T00:00:00Z') + 86400000 <= now || !!minimumExpiry && expiry < minimumExpiry
  );
}

export function completeCurrentSplitPassport(p?: Passport, minimumExpiry?: string) {
  return !!(p?.passportFamilyName?.trim() && p.passportGivenName?.trim()) && completePassportInput(p) && !passportNeedsRenewal(p, minimumExpiry);
}

// Build the encrypted request from known fields only. Never infer name parts.
export function passportWire(p?: Passport): PassportDocument {
  if (!p || !completePassportInput(p)) throw Error();
  const family = p.passportFamilyName?.trim() ?? '';
  const given = p.passportGivenName?.trim() ?? '';
  return {
    ...(p.passportNameBlank && {passportNameBlank: p.passportNameBlank}),
    passportFamilyName: family,
    passportGivenName: given,
    ...(p.passportAlias?.trim() && {passportAlias: p.passportAlias.trim()}),
    passportNumber: p.passportNumber!,
    passportExpiry: p.passportExpiry!,
    nationality: p.nationality!,
    issuingCountry: p.issuingCountry!,
  };
}
export const samePassport = (a?: Passport, b?: Passport) =>
  (a?.passportFamilyName?.trim() ?? '') === (b?.passportFamilyName?.trim() ?? '') &&
  (a?.passportGivenName?.trim() ?? '') === (b?.passportGivenName?.trim() ?? '') &&
  (a?.passportNameBlank ?? '') === (b?.passportNameBlank ?? '') &&
  (a?.passportAlias?.trim() ?? '') === (b?.passportAlias?.trim() ?? '') &&
  nameIssue(a ?? {}) === nameIssue(b ?? {}) &&
  passportDetails.every((key) => (a?.[key] ?? '') === (b?.[key] ?? ''));

// A correction of one field sends the full document. Returning to the original
// values reuses the versioned copy, without rewriting the member profile.
export function passportEdit(
  value: Passport,
  original: Passport | undefined,
  saved: boolean,
  withPhoto: boolean,
): Pick<Person, 'passport' | 'ticket'> {
  if (!withPhoto && original && samePassport(original, value))
    return {passport: undefined, ticket: saved ? 'saved' : 'manual'};
  return {
    passport: value,
    ticket: 'manual',
  };
}
