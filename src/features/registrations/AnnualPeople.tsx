import {useEffect, useState, useRef, useCallback} from 'react';
import type {
  RegistrationWindowMember,
  RegistrationStayResult,
  createRegistrationWindowsClient,
} from '@hallelujahhomechurch/operations-client';
import {independentFlights, splitFlights, self, validId, type Auth} from './annual';
import {PersonalStay, stayRequest, familyNotice, type Selection} from './Stay';
import {annualRequest} from './annualTransport';
import {PassportFollowUp, type Labels} from './PassportFields';

type Person = NonNullable<RegistrationWindowMember['participants']>[number];
function officeBooking(member: Person) {
  return member.choice === 'office' || member.choice === 'pending';
}
function ticketLabel(member: Person, t: Labels) {
  if (officeBooking(member)) return t.assisted;
  // Older receipts can contain contact even though the client narrows choice for new submissions.
  const choice: string = member.choice;
  if (choice === 'contact') return t.legacyContact;
  if (member.ticketChange === 'independent') return t.party.noTicket;
  const id = 'flightOptionId' in member ? member.flightOptionId : undefined;
  const key = splitFlights.find((key) => independentFlights[key] === id);
  return key ? t[key] : t.independent;
}
export type ParticipantNames = {scope: string; bySubject: Map<string, string>};
export function nameScope(entryId: string, members: Person[], resume: number) {
  return JSON.stringify([entryId, resume, members.map((p) => [p.subjectId, p.agentVersion, p.state])]);
}
type Snapshot = {
  subjectId: string;
  name: string;
  kind: 'self' | 'elder' | 'child';
  needs?: string;
  canSave?: boolean;
};
type PersonAction = 'cancel' | 'correct' | 'reapply' | 'independent';
type Props = {
  locale: import('@/i18n/locales').Locale;
  resume: number;
  members: Person[];
  row: RegistrationWindowMember;
  entryId: string;
  auth: Auth;
  labels: Labels;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  refresh: () => void;
  delegated?: boolean;
  stayStatus?: RegistrationStayResult;
  onNames?: (names: ParticipantNames | undefined) => void;
};

export function AnnualPeople(props: Props) {
  const {
    row: {eventId},
    auth,
    labels: t,
    entryId,
    members,
    onNames,
    resume,
  } = props;
  const keys = members.map((p) => p.subjectId).join(',');
  const activeKeys = members
    .filter((p) => p.state === 'active')
    .map((p) => p.subjectId)
    .join(',');
  const permissions = nameScope(entryId, members, resume);
  const [lastScope, setLastScope] = useState(permissions);
  const [people, setPeople] = useState<Snapshot[]>();
  const [failed, setFailed] = useState(false);
  const [ticketStates, setTicketStates] = useState<Record<string, string>>({});
  const onTicket = useCallback(
    (subjectId: string, state: string) => setTicketStates((old) => ({...old, [subjectId]: state})),
    [],
  );
  const waiting = members.filter(
    (p) =>
      p.state === 'active' &&
      officeBooking(p) &&
      p.ticketChange !== 'pending' &&
      ['missing', 'returned'].includes(ticketStates[p.subjectId]),
  ).length;
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const subjectId = await self(auth, signal);
      async function read(subjects: string[]) {
        const {people} = (await annualRequest(
          {action: 'annual_people', subjectId, eventId, entryId, subjects},
          auth,
          signal,
        )) as {people: Snapshot[]};
        if (
          !Array.isArray(people) ||
          people.length !== subjects.length ||
          people.some((p, i) => p.subjectId !== subjects[i] || !p.name?.trim())
        )
          throw Error();
        return people;
      }
      // An added person may still be awaiting the Account receipt. Keep active
      // family members available, without inventing a name for that new row.
      const people = await read(keys.split(',')).catch((e) => {
        signal.throwIfAborted();
        if (!activeKeys || keys === activeKeys || e?.status === 429) throw e;
        return read(activeKeys.split(','));
      });
      if (!signal.aborted) {
        setLastScope(permissions);
        setFailed(false);
        setPeople(people);
        onNames?.({scope: permissions, bySubject: new Map(people.map((p) => [p.subjectId, p.name]))});
      }
    }
    load().catch(() => {
      if (!signal.aborted) {
        onNames?.(undefined);
        setPeople(undefined);
        setFailed(true);
      }
    });
    return () => controller.abort();
  }, [auth, keys, activeKeys, eventId, entryId, attempt, onNames, resume, permissions]);
  if (failed)
    return (
      <p role="alert">
        {t.failed}{' '}
        <button
          className="underline min-h-11"
          onClick={() => {
            setFailed(false);
            retry((n) => n + 1);
          }}
        >
          {t.retry}
        </button>
      </p>
    );
  if (!people) return <p>{t.loading}</p>;
  return (
    <div className="space-y-3" hidden={lastScope !== permissions}>
      <p>
        {members.filter((p) => p.state === 'active' || p.state === 'cancel_pending').length} {t.party.count}
        {waiting > 0 && ' · ' + waiting + ' ' + t.party.count + t.party.wait}
      </p>
      {members.map((member) => {
        const person = people.find((p) => p.subjectId === member.subjectId);
        if (!person)
          return (
            <p key={member.subjectId} role="alert">
              {t.failed}{' '}
              <button type="button" className={button} onClick={() => retry((n) => n + 1)}>
                {t.retry}
              </button>
            </p>
          );
        return (
          <RecordPerson
            key={[
              member.subjectId,
              member.agentVersion,
              member.returnId,
              member.revision,
              member.state,
              member.bookingState,
              member.ticketChange,
              member.pendingStay?.choice,
              member.stay?.choice,
            ].join('/')}
            {...props}
            onTicket={onTicket}
            childNames={members
              .filter((m) => m.requiresCare && m.state === 'active')
              .map((m) => people.find((p) => p.subjectId === m.subjectId)?.name)
              .filter((v): v is string => !!v)}
            person={person}
            member={member}
          />
        );
      })}
    </div>
  );
}

const button = 'min-h-11 text-left font-semibold text-primary underline disabled:opacity-50';
function RecordPerson({
  locale,
  resume,
  auth,
  row,
  entryId,
  api,
  labels: t,
  refresh,
  person,
  member,
  delegated,
  stayStatus,
  members,
  childNames,
  onTicket,
}: Props & {
  childNames: string[];
  person: Snapshot;
  member: Person;
  onTicket: (id: string, state: string) => void;
}) {
  const {eventId} = row;
  const {subjectId, state, revision, agentVersion} = member;
  const [selected, setSelected] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stayEdit, setStayEdit] = useState<Selection>();
  const [confirm, setConfirm] = useState<PersonAction>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function run(action: 'save' | 'contact' | 'stay' | PersonAction) {
    if (pending.current || document.hidden || (action === 'stay' && !canEditStay)) return;
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setError(false);
    try {
      if (action === 'save') {
        const result = (await annualRequest(
          {
            action: 'annual_save_guest',
            subjectId: await self(auth, signal),
            eventId,
            entryId,
            guestId: subjectId,
            save: true,
          },
          auth,
          signal,
        )) as {saved: boolean};
        if (!result.saved) throw Error();
        if (!signal.aborted) setSaved(true);
        return;
      }
      if (action === 'contact') {
        const result = (await annualRequest(
          {action: 'annual_confirm_contact', subjectId, eventId, entryId, agentVersion, confirm: true},
          auth,
          signal,
        )) as {confirmed: boolean};
        if (!result.confirmed) throw Error();
      } else {
        if (!validId(revision)) throw Error();
        if (
          action === 'stay' &&
          (!stayEdit || stayEdit.choice === 'family' || (stayEdit.choice === 'friends' && !stayEdit.code))
        )
          throw Error();
        const person =
          action === 'stay'
            ? ({action, subjectId, revision, ...stayRequest(stayEdit!)} as const)
            : action === 'correct'
              ? ({action, subjectId, revision, firstTime: !member.firstTime} as const)
              : {action, subjectId, revision};
        await api.person(
          {eventId, entryId, person: {...person, ...(agentVersion ? {agentVersion} : {})}},
          signal,
        );
      }
      if (!signal.aborted) refresh();
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      pending.current = null;
      if (!signal.aborted) {
        setBusy(false);
        setConfirm(undefined);
        setStayEdit(undefined);
      }
    }
  }
  const active = state === 'active';
  const caregiver = members.find((p) => p.position === 1);
  const needsCaregiver =
    person.kind === 'child' && (caregiver ? caregiver.state !== 'active' : row.receipt?.state === 'canceled');
  const isFirst = member.position === 1 || person.kind === 'self';
  const pendingStay =
    member.pendingStay ??
    members.find(
      (m) => member.position !== undefined && m.pendingStay?.affectedPositions?.includes(member.position),
    )?.pendingStay;
  const hasPending = !!pendingStay || (isFirst && members.some((m) => m.pendingStay));
  const confirmed = (delegated ? member.entryState : row.receipt?.state) === 'confirmed';
  const canCancel = active && confirmed && !hasPending;
  const familyLocked = member.familyLocked === true;
  const canEditStay =
    canCancel &&
    !!revision &&
    !!row.stayEnabled &&
    !row.stayLocked &&
    !familyLocked &&
    !!member.stay &&
    !stayStatus?.pending &&
    !stayStatus?.locked &&
    !stayStatus?.familyLocked &&
    (!isFirst ||
      !members.some(
        (p) =>
          p.requiresCare &&
          (p.ticketChange === 'pending' || !['active', 'canceled', 'rejected'].includes(p.state ?? '')),
      )) &&
    !member.requiresCare &&
    member.ticketChange !== 'pending' &&
    (!delegated || person.kind === 'elder') &&
    (!isFirst ||
      (!('splitAuthority' in row && row.splitAuthority === true) && member.stay.choice !== 'family'));
  const status =
    state === 'append_pending'
      ? t.pending
      : state === 'rejected'
        ? t.rejected
        : state && state !== 'active'
          ? t.party[state]
          : row.receipt && !delegated
            ? t[row.receipt.state]
            : '';
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2 rounded-xl border border-line bg-paper p-4">
      <h3 className="font-semibold">
        {person.name}
        {status && ' · ' + status}
      </h3>
      <p className="text-sm">
        {t.party.first} · {member.firstTime ? t.party.yes : t.party.no}　
        {ticketLabel(member, t)}
      </p>
      {member.stay && (
        <div className="text-sm">
          <p>
            {t.party.stay} · {t.party[member.stay.choice]}
            {member.stay.groupId && ' · ' + member.stay.groupId.slice(0, 8)}
          </p>
          {pendingStay && (
            <p role="status">
              {t.party.stayPending} · {t.party[pendingStay.choice]}
            </p>
          )}
          {familyLocked && (delegated || ('splitAuthority' in row && row.splitAuthority === true)) && (
            <p>
              {familyNotice(
                t.party,
                !delegated && person.kind === 'self' ? member.familyHostName : undefined,
                row.stayLocked,
              )}
            </p>
          )}
          {member.requiresCare && <p>{t.party.childStay}</p>}
          {canEditStay && (delegated || members.length > 1 || ('splitAuthority' in row && row.splitAuthority === true)) &&
            (stayEdit ? (
              <>
                {isFirst && childNames.length > 0 && (
                  <p>
                    {t.party.childStay} {childNames.join('、')}
                  </p>
                )}
                <PersonalStay
                  original={member.stay.choice}
                  eventId={eventId}
                  labels={t}
                  api={api}
                  value={stayEdit}
                  change={setStayEdit}
                  submit={() => void run('stay')}
                  close={() => setStayEdit(undefined)}
                  name={person.name}
                />
              </>
            ) : (
              <button
                className={button}
                type="button"
                onClick={() =>
                  setStayEdit({choice: member.stay?.choice === 'friends' ? 'friends' : 'office'})
                }
              >
                {t.party.personStay} · {person.name}
              </button>
            ))}
        </div>
      )}
      {member.bookingState && <p>{t.party[member.bookingState]}</p>}
      {member.ticketChange === 'pending' && <p role="status">{t.party.changePending}</p>}
      {person.needs && (
        <p className="whitespace-pre-wrap wrap-anywhere text-sm">
          {t.party.needs} · {person.needs}
        </p>
      )}
      {member.contactPending && validId(agentVersion) && (
        <p>
          {t.party.pendingContact}{' '}
          <button type="button" className={button} onClick={() => void run('contact')}>
            {t.party.confirmContact}
          </button>
        </p>
      )}
      {person.canSave &&
        !delegated &&
        (saved ? (
          <p>{t.party.saved}</p>
        ) : (
          <>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={selected} onChange={(e) => setSelected(e.target.checked)} />
              {t.party.save}
            </label>
            {selected && (
              <p>
                {t.party.pendingSave}{' '}
                <button type="button" className={button} onClick={() => void run('save')}>
                  {t.party.submitSave}
                </button>
              </p>
            )}
          </>
        ))}
      {active &&
        !hasPending &&
        officeBooking(member) &&
        member.ticketChange !== 'pending' &&
        (delegated ||
          (row.ticketFollowUp && person.kind === 'self') ||
          row.dependentTicketSubjects?.includes(subjectId)) && (
          <PassportFollowUp
            locale={locale}
            resume={resume}
            onTicket={onTicket}
            dependent={person.kind === 'self' ? undefined : subjectId}
            eventId={eventId}
            entryId={entryId}
            auth={auth}
            labels={t}
          />
        )}
      {revision && !hasPending && (
        <div className="flex flex-wrap gap-x-4">
          {row.phase === 'open' && (active || state === 'append_pending') && (
            <button className={button} onClick={() => setConfirm('correct')}>
              {t.party.correct}
            </button>
          )}
          {canCancel && officeBooking(member) && !member.ticketChange && (
            <button className={button} onClick={() => setConfirm('independent')}>
              {t.party.toIndependent} · {person.name}
            </button>
          )}
          {canCancel && (
            <button className={button} onClick={() => setConfirm('cancel')}>
              {t.requestCancel} · {person.name}
            </button>
          )}
          {state === 'canceled' &&
            row.phase === 'open' &&
            (needsCaregiver ? (
              <p>{t.party.caregiverFirst}</p>
            ) : (
              <button className={button} onClick={() => setConfirm('reapply')}>
                {t.party.reapply}
              </button>
            ))}
        </div>
      )}
      {!hasPending && confirm && (confirm !== 'reapply' || !needsCaregiver) && (
        <div>
          {(confirm === 'cancel' || confirm === 'independent') && (
            <p>
              {member.bookingState && t.party[member.bookingState] + ' · '}
              {t.party.follow}
            </p>
          )}
          <button className={button} onClick={() => void run(confirm)}>
            {person.name} ·{' '}
            {confirm === 'correct'
              ? t.party.correct + ' → ' + (member.firstTime ? t.party.no : t.party.yes)
              : confirm === 'cancel'
                ? t.requestCancel
                : confirm === 'independent'
                  ? t.party.toIndependent
                  : t.party.reapply}
          </button>
          <button className={button + ' ml-4'} onClick={() => setConfirm(undefined)}>
            {t.party.back}
          </button>
        </div>
      )}
      {error && (
        <p role="alert">
          {t.party.reconnect}{' '}
          <button className={button} onClick={refresh}>
            {t.retry}
          </button>
        </p>
      )}
    </fieldset>
  );
}
