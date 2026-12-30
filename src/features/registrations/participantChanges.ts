import type {
  RegistrationWindowMember,
  RegistrationStayResult,
  createRegistrationWindowsClient,
} from '@hallelujahhomechurch/operations-client';
import {basicChange} from './basicChange';
import type {EmergencyContact} from './EmergencyFields';
import type {TicketDraft, TicketSave} from './PassportFollowUp';
import {independentFlights, office, splitFlights, self, validId, type Editable, type Auth} from './annual';
import {type Passport} from './passport';
import {annualRequest} from './annualTransport';
import {deadlinePassed} from './stayDeadline';
import {mayLeaveFamily, stayRequest, type Selection} from './Stay';

export type TicketProgress = 'pending' | 'booking' | 'purchased';

type MemberApi = ReturnType<typeof createRegistrationWindowsClient>['me'];
export type Person = NonNullable<RegistrationWindowMember['participants']>[number] & {
  ticketProgress?: TicketProgress;
  joint?: boolean;
  pendingFlightOptionId?: string;
  rebook?: boolean;
  awaitingPassport?: boolean;
  canChangeFlight?: boolean;
  canDelegateFlight?: boolean;
};
export const flightOptions = {
  assisted: office,
  overseas: independentFlights.overseas,
  specialCircumstances: independentFlights.specialCircumstances,
};
export type Flight = keyof typeof flightOptions;
export const options = Object.keys(flightOptions) as Flight[];
export function currentFlight(member: Person) {
  if (officeBooking(member)) return 'assisted';
  const id = 'flightOptionId' in member ? member.flightOptionId : undefined;
  return splitFlights.find((key) => independentFlights[key] === id);
}
// The published client's person method forwards its body unchanged. Limit the
// additive command to windows explicitly advertising this server capability.
type ChangeFlight = (
  body: {
    eventId: string;
    entryId: string;
    person: {
      action: 'flight';
      subjectId: string;
      revision: string;
      agentVersion?: string;
      flightOptionId: string;
      delegate?: true;
    };
  },
  signal: AbortSignal,
) => ReturnType<MemberApi['person']>;

export function ticketProgress(member: Pick<Person, 'ticketProgress' | 'bookingState'>) {
  return member.ticketProgress ?? member.bookingState;
}

export function ticketProgressLabel(member: Pick<Person, 'ticketProgress' | 'bookingState'>, t: import('./PassportFields').Labels) {
  const progress = ticketProgress(member);
  if (progress === 'pending') return t.party.ticketPending;
  if (progress === 'booking') return t.party.ticketBooking;
  if (progress === 'purchased') return t.party.ticketPurchased;
  return progress ? t.party[progress] : undefined;
}

export function officeBooking(member: Person) {
  return member.choice === 'office' || member.choice === 'pending';
}
export type Snapshot = {
  ticketProgress?: TicketProgress;
  canEditRegistrationPassport?: boolean;
  passportStatus?: 'missing' | 'provided' | 'overdue' | 'unverified';
  passportMissing?: string[];
  photoVersion?:string;
  firstPhotoRequired?:boolean;
  pendingPhotoVersion?:string;
  sourcePhotoVersion?:string;
  eventPassportFields?:Passport;
  canSupplementPhoto?:boolean;
  photoSupplementBlockedReason?: string;
  careReview?: boolean;
  supplementPassportVersion?:string;
  passportMode?: 'booking' | 'event';
  passportUntil?: string;
  eventPassportVersion?: string;
  eventPassportProvided?: boolean;
  eventPassportUnverified?: boolean;
  canEditEventPassport?: boolean;
  peerTicket?: import('./PassportFollowUp').Status;
  basic?: Omit<Editable, 'email'> & {needs: string};
  registrationEmail?: string;
  registrationContactSource?: 'participant' | 'applicant';
  activityVersion?: string;
  activityUntil?: string;
  basicVersion?: string;
  basicUntil?: string;
  basicUpdated?: string;
  identityLocked?: boolean;
  profileSyncStatus?: "pending" | "updated" | "rejected";
  identityLockReason?: 'downloaded' | 'booked' | 'unverified';
  subjectId: string;
  name: string;
  kind: 'self' | 'elder' | 'child' | 'eventGuest';
  needs?: string;
  canSave?: boolean;
  canEditEmergency?: boolean;
  emergencyContact?: EmergencyContact;
  emergencyVersion?: string;
};
// During the Account cutover a receipt can contain additional profile
// attributes. Keep only event fields in memory on both original and peer reads.
export function eventSnapshot(person: Snapshot): Snapshot {
  const {photoVersion, passportMode, passportUntil, eventPassportVersion, eventPassportProvided, eventPassportUnverified, canEditEventPassport, peerTicket, registrationEmail, registrationContactSource, activityVersion, activityUntil,
    basicVersion, basicUntil, basicUpdated, identityLocked, identityLockReason, ticketProgress, canEditRegistrationPassport, subjectId, name, kind,
    needs, canSave, canEditEmergency, emergencyContact, emergencyVersion, basic} = person;
  return {
    ...(person.kind === 'self' && person.profileSyncStatus && {profileSyncStatus: person.profileSyncStatus}),
    passportStatus: person.passportStatus, passportMissing: person.passportMissing,
    supplementPassportVersion: person.supplementPassportVersion,
    canSupplementPhoto: person.canSupplementPhoto, photoSupplementBlockedReason: person.photoSupplementBlockedReason,
    careReview: person.careReview, firstPhotoRequired: person.firstPhotoRequired, pendingPhotoVersion: person.pendingPhotoVersion,
    sourcePhotoVersion: person.sourcePhotoVersion,
    photoVersion, passportMode, passportUntil, eventPassportVersion, eventPassportProvided, eventPassportUnverified, canEditEventPassport, peerTicket, registrationEmail, registrationContactSource, activityVersion, activityUntil,
    basicVersion, basicUntil, basicUpdated, identityLocked, identityLockReason, ticketProgress, canEditRegistrationPassport, subjectId, name, kind,
    needs, canSave, canEditEmergency, emergencyContact, emergencyVersion,
    ...(typeof basic?.registrationName === 'string' && {basic: {
      registrationName: basic.registrationName, mobile: basic.mobile, gender: basic.gender,
      birthDate: basic.birthDate, needs: basic.needs,
    }}),
  };
}

export type Draft = {
  source: Snapshot;
  revision?: string;
  basic?: Editable;
  needs: string;
  contact?: EmergencyContact;
  firstTime: boolean;
  target?: Flight;
  delegate: boolean;
  ticket: TicketDraft;
  room?: Selection;
  roomVersion?: string;
  shared: boolean;
  touchedStay: boolean;
};

// Each owner validates its own version. A network failure can follow a committed
// write, so the caller must refresh before resending any part of the draft.
export type SaveSection = 'basic' | 'emergency' | 'ticket' | 'first' | 'flight' | 'stay';
export async function saveParticipant({
  peer,
  report,
  member,
  draft,
  api,
  auth,
  eventId,
  entryId,
  delegated,
  signal,
  basicChanged,
  contact,
  emergencyUntil,
  ticket,
  firstChanged,
  flightChanged,
  room,
  shared,
  stayStatus,
}: {
  peer?: import('./peer').Peer;
  report?: (section: SaveSection, saved: boolean) => void;
  member: Person;
  draft: Draft;
  api: MemberApi;
  auth: Auth;
  eventId: string;
  entryId: string;
  delegated?: boolean;
  signal: AbortSignal;
  basicChanged: boolean;
  contact?: EmergencyContact;
  emergencyUntil?: string;
  ticket?: TicketSave;
  firstChanged: boolean;
  flightChanged: boolean;
  room?: Selection;
  shared: boolean;
  stayStatus?: RegistrationStayResult;
}) {
  const {subjectId, revision, agentVersion, state} = member;
  const target = draft.target,
    original = currentFlight(member);
  if (draft.source.subjectId !== subjectId || draft.revision !== revision) throw Error();
  const requireActive = () => {
    signal.throwIfAborted();
    if (document.hidden) throw Error();
  };
  requireActive();
  if (room) stayRequest(room);
  if (room && shared && stayStatus?.choice==='family' && room.choice!=='family' && !room.leaveFamily) throw Error();
  if (room?.leaveFamily && (!shared || peer || delegated || agentVersion || member.position!==1 ||
      draft.source.kind!=='self' || member.requiresCare || !mayLeaveFamily(stayStatus))) throw Error();
  if (peer && (shared || agentVersion || delegated)) throw Error();
  if (peer && !member.joint && (!firstChanged || basicChanged || contact || ticket || flightChanged || room)) throw Error();
  const change = peer ? peer.change : api.person;
  const actor = !peer && (basicChanged || contact) ? await self(auth, signal) : undefined;
  const common = {eventId, entryId, subjectId: actor, participantId: subjectId};
  if (basicChanged && draft.basic) {
    const correction = basicChange(draft.source, draft.basic, draft.needs);
    const version=correction?.contactOnly && correction.basic.mobile===undefined && correction.basic.needs!==undefined
      ? draft.source.activityVersion ?? draft.source.basicVersion : draft.source.basicVersion;
    if (!correction || !validId(version)) throw Error();
    requireActive();
    try {
      report?.('basic', false);
      const result = peer ? await peer.update('basic',subjectId,{previous:version,[correction.contactOnly?'contact':'basic']:correction.basic},signal) : (await annualRequest(
        {
          ...common,
          action: 'annual_basic_update',
          basicVersion: version,
          ...correction,
        },
        auth,
        signal,
      )) as {saved: boolean};
      if (!result.saved) throw Error();
      report?.('basic', true);
    } catch (e) {
      if ((e as {status?: number}).status === 400) return 'invalidBasic';
      throw e;
    }
  }
  if (contact) {
    requireActive();
    if (emergencyUntil !== undefined && deadlinePassed(Date.parse(emergencyUntil))) return 'expiredEmergency';
    report?.('emergency', false);
    const result = peer ? await peer.update('emergency',subjectId,{previous:draft.source.emergencyVersion,contact},signal) : (await annualRequest(
      {
        ...common,
        action: 'annual_emergency_update',
        emergencyVersion: draft.source.emergencyVersion,
        emergencyContact: contact,
      },
      auth,
      signal,
    )) as {saved: boolean};
    if (!result.saved) throw Error();
    report?.('emergency', true);
  }
  if (ticket) {
    requireActive();
    report?.('ticket', false);
    if (!(await ticket.submit(signal))) throw Error();
    report?.('ticket', true);
  }
  let rev = revision;
  if (ticket && (firstChanged || (room && !shared))) {
    rev = await nextRevision(revision, original, true);
  }
  const agent = agentVersion ? {agentVersion} : {};
  if (firstChanged) {
    if (!validId(rev)) throw Error();
    requireActive();
    report?.('first', false);
    await change(
      {
        entryId,
        eventId,
        person: {action: 'correct', revision: rev, subjectId, ...agent, firstTime: draft.firstTime},
      },
      signal,
    );
    report?.('first', true);
    if (flightChanged || (room && !shared)) rev = await nextRevision(rev, original);
  }
  // A write rotates the person revision. Never continue across an entry,
  // mandate, lodging or flight change made by another editor.
  async function nextRevision(previous: string | undefined, expected?: Flight, afterTicket = false) {
    const fresh = peer ? {...await peer.read(signal),delegations:undefined} : (await api.query({}, signal)).rows.find((r) => r.eventId === eventId);
    const next = delegated
      ? fresh?.delegations?.find((p) => p.entryId === entryId && p.subjectId === subjectId)
      : fresh?.receipt?.entryId === entryId
        ? fresh.participants?.find((p) => p.subjectId === subjectId)
        : undefined;
    if (
      !next ||
      next.agentVersion !== agentVersion ||
      next.state !== state ||
      next.firstTime !== (afterTicket ? member.firstTime : draft.firstTime) ||
      (afterTicket && (next.returned || ticketProgress(next as Person) !== ticketProgress(member))) ||
      !validId(next.revision) ||
      (!afterTicket && next.revision === previous) ||
      next.pendingStay ||
      next.ticketChange === 'pending' ||
      currentFlight(next) !== expected ||
      next.stay?.choice !== member.stay?.choice ||
      next.stay?.groupId !== member.stay?.groupId
    )
      throw Error();
    return next.revision;
  }
  if (flightChanged) {
    if (!target) throw Error();
    if (!validId(rev)) throw Error();
    requireActive();
    const submit = change as MemberApi['person'] & ChangeFlight;
    report?.('flight', false);
    await submit(
      {
        eventId,
        entryId,
        person: {
          subjectId,
          revision: rev,
          action: 'flight',
          ...agent,
          flightOptionId: flightOptions[target],
          ...(target === 'assisted' ? {delegate: true} : {}),
        },
      },
      signal,
    );
    report?.('flight', true);
    if (room) rev = await nextRevision(rev, target);
  }
  if (room) {
    requireActive();
    if (shared) {
      if (!stayStatus || stayStatus.revision !== draft.roomVersion) throw Error();
      report?.('stay', false);
      const result = await api.stay(
        {eventId, entryId, stay: {action: 'change', revision: stayStatus.revision, ...stayRequest(room)}},
        signal,
      );
      if (!validId(result.revision) || result.revision === stayStatus.revision) throw Error();
    } else {
      if (!validId(rev) || (room.choice === 'family' && (member.position===1 || !!member.agentVersion || !validId(draft.roomVersion) || draft.roomVersion!==stayStatus?.revision || (room.previewGroupId && room.previewGroupId!==stayStatus?.groupId)))) throw Error();
      report?.('stay', false);
      await change(
        {
          eventId,
          entryId,
          person: {subjectId, revision: rev, action: 'stay', ...agent, ...stayRequest(room), ...(room.choice==='family'&&{previewRevision:draft.roomVersion})},
        },
        signal,
      );
    }
    report?.('stay', true);
  }
  return 'saved';
}
