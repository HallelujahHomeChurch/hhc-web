import type {PhoneDraft} from '@hallelujahhomechurch/ui';
import {emergencyValue, type EmergencyContact} from './EmergencyFields';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import type {useAccountAuthorization} from '@/components/layout/AccountControl';
import {annualRequest} from './annualTransport';
import {category, guestPolicy} from './GuestPolicy';
import {validId} from './registrationId';
import {validRegistrationName} from './registrationName';
export {validId} from './registrationId';

export const annualForm = '3d487a41-0ad0-4264-84cc-634274037b16';
export const first = 'bedd2c71-49df-45bd-9ecf-c471d0bd5e58';
export const flight = '0b362ae9-b152-4a93-ba38-569d04ce0dd6';
export const office = 'b1d58d80-b1d7-4066-83e5-1f7d2d4d5500';
export const independent = '6559dfe3-5a43-4388-8f73-c40530c110af';
// Keep each Operations answer distinct. All three use the same non-delegated Account consent.
export const independentFlights = {
  independent,
  overseas: 'e6ff075c-7b52-45d3-a4fd-1459ff25c19b',
  specialCircumstances: 'b7cefa47-c9fd-4d30-85ca-60f2d6cc0c37',
} as const;
export const splitFlights = ['overseas', 'specialCircumstances'] as const;
export type IndependentFlight = keyof typeof independentFlights;
export function isIndependent(ticket: Person['ticket']): ticket is IndependentFlight {
  return Object.hasOwn(independentFlights, ticket);
}
export type Auth = ReturnType<typeof useAccountAuthorization>;
type Scope = Pick<
  RegistrationWindowMember,
  'eventId' | 'eventVersion' | 'programRevision' | 'surfaceRevision'
>;
const profileFields = ['familyName', 'givenName', 'mobile', 'gender', 'birthDate'] as const;
export type Editable = Record<(typeof profileFields)[number], string> & {readonly email: string; registrationName?: string; singleName?: string; mobileDraft?: PhoneDraft};
export type Profile = {
  registrationName?: string;
  subjectId: string;
  kind: 'self' | 'child' | 'elder' | 'eventGuest';
  name: string;
  phone?: string;
  missingFields?: ('name' | 'gender' | 'birthday' | 'phone' | 'email')[];
  basicVersion: string;
  additionalVersion: string;
  travelVersion?: string;
};
export const passportKeys = [
  'passportFamilyName',
  'passportGivenName',
  'passportNumber',
  'passportExpiry',
  'nationality',
  'issuingCountry',
] as const;
export type Passport = Partial<Record<(typeof passportKeys)[number], string>>;
export type Person = {
  profile: Profile;
  registrationName?: string;
  local?: boolean;
  typeId?: string;
  proxyConfirmed?: boolean;
  proceed?: boolean;
  guestPhone?: PhoneDraft;
  guest?: Partial<Pick<Editable, 'singleName' | 'familyName' | 'givenName' | 'birthDate' | 'gender' | 'mobile' | 'email'>>;
  needs?: string;
  firstTime?: string;
  emergencyContact?: EmergencyContact;
  ticket: 'saved' | 'manual' | 'pending' | IndependentFlight;
  passport?: Passport;
};
export const person = (profile: Profile): Person => ({
  profile,
  ...(profile.registrationName !== undefined && {registrationName:profile.registrationName}),
  ticket: profile.travelVersion ? 'saved' : 'pending',
});
export function passportIssue(key: (typeof passportKeys)[number], value?: string) {
  if (!value || !value.trim() || value.trim() !== value) return true;
  if (key === 'passportExpiry') {
    const expiry = Date.parse(value + 'T00:00:00Z');
    return !Number.isFinite(expiry) || expiry + 86400000 <= Date.now();
  }
  return (
    value.length >
    (key === 'passportNumber' ? 64 : key === 'nationality' || key === 'issuingCountry' ? 96 : 128)
  );
}
export const complete = (p?: Passport) => passportKeys.every((k) => !passportIssue(k, p?.[k]));
export const samePassport = (a?: Passport, b?: Passport) =>
  passportKeys.every((key) => (a?.[key] ?? '') === (b?.[key] ?? ''));
// A correction of one field sends the full document. Returning to the original
// values reuses the versioned copy, without rewriting the member profile.
export function passportEdit(
  value: Passport,
  original: Passport | undefined,
  saved: boolean,
  withPhoto: boolean,
): Pick<Person, 'passport' | 'ticket'> {
  if (!withPhoto && original && samePassport(original, value))
    return {passport: undefined, ticket: saved ? 'saved' : 'pending'};
  return {
    passport: value,
    ticket: withPhoto || Object.values(value).some((v) => v.trim()) ? 'manual' : 'pending',
  };
}
export const guestReady = ({local, guest, profile, proxyConfirmed, registrationName}: Person) =>
  (profile.kind !== 'eventGuest' || proxyConfirmed === true) &&
  (registrationName !== undefined ? validRegistrationName(registrationName) : !(local || profile.missingFields?.includes('name')) ||
    (guest?.singleName !== undefined
      ? !!guest.singleName.trim() && !guest.familyName && !guest.givenName
      : !!guest?.familyName?.trim() && !!guest?.givenName?.trim())) &&
  (!(local || profile.missingFields?.includes('gender')) || !!guest?.gender) &&
  (!(local || profile.missingFields?.includes('birthday')) || !!guest?.birthDate) &&
  (!guest || !('mobile' in guest) || (!!guest.email?.trim() && !!guest.mobile && /^\+[1-9]\d{1,14}$/.test(guest.mobile)));
export async function self(auth: Auth, signal: AbortSignal) {
  const data = (await annualRequest({action: 'annual_self'}, auth, signal)) as {subjectId: string};
  if (!validId(data?.subjectId)) throw Error();
  return data.subjectId;
}
export async function profiles(row: Scope, auth: Auth, signal: AbortSignal, purpose: 'signup'|'picker'='signup') {
  const subjectId = await self(auth, signal);
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;
  const load = (household: boolean) =>
    annualRequest(
      {
        action: 'annual_review',
        subjectId,
        eventId,
        eventVersion,
        programRevision,
        surfaceRevision,
        display: true,
        ...(purpose==='signup' && {includePassport:true}),
        ...(household ? {includeDependents: true} : {}),
        fields: ['name', 'phone'],
      },
      auth,
      signal,
    );
  let familyUnavailable = false;
  const data = (await load(true).catch((error) => {
    signal.throwIfAborted();
    if (purpose==='picker' || (error?.status && error.status < 500)) throw error;
    familyUnavailable = true;
    return load(false);
  })) as {
    editable: Editable;
    passport?: Required<Passport>;
    passportSync?: {version: string | null; photoUpload?: true; photoVersion?: string};
    values: {name: string; phone: string};
    expiresAt: number;
    singleNameEnabled?: true;
    registrationNameEnabled?: true;
    registrationName?: string;
    guestEnabled?: true;
    needsEnabled?: true;
    dependents?: Profile[];
  } & Pick<Profile, 'missingFields' | 'basicVersion' | 'additionalVersion' | 'travelVersion'>;
  const {basicVersion, additionalVersion, travelVersion, values, expiresAt, editable, passportSync} = data;
  const applicant: Profile = {
    subjectId,
    kind: 'self',
    missingFields: data.missingFields,
    name: values?.name,
    phone: values?.phone,
    basicVersion,
    additionalVersion,
    travelVersion,
  };
  const registrationNameEnabled = data.registrationNameEnabled === true;
  const family = [applicant, ...(data.dependents ?? []).map(p => registrationNameEnabled
    ? {...p,registrationName:p.registrationName ?? p.name ?? ''} : p)];
  if (
    (data.passport !== undefined &&
      (!data.passport ||
        Object.keys(data.passport).length !== passportKeys.length ||
        !passportKeys.every((key) => typeof data.passport?.[key] === 'string'))) ||
    (passportSync !== undefined &&
      (!passportSync ||
        Object.keys(passportSync).some((k) => !['version', 'photoVersion', 'photoUpload'].includes(k)) ||
        (passportSync.photoUpload !== undefined && passportSync.photoUpload !== true) ||
        (passportSync.photoVersion !== undefined && !validId(passportSync.photoVersion)) ||
        (passportSync.version !== null && !validId(passportSync.version)))) ||
    !editable ||
    typeof editable.email !== 'string' ||
    !profileFields.every((field) => typeof editable[field] === 'string') ||
    (editable.singleName !== undefined && (typeof editable.singleName !== 'string' ||
      !editable.singleName.trim() || !!editable.familyName || !!editable.givenName)) ||
    (data.registrationName !== undefined && (!registrationNameEnabled || typeof data.registrationName !== 'string')) ||
    Object.keys(editable).length !== profileFields.length + (editable.singleName === undefined ? 1 : 2) ||
    (!applicant.phone && !applicant.missingFields?.length) ||
    !Number.isFinite(expiresAt) ||
    expiresAt * 1000 <= Date.now() ||
    family.length > 100 ||
    new Set(family.map((p) => p.subjectId)).size !== family.length ||
    family.some(
      (p, i) =>
        !validId(p.subjectId) ||
        (p.registrationName !== undefined && (!registrationNameEnabled || typeof p.registrationName !== 'string')) ||
        (!p.missingFields?.length &&
          (!p.name || !validId(p.basicVersion) || !validId(p.additionalVersion))) ||
        (p.travelVersion !== undefined && !validId(p.travelVersion)) ||
        (i > 0 && !['child', 'elder'].includes(p.kind)),
    )
  )
    throw Error();
  return {
    family,
    expiresAt,
    registrationNameEnabled,
    // Keep the wire editable object at the legacy size. The event name only
    // joins the input model here and is never sent back as a profile update.
    editable:registrationNameEnabled ? {...editable,registrationName:data.registrationName ?? ''} : editable,
    passport: data.passport,
    passportSync,
    familyUnavailable,
    singleNameEnabled: data.singleNameEnabled === true,
    guestEnabled: !familyUnavailable && data.guestEnabled === true,
    needsEnabled: data.needsEnabled === true,
  };
}

export async function saveProfile(
  row: Scope,
  directory: Awaited<ReturnType<typeof profiles>>,
  edited: Editable,
  auth: Auth,
  signal: AbortSignal,
): Promise<Awaited<ReturnType<typeof profiles>>> {
  signal.throwIfAborted();
  const applicant = directory.family[0];
  if (applicant?.kind !== 'self' || !validId(applicant.subjectId)) throw Error();
  const {subjectId, basicVersion, additionalVersion} = applicant;
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;
  // Only explicitly editable applicant fields belong to this operation. In particular,
  // never copy read-only email, dependent profiles or document data to it.
  const names: Partial<Pick<Editable,'familyName'|'givenName'|'singleName'>> = directory.registrationNameEnabled ? {} : {
    ...(edited.singleName !== undefined || directory.editable.singleName !== undefined
      ? {singleName: edited.singleName?.trim() ?? ''} : {}),
    familyName: edited.familyName.trim(),
    givenName: edited.givenName.trim(),
  };
  const editable = {
    ...names,
    mobile: edited.mobile.trim(),
    gender: edited.gender,
    birthDate: edited.birthDate,
  };
  const matches = (source:Editable) => source.gender===editable.gender && source.birthDate===editable.birthDate &&
    source.mobile===editable.mobile && (directory.registrationNameEnabled || ((source.singleName??'')===(editable.singleName??'') &&
      source.familyName===editable.familyName && source.givenName===editable.givenName));
  if (matches(directory.editable)) return directory;
  if (
    (basicVersion != null && !validId(basicVersion)) ||
    (additionalVersion != null && !validId(additionalVersion))
  )
    throw Error();
  const result = (await annualRequest(
    {
      action: 'annual_profile_update',
      subjectId,
      eventId,
      eventVersion,
      programRevision,
      surfaceRevision,
      basicVersion: basicVersion ?? null,
      additionalVersion: additionalVersion ?? null,
      updateProfile: true,
      editable,
    },
    auth,
    signal,
  )) as Pick<Profile, 'subjectId' | 'basicVersion' | 'additionalVersion'>;
  if (result?.subjectId !== subjectId || !validId(result.basicVersion) || !validId(result.additionalVersion))
    throw Error();
  // An acknowledged write must never be retried just because a fresh event
  // review failed or read a newer version from another device.
  try {
    const fresh = await profiles(row, auth, signal);
    const current = fresh.family[0];
    if (
      current.subjectId !== result.subjectId ||
      current.basicVersion !== result.basicVersion ||
      current.additionalVersion !== result.additionalVersion ||
      fresh.registrationNameEnabled !== directory.registrationNameEnabled ||
      !matches(fresh.editable)
    )
      throw Error();
    return fresh;
  } catch {
    throw Object.assign(new Error('Profile saved but could not be verified'), {saved: true});
  }
}

export function answers(p: Person) {
  if (!p.firstTime) throw Error();
  const {ticket} = p;
  const assisted = !isIndependent(ticket);
  const pairs = [
    [first, p.firstTime],
    [flight, assisted ? office : independentFlights[ticket]],
  ];
  // Selecting office booking supplies both conditional answers in this revision.
  // When passport details are ready, the inline notice also asks the applicant
  // to confirm the English name and expiry date.
  if (assisted)
    pairs.push(
      [
        'e86794ff-e38f-48db-8991-bfc3909b4ff7',
        p.ticket === 'pending'
          ? 'fce53fa8-e222-4c59-801f-fca601f4aaa4'
          : p.ticket === 'saved'
            ? '7c12965c-8e8d-4e35-aabc-e32f050ed27e'
            : '9f6ba886-b158-40d4-a745-8063a6fa6c8f',
      ],
      ['eee96404-2d17-4ea0-be05-7898df7e2a78', 'aebb56d1-aff6-4e55-b6b8-cca736704391'],
    );
  return pairs.map(([question, value]) => ({question, values: [value]}));
}
// Verify the response against the request at the instant it returns. This
// also covers an authorization recovered after a lost network response.
export function checkAnnualAuthorization(result:{operationId:string;expiresAt:number},operationId:string) {
  if (result.operationId !== operationId || !Number.isFinite(result.expiresAt) ||
      result.expiresAt * 1000 <= Date.now()) throw Error();
}

export function approval({profile, ticket, passport, guest, needs, proxyConfirmed, emergencyContact, registrationName}: Person) {
  const contact = emergencyValue(emergencyContact);
  if (!contact || (guest && 'mobile' in guest && (!guest.mobile || !guest.email?.trim()))) throw Error();
  if (profile.kind === 'eventGuest' && !proxyConfirmed) throw Error();
  if (registrationName !== undefined && !validRegistrationName(registrationName)) throw Error();
  const {kind, subjectId, basicVersion, additionalVersion, travelVersion} = profile;
  if ((ticket === 'manual' && !complete(passport)) || (ticket === 'saved' && !travelVersion)) throw Error();
  return {
    subjectId,
    kind,
    emergencyContact: contact,
    ...(registrationName !== undefined && {registrationName:registrationName.trim()}),
    ...(kind === 'eventGuest' ? {proxyConfirmed:true} : {}),
    basicVersion: validId(basicVersion) ? basicVersion : null,
    additionalVersion: validId(additionalVersion) ? additionalVersion : null,
    ...(guest ? {guest: Object.fromEntries(Object.entries(guest).map(([k, v]) => [k, v.trim()]))} : {}),
    ...(needs?.trim() ? {needs: needs.trim()} : {}),
    useContact: true,
    ...(kind !== 'self' ? {useApplicantContact: !guest?.mobile} : {}),
    choice: isIndependent(ticket) ? 'independent' : ticket === 'pending' ? 'pending' : 'office',
    delegateToOffice: !isIndependent(ticket),
    ...(ticket === 'saved' ? {travelVersion} : ticket === 'manual' ? {passport} : {}),
  };
}

export async function allocateGuests(row: Scope, people: Person[], auth: Auth, signal: AbortSignal) {
  const local = people.filter((p) => p.local);
  const kinds = local.map(p=>p.profile.kind);
  const dynamic = kinds.includes('eventGuest');
  const policyRevision = guestPolicy(row).revision;
  if (dynamic && !policyRevision) throw Error();
  if (!kinds.length) return people;
  const {eventId, eventVersion, programRevision, surfaceRevision} = row;
  const {subjects} = (await annualRequest(
    {
      action: 'annual_guests',
      eventId,
      eventVersion,
      programRevision,
      surfaceRevision,
      subjectId: people[0].profile.subjectId,
      ...(dynamic ? {typeIds:local.map(category),policyRevision} : {kinds}),
    },
    auth,
    signal,
  )) as {subjects: string[]};
  if (!Array.isArray(subjects) || subjects.length !== kinds.length || !subjects.every(validId)) throw Error();
  let i = 0;
  const allocated = people.map((p) =>
    p.local ? {...p, profile: {...p.profile, subjectId: subjects[i++]}} : p,
  );
  if (new Set(allocated.map((p) => p.profile.subjectId)).size !== people.length) throw Error();
  return allocated;
}

// Earlier admission is a live, open window for this member. The public
// opensAt still applies to everyone else. Closed windows can have live receipts.
export function currentWindow(row: RegistrationWindowMember) {
  return (row.mode === 'live' || row.mode === 'none') && (!row.receipt || row.receipt.mode === 'live');
}

export function canApply(row: RegistrationWindowMember) {
  return row.mode === 'live' && row.phase === 'open';
}
