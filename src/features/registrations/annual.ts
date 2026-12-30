import {completePassportInput, passportWire, readPassport, type Passport, type PassportDocument} from './passport';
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

export function isAnnualWindow(row?: RegistrationWindowMember) {
  // Closed annual windows can retain the household contract without an intake form.
  return row?.form?.ID === annualForm || row?.annualHousehold === true;
}

export function receiptLabel(row: RegistrationWindowMember | undefined, state: NonNullable<RegistrationWindowMember['receipt']>['state']) {
  return state === 'confirmed' && isAnnualWindow(row) ? 'annualConfirmed' : state;
}

export const first = 'bedd2c71-49df-45bd-9ecf-c471d0bd5e58';
export const flight = '0b362ae9-b152-4a93-ba38-569d04ce0dd6';
export const office = 'b1d58d80-b1d7-4066-83e5-1f7d2d4d5500';
// Keep each Operations answer distinct. Both use the same non-delegated Account consent.
export const independentFlights = {
  overseas: 'e6ff075c-7b52-45d3-a4fd-1459ff25c19b',
  specialCircumstances: 'b7cefa47-c9fd-4d30-85ca-60f2d6cc0c37',
} as const;
export const splitFlights = ['overseas', 'specialCircumstances'] as const;
export type IndependentFlight = keyof typeof independentFlights;
export function isIndependent(ticket: string): ticket is IndependentFlight {
  return Object.hasOwn(independentFlights, ticket);
}
export type Auth = ReturnType<typeof useAccountAuthorization>;
type Scope = Pick<
  RegistrationWindowMember,
  'eventId' | 'eventVersion' | 'programRevision' | 'surfaceRevision'
>;
export const validMobile = (mobile: unknown): mobile is string => typeof mobile === 'string' && /^\+[1-9]\d{1,14}$/.test(mobile);
export const profileFields = ['mobile', 'gender', 'birthDate'] as const;
type MemberFields = Record<(typeof profileFields)[number], string> & {readonly email: string};
export type Editable = MemberFields & {registrationName: string; mobileDraft?: PhoneDraft};
export type Profile = {
  registrationName: string;
  subjectId: string;
  kind: 'self' | 'child' | 'elder' | 'eventGuest';
  phone?: string;
  jointEligible?: boolean;
  missingFields?: ('name' | 'gender' | 'birthday' | 'phone' | 'email')[];
  basicVersion: string;
  additionalVersion: string;
  travelVersion?: string;
};
// The transition API omits an empty event name. Never substitute its
// display name or merge extra member attributes into an editable draft.
type ReviewProfile = Omit<Profile, 'registrationName'> & {registrationName?: string};
function validVersions(p: ReviewProfile) {
  const incomplete = !!p.missingFields?.length;
  // Account serializes a dependent's absent additional section as a nil UUID.
  const noBirthday = p.kind !== 'self' && p.missingFields?.includes('birthday') &&
    p.additionalVersion === '00000000-0000-0000-0000-000000000000';
  return (validId(p.basicVersion) || (incomplete && p.basicVersion == null)) &&
    (validId(p.additionalVersion) || (incomplete && p.additionalVersion == null) || noBirthday) &&
    (p.travelVersion === undefined || validId(p.travelVersion));
}

function reviewDependents(rows: ReviewProfile[] | undefined, selfId: string): Profile[] {
  if (!Array.isArray(rows) || rows.length > 99) return [];
  const family: Profile[] = [];
  for (const [index, row] of rows.entries()) {
    if (!row || !validId(row.subjectId) || row.subjectId === selfId ||
        rows.some((other, i) => i !== index && other?.subjectId === row.subjectId) ||
        (row.kind !== 'child' && row.kind !== 'elder') ||
        (row.missingFields !== undefined && !Array.isArray(row.missingFields)) ||
        !validVersions(row)) continue;
    const {subjectId, kind, missingFields, basicVersion, additionalVersion, travelVersion} = row;
    const registrationName = row.registrationName ?? '';
    if (!validRegistrationName(registrationName) &&
        !(registrationName === '' && missingFields?.includes('name'))) continue;
    family.push({subjectId, kind, registrationName, missingFields, basicVersion, additionalVersion, travelVersion,
      ...(typeof row.jointEligible === 'boolean' && {jointEligible: row.jointEligible})});
  }
  return family;
}

export type Person = {
  profile: Profile;
  registrationName: string;
  local?: boolean;
  typeId?: string;
  proxyConfirmed?: boolean;
  proceed?: boolean;
  guestPhone?: PhoneDraft;
  guest?: Partial<Pick<Editable, 'birthDate' | 'gender' | 'mobile' | 'email'>>;
  needs?: string;
  firstTime?: string;
  emergencyContact?: EmergencyContact;
  photoConfirmed?: boolean;
  // In-memory only. An empty review means existing text has no matching scan yet.
  photoReview?: Passport;
  ticket: 'saved' | 'manual' | 'pending' | 'unselected';
  independent?: IndependentFlight;
  passport?: Passport;
};
export const person = (profile: Profile): Person => ({
  profile,
  registrationName: profile.registrationName,
  ticket: profile.travelVersion ? 'saved' : 'manual',
});
// Account parses date-only birthdays at midnight UTC when freezing a registration.
export function validBirthday(value?: string): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(value);
  return date.getTime() <= Date.now() && date.toISOString().slice(0, 10) === value;
}

export function validGuestEmail(value?: string) {
  const email = value?.trim();
  if (!email || email.length > 254) return false;
  const [local, domain, extra] = email.split('@');
  return extra === undefined && !!domain &&
    local.split('.').every(part => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(part)) &&
    domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

export const guestReady = ({local, guest, profile, proxyConfirmed, registrationName}: Person) =>
  (profile.kind !== 'eventGuest' || proxyConfirmed === true) &&
  validRegistrationName(registrationName) &&
  (!(local || profile.missingFields?.includes('gender')) || !!guest?.gender) &&
  (!(local || profile.missingFields?.includes('birthday')) || validBirthday(guest?.birthDate)) &&
  (!guest || !('mobile' in guest) || (validGuestEmail(guest.email) && validMobile(guest.mobile)));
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
    editable: MemberFields;
    passport?: PassportDocument;
    passportSync?: {version: string | null; photoUpload?: true; photoVersion?: string};
    values: {phone?: string};
    expiresAt: number;
    registrationName?: string;
    guestEnabled?: true;
    needsEnabled?: true;
    confirmedContactEnabled?: true;
    eventPhotoEnabled?: true;
    eventPhotoRequired?: true;
    dependents?: ReviewProfile[];
  } & Pick<Profile, 'missingFields' | 'basicVersion' | 'additionalVersion' | 'travelVersion'>;
  const {basicVersion, additionalVersion, travelVersion, values, expiresAt, editable, passportSync} = data;
  const syncInvalid = passportSync !== undefined && (
    !passportSync ||
    Object.keys(passportSync).some(k => !['version', 'photoVersion', 'photoUpload'].includes(k)) ||
    (passportSync.photoUpload !== undefined && passportSync.photoUpload !== true) ||
    (passportSync.photoVersion !== undefined && !validId(passportSync.photoVersion)) ||
    (passportSync.version !== null && !validId(passportSync.version))
  );
  const passport = syncInvalid ? undefined : readPassport(data.passport);
  const name = data.registrationName ?? '';
  const applicant: Profile = {
    subjectId,
    kind: 'self',
    missingFields: data.missingFields,
    registrationName: validRegistrationName(name) ? name : '',
    phone: validMobile(values?.phone) ? values.phone : undefined,
    basicVersion,
    additionalVersion,
    travelVersion: purpose === 'signup' && !completePassportInput(passport) ? undefined : travelVersion,
  };
  if (
    !editable ||
    typeof editable.email !== 'string' ||
    (applicant.missingFields !== undefined && !Array.isArray(applicant.missingFields)) ||
    !validVersions(applicant) ||
    !Number.isFinite(expiresAt) ||
    expiresAt * 1000 <= Date.now()
  )
    throw Error();
  return {
    family: [applicant, ...reviewDependents(data.dependents, subjectId)],
    expiresAt,
    editable: {
      registrationName: applicant.registrationName,
      mobile: validMobile(editable.mobile) ? editable.mobile : '',
      gender: ['male', 'female', 'other', 'prefer_not_to_say'].includes(editable.gender) ? editable.gender : '',
      birthDate: validBirthday(editable.birthDate) ? editable.birthDate : '',
      email: editable.email,
    },
    passport,
    passportSync: syncInvalid ? undefined : passportSync,
    familyUnavailable,
    guestEnabled: !familyUnavailable && data.guestEnabled === true,
    needsEnabled: data.needsEnabled === true,
    confirmedContactEnabled: data.confirmedContactEnabled === true,
    eventPhotoEnabled: data.eventPhotoEnabled === true,
    eventPhotoRequired: data.eventPhotoRequired === true,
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
  const editable = {
    mobile: edited.mobile.trim(),
    gender: edited.gender,
    birthDate: edited.birthDate,
  };
  const matches = (source: Editable) => profileFields.every(key => source[key] === editable[key]);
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
      !matches(fresh.editable)
    )
      throw Error();
    return fresh;
  } catch {
    throw Object.assign(new Error('Profile saved but could not be verified'), {saved: true});
  }
}

function validTicket(value: Person['ticket']) {
  return value === 'manual' || value === 'saved' || value === 'pending';
}

export function answers(p: Person) {
  if (!p.firstTime || !validTicket(p.ticket)) throw Error();
  const assisted = !p.independent;
  const pairs = [
    [first, p.firstTime],
    [flight, p.independent ? independentFlights[p.independent] : office],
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

// The published client passes through additive member-query fields. They are
// issued on the applicant's original order only, never for a shared order.
export type AnnualOwnerRow = Omit<RegistrationWindowMember, 'participants'> & {
  annualOperationId?: string;
  myTicketAdvanceTwd?: number;
  participants?: (NonNullable<RegistrationWindowMember['participants']>[number] & {appendOperationId?: string; ticketProgress?: import('./participantChanges').TicketProgress})[];
};

export function matchesAnnualSubmission(
  row: AnnualOwnerRow,
  submitted: {operationId: string; subjectId: string},
  append?: string,
  added?: string,
) {
  const {receipt, participants, annualOperationId} = row;
  if (!currentWindow(row) || receipt?.mode !== 'live' || !validId(receipt.entryId) ||
      !['pending', 'confirmed'].includes(receipt.state) || !validId(submitted.operationId) ||
      !validId(annualOperationId) || !participants?.some(p => p.position === 1 &&
        p.subjectId === submitted.subjectId && p.state === 'active')) return false;
  if (!append) return annualOperationId === submitted.operationId;
  return receipt.entryId === append && validId(added) && annualOperationId !== submitted.operationId &&
    participants.some(p => p.subjectId === added && (p.position ?? 0) > 1 &&
      p.appendOperationId === submitted.operationId && (p.state === 'active' || p.state === 'append_pending'));
}

// Include the server's 30-second safety margin and the last accepted millisecond.
export function annualRetryAt(expiresAt: number) {
  const retry = new Date((expiresAt + 30) * 1000 + 1);
  return Number.isFinite(retry.getTime()) ? retry.toISOString() : undefined;
}

export function approval({profile, ticket, independent, passport, guest, needs, proxyConfirmed, emergencyContact, registrationName}: Person) {
  const contact = emergencyValue(emergencyContact);
  if (!validTicket(ticket) || !contact || (guest && 'mobile' in guest && (!validMobile(guest.mobile) || !validGuestEmail(guest.email)))) throw Error();
  if (profile.kind === 'eventGuest' && !proxyConfirmed) throw Error();
  if (!validRegistrationName(registrationName)) throw Error();
  const {kind, subjectId, basicVersion, additionalVersion, travelVersion} = profile;
  if ((ticket === 'manual' && !completePassportInput(passport)) || (ticket === 'saved' && !travelVersion)) throw Error();
  return {
    subjectId,
    kind,
    emergencyContact: contact,
    registrationName: registrationName.trim(),
    ...(kind === 'eventGuest' ? {proxyConfirmed:true} : {}),
    basicVersion: validId(basicVersion) ? basicVersion : null,
    additionalVersion: validId(additionalVersion) ? additionalVersion : null,
    ...(guest ? {guest: Object.fromEntries(
      (['birthDate', 'gender', 'mobile', 'email'] as const).flatMap(key =>
        guest[key] === undefined ? [] : [[key, guest[key].trim()]]),
    )} : {}),
    ...(needs?.trim() ? {needs: needs.trim()} : {}),
    useContact: true,
    ...(kind !== 'self' ? {useApplicantContact: !guest?.mobile} : {}),
    choice: independent ? 'independent' : ticket === 'pending' ? 'pending' : 'office',
    delegateToOffice: !independent,
    ...(ticket === 'saved' ? {travelVersion} : ticket === 'manual' ? {passport: passportWire(passport)} : {}),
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

export function personalIntake(row: RegistrationWindowMember) {
  if (!('lateRegistration' in row) || row.receipt || !isAnnualWindow(row)) return;
  const grant = row.lateRegistration;
  if (!grant || typeof grant !== 'object' || !('revision' in grant) || !validId(grant.revision) ||
      !('until' in grant) || typeof grant.until !== 'string') return;
  const until = Date.parse(grant.until);
  if (Date.parse(row.closesAt) < until && until <= Date.parse(row.endsAt)) return grant.until;
}

export function canApply(row: RegistrationWindowMember) {
  if ('lateRegistration' in row && !(Date.now() < Date.parse(personalIntake(row) ?? ''))) return false;
  return row.mode === 'live' && row.phase === 'open' &&
    !('guestPolicyUnavailable' in row && row.guestPolicyUnavailable === true);
}
