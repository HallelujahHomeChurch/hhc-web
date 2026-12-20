import {EmergencyFields, emergencyValue, type EmergencyContact} from './EmergencyFields';
import {CancellationDialog,dangerButton} from './CancellationDialog';
import {RegistrationBasic,type BasicRecord} from './RegistrationBasic';
import {CardEditing} from './RegistrationField';
import {savedType,guestLabel,guestPolicy,possibleGuests} from './GuestPolicy';
import {RegistrationField, useEditor, EditScope} from './RegistrationField';
import {useContext} from 'react';
import {useEffect, useState, useRef, useCallback} from 'react';
import {useLayoutEffect} from 'react';
import type {
  RegistrationWindowMember,
  RegistrationStayResult,
  createRegistrationWindowsClient,
} from '@hallelujahhomechurch/operations-client';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {office, independentFlights, splitFlights, self, validId, type Auth} from './annual';
import {PersonalStay, stayRequest, familyNotice, type Selection} from './Stay';
import {annualRequest} from './annualTransport';
import {PassportFollowUp, type Labels} from './PassportFields';

type Person = NonNullable<RegistrationWindowMember['participants']>[number] & {
  pendingFlightOptionId?: string;
  rebook?: boolean;
  awaitingPassport?: boolean;
  canChangeFlight?: boolean;
  canDelegateFlight?: boolean;
};
const flightOptions = {
  assisted: office,
  overseas: independentFlights.overseas,
  specialCircumstances: independentFlights.specialCircumstances,
};
type Flight = keyof typeof flightOptions;
const options = Object.keys(flightOptions) as Flight[];
function currentFlight(member: Person) {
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
) => ReturnType<Props['api']['person']>;

function officeBooking(member: Person) {
  return member.choice === 'office' || member.choice === 'pending';
}
function ticketLabel(member: Person, t: Labels) {
  const key = currentFlight(member);
  if (key) return t[key];
  // Older receipts can contain contact even though the client narrows choice for new submissions.
  const choice: string = member.choice;
  if (choice === 'contact') return t.legacyContact;
  if (member.ticketChange === 'independent') return t.party.noTicket;
  return t.independent;
}
export type ParticipantNames = {scope: string; bySubject: Map<string, string>};
export function nameScope(entryId: string, members: Person[], resume: number) {
  return JSON.stringify([entryId, resume, members.map((p) => [p.subjectId, p.agentVersion, p.state])]);
}
type Snapshot = BasicRecord & {
  subjectId: string;
  name: string;
  kind: 'self' | 'elder' | 'child' | 'eventGuest';
  needs?: string;
  canSave?: boolean;
  canEditEmergency?: boolean;
  emergencyContact?: EmergencyContact;
  emergencyVersion?: string;
};
type PersonAction = 'cancel' | 'correct' | 'reapply' | 'flight';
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
  canCancelAll?: boolean;
  stayStatus?: RegistrationStayResult;
  onAppend?: () => void;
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
  const scope = useContext(EditScope);
  const pendingContacts = new Set(people?.filter(p => p.canEditEmergency && !p.emergencyContact).map(p => p.subjectId));
  const tasks = members.filter(
    (p) =>
      p.state === 'active' &&
      officeBooking(p) &&
      p.ticketChange !== 'pending' &&
      ['missing', 'returned', 'confirm', 'closed', 'failed'].includes(ticketStates[p.subjectId]),
  );
  const pendingTasks = members.filter(p => p.state === 'active' &&
    (pendingContacts.has(p.subjectId) || p.contactPending || (tasks.includes(p) && ['missing','returned','confirm'].includes(ticketStates[p.subjectId]))));
  const waiting = pendingTasks.length;
  const [savedPerson,showSaved]=useState<string>();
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
      }
    }
    load().catch(() => {
      if (!signal.aborted) {
        setPeople(undefined);
        setFailed(true);
      }
    });
    return () => controller.abort();
  }, [auth, keys, activeKeys, eventId, entryId, attempt, resume, permissions]);
  const loading = !people || lastScope !== permissions || Object.values(ticketStates).includes('loading');
  // Report a usable list only once the passport rows have their final layout.
  // A failed status has its own retry row and must not block the other actions.
  useLayoutEffect(() => {
    onNames?.(loading ? undefined : {
      scope: permissions,
      bySubject: new Map(people.map((p) => [p.subjectId, p.name])),
    });
  }, [onNames, people, permissions, loading]);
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
  const placeholder = loading && (
    <div role="status" aria-label={t.party.members} className="space-y-3">
      <p className="flex min-h-11 items-center gap-2">
        <strong className="text-lg">{t.party.members}</strong>
        <span className="text-sm text-muted">{t.loading}</span>
      </p>
      {members.map((member) => (
        <div key={member.subjectId} aria-hidden="true"
          className="space-y-4 rounded-xl border border-line bg-paper p-4">
          <div className="h-6 w-1/4 rounded bg-line" />
          <div className="h-11 w-1/3 rounded bg-line" />
          <div className="h-11 w-1/2 rounded bg-line" />
          {officeBooking(member) && <div className="h-11 w-1/3 rounded bg-line" />}
        </div>
      ))}
    </div>
  );
  if (!people) return placeholder;
  const cards = (
    <div className="space-y-3" hidden={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 aria-live="polite" className="font-bold text-lg">
          {props.delegated ? t.party.delegatedRecords : t.party.members} ·{' '}
          {members.filter((p) => p.state !== 'canceled' && p.state !== 'rejected').length} {t.party.count}
          {waiting > 0 && (
            <span className="ml-2 text-sm font-normal text-muted">
              {waiting} {t.party.count}
              {pendingContacts.size ? t.emergency.waiting : pendingTasks.some(p=>p.contactPending || ticketStates[p.subjectId]==='confirm') ? t.actionNeeded : t.party.wait}
            </span>
          )}
        </h2>
        {props.onAppend && possibleGuests(guestPolicy(props.row).types,[],members).length>0 && (
          <button
            type="button"
            className="min-h-11 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-primary"
            onClick={() => {
              if (scope?.release() !== false) props.onAppend?.();
            }}
          >
            ＋ {t.party.append}
          </button>
        )}
      </div>
      {savedPerson && <p role="status">{t.originalEntry} · {people.find(p=>p.subjectId===savedPerson)?.name}</p>}
      {waiting > 0 && <div className="rounded-xl bg-primary-soft p-3">
        {pendingTasks.map(p=><button key={p.subjectId} type="button" className="min-h-11 block font-semibold text-primary"
          onClick={()=>{
            if(scope?.release()===false)return;
            const card=document.getElementById('person-'+entryId+'-'+p.subjectId);
            card?.querySelector<HTMLButtonElement>('[data-person-toggle][aria-expanded=false]')?.click();
            card?.focus();
            card?.scrollIntoView?.({block:'center'});
          }}>{people.find(x=>x.subjectId===p.subjectId)?.name} · {t.pendingJump} →</button>)}
      </div>}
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
              member.canDelegateFlight,
              member.pendingStay?.choice,
              member.stay?.choice,
            ].join('/')}
            {...props}
            reloadBasic={(saved)=>{showSaved(saved ? member.subjectId : undefined);retry(n=>n+1)}}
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
  // Keep the editor and file inputs mounted, but masked, across a tab switch.
  return <>{placeholder}{cards}</>;
}

const button =
  'min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4 disabled:opacity-50';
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
  canCancelAll,
  reloadBasic,
  onTicket,
}: Props & {
  reloadBasic:(saved:boolean)=>void;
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
  const [target, choose] = useState<Flight>();
  const [delegate, consent] = useState(false);
  const original = currentFlight(member);
  const requested = options.find((key) => flightOptions[key] === member.pendingFlightOptionId);
  const solo =
    !delegated && members.length === 1 && !('splitAuthority' in row && row.splitAuthority === true);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function run(action: 'save' | 'contact' | 'stay' | PersonAction) {
    if (pending.current || document.hidden || (action === 'stay' && !canEditStay)) return;
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setError(false);
    let succeeded=false;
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
        if (action === 'flight') {
          if (
            (target === 'assisted' && member.canDelegateFlight === false) ||
            !member.canChangeFlight ||
            !target ||
            target === original ||
            (target === 'assisted' && !delegate)
          )
            return;
          const submit: Props['api']['person'] & ChangeFlight = api.person as Props['api']['person'] &
            ChangeFlight;
          await submit(
            {
              eventId,
              entryId,
              person: {
                subjectId,
                revision,
                action,
                ...(agentVersion ? {agentVersion} : {}),
                flightOptionId: flightOptions[target],
                ...(target === 'assisted' ? {delegate: true} : {}),
              },
            },
            signal,
          );
          succeeded=true;
          if (!signal.aborted) refresh();
          return;
        }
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
      succeeded=true;
      if (!signal.aborted) refresh();
    } catch {
      if (!signal.aborted) setError(true);
    } finally {
      pending.current = null;
      if (!signal.aborted) {
        setBusy(false);
        if(succeeded || action==='cancel'){setConfirm(undefined);setStayEdit(undefined);setEditing(false)}
      }
    }
  }
  const active = state === 'active';
  const caregiver = members.find((p) => p.position === 1);
  const needsCaregiver =
    (person.kind === 'child' || member.requiresCare) && (caregiver ? caregiver.state !== 'active' : row.receipt?.state === 'canceled');
  const isFirst = member.position === 1 || person.kind === 'self';
  const caregiverBlocked =
    member.position === 1 &&
    members.some((p) => p.requiresCare && (p.state === 'active' || p.state === 'cancel_pending'));
  const pendingStay =
    member.pendingStay ??
    members.find(
      (m) => member.position !== undefined && m.pendingStay?.affectedPositions?.includes(member.position),
    )?.pendingStay;
  const hasPending = !!pendingStay || (isFirst && members.some((m) => m.pendingStay));
  const confirmed = (delegated ? member.entryState : row.receipt?.state) === 'confirmed';
  const canCancel = active && confirmed && !hasPending;
  const familyLocked = member.familyLocked === true;
  const cutoff = stayDeadlineOf(stayStatus) ?? stayDeadlineOf(member) ?? stayDeadlineOf(row);
  const stayClosed = useStayDeadline(cutoff);
  const canEditStay =
    !stayClosed &&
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
    (!delegated || person.kind === 'elder' || (person.kind === 'eventGuest' && member.requiresCare === false)) &&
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
  const [editing,setEditing]=useState(false);
  const [expanded, expand] = useState(members.length === 1);
  const editor = useEditor(!!confirm || !!stayEdit, busy, t.party.discard, () => {
    setConfirm(undefined);
    setStayEdit(undefined);
    choose(undefined);
    consent(false);
  });
  const scope = useContext(EditScope);
  function start(action: PersonAction) {
    if (!editor.start() || confirm === action) return;
    setConfirm(action);
    if (action === 'flight') choose(original);
  }
  const snapshot = savedType(member);
  const identity = delegated ? undefined : person.kind === 'self' ? t.party.applicant :
    snapshot ? guestLabel(snapshot,locale,t.party.familyMember) :
    person.kind === 'child' || person.kind === 'elder' ? t.party[person.kind] : t.party.familyMember;
  return (
    <CardEditing.Provider value={editing ? undefined : t.party.edit}>
    <fieldset id={'person-'+entryId+'-'+subjectId} tabIndex={-1} disabled={busy} className="scroll-mt-24 min-w-0 space-y-2 rounded-xl border border-line bg-paper p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        {members.length > 1 ? (
          <button
            type="button"
            className="min-h-11 flex items-center gap-2 text-left text-primary"
            data-person-toggle
            aria-expanded={expanded}
            onClick={() => {
              if (scope?.release() !== false) {expand(!expanded);setEditing(false)}
            }}
          >
            <span aria-hidden>{expanded ? '−' : '+'}</span>
            <span className="font-bold text-lg">{person.name}</span>
          </button>
        ) : (
          <h3 className="text-lg font-bold">{person.name}</h3>
        )}
        <span className="text-sm text-muted">
          {[identity, (!solo || state !== 'active') && status].filter(Boolean).join(' · ')}
        </span>
        {(person.basicVersion || (active && person.canEditEmergency && person.emergencyContact) || (revision && !hasPending && (active || state==='append_pending'))) && (
          <button type="button" aria-label={(editing?t.cancelEdit:t.editPerson)+' · '+person.name}
            className="ml-auto min-h-11 rounded-full border border-line px-4 font-semibold text-primary"
            aria-pressed={editing} onClick={()=>{
              if(scope?.release()===false)return;
              expand(true);setEditing(!editing)
            }}>{editing?t.cancelEdit:t.editPerson}</button>
        )}
      </div>
      {editing&&<p className="text-sm text-muted">{t.changeSection}</p>}
      <div hidden={!expanded} className="border-t border-line pt-2">
        <RegistrationBasic person={person} labels={t} auth={auth} eventId={eventId} entryId={entryId}
          locale={locale} editing={editing} reload={(saved)=>{setEditing(false);reloadBasic(saved)}}/>
      </div>
      {active && person.canEditEmergency && (
        <EmergencyEditor key={person.emergencyVersion ?? 'missing'}
          person={person} expanded={expanded} eventId={eventId} entryId={entryId}
          auth={auth} labels={t} refresh={() => reloadBasic(false)} />
      )}
      <div hidden={!expanded} onChangeCapture={editor.change} className="space-y-2 border-t border-line pt-2">
        <RegistrationField
          label={t.party.first}
          name={person.name}
          action={t.party.edit}
          trigger={confirm === 'correct' ? editor.trigger : undefined}
          expanded={confirm === 'correct'}
          open={
            revision && !hasPending && row.phase === 'open' && (active || state === 'append_pending')
              ? () => start('correct')
              : undefined
          }
        >
          {member.firstTime ? t.party.yes : t.party.no}
        </RegistrationField>
        {confirm === 'correct' && !hasPending && (
          <div className="flex flex-wrap items-center gap-x-4">
            <p>
              {person.name} · {t.party.first} · {member.firstTime ? t.party.yes : t.party.no} →{' '}
              {member.firstTime ? t.party.no : t.party.yes}
            </p>
            <button className={button} onClick={() => void run('correct')}>
              {t.party.confirmEdit}
            </button>
            <button className={button} onClick={editor.back}>
              {t.party.back}
            </button>
          </div>
        )}
        <div className="border-t border-line pt-2">
          <RegistrationField
            label={t.party.flight}
            name={person.name}
            action={t.party.edit}
            trigger={confirm === 'flight' ? editor.trigger : undefined}
            expanded={confirm === 'flight'}
            open={
              revision && canCancel && member.canChangeFlight && member.ticketChange !== 'pending'
                ? () => start('flight')
                : undefined
            }
          >
            <p>{ticketLabel(member, t)}</p>
            {member.bookingState && <p className="text-sm font-semibold">{t.party[member.bookingState]}</p>}
          </RegistrationField>
        </div>
        {member.ticketChange === 'pending' && (
          <p role="status">
            {t.party.changePending}
            {requested && ' → ' + t[requested]}
          </p>
        )}
        {confirm === 'flight' && !hasPending && (
          <fieldset className="min-w-0 space-y-2 rounded-lg border border-line p-3">
            <legend className="font-semibold">
              {person.name} · {t.party.editFlight}
            </legend>
            {options.map((key) => (
              <label key={key} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name={'flight-' + subjectId}
                  disabled={key === 'assisted' && original !== key && member.canDelegateFlight === false}
                  checked={target === key}
                  onChange={() => {
                    choose(key);
                    consent(false);
                  }}
                />
                {t[key]}
                {key === 'assisted' &&
                  original !== key &&
                  member.canDelegateFlight === false &&
                  ' · ' + t.closed}
              </label>
            ))}
            {target === 'assisted' && original !== target && (
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" checked={delegate} onChange={(e) => consent(e.target.checked)} />
                {t.party.delegatedFlight}
              </label>
            )}
            <p className="text-sm text-muted">{t.party.follow}</p>
            <div className="flex flex-wrap justify-end gap-x-5">
              <button type="button" className={button} onClick={editor.back}>
                {t.party.back}
              </button>
              <button
                type="button"
                className="min-h-11 rounded-full bg-primary-solid px-4 text-primary-foreground disabled:opacity-50"
                disabled={!target || target === original || (target === 'assisted' && !delegate)}
                onClick={() => void run('flight')}
              >
                {t.party.sendFlight}
              </button>
            </div>
          </fieldset>
        )}
        {member.stay && !(solo && row.stayEnabled && (confirmed || row.receipt?.state === 'pending')) && (
          <div className="space-y-1 border-t border-line pt-2">
            <RegistrationField
              label={t.party.individualStay}
              name={person.name}
              action={t.party.edit}
              trigger={stayEdit ? editor.trigger : undefined}
              expanded={!!stayEdit}
              open={
                canEditStay && !solo
                  ? () => {
                      if (editor.start() && !stayEdit)
                        setStayEdit({choice: member.stay?.choice === 'friends' ? 'friends' : 'office'});
                    }
                  : undefined
              }
            >
              {t.party[member.stay.choice]}
              {member.stay.groupId && ' · ' + member.stay.groupId.slice(0, 8)}
            </RegistrationField>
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
            {canEditStay && stayEdit && (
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
                  close={editor.back}
                  name={person.name}
                />
              </>
            )}
          </div>
        )}
        {!person.basic && person.needs && (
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
        {(person.kind==='child'||person.kind==='elder') && person.canSave &&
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
      </div>
      {active &&
        !hasPending &&
        officeBooking(member) &&
        member.ticketChange !== 'pending' &&
        (delegated ||
          (row.ticketFollowUp && person.kind === 'self') ||
          row.dependentTicketSubjects?.includes(subjectId)) && (
          <div className="scroll-mt-24">
            <PassportFollowUp
              personId={subjectId}
              name={person.name}
              summary={!expanded}
              awaitingPassport={member.awaitingPassport}
              locale={locale}
              resume={resume}
              onTicket={onTicket}
              rebook={member.rebook}
              dependent={person.kind === 'self' ? undefined : subjectId}
              eventId={eventId}
              entryId={entryId}
              auth={auth}
              labels={t}
            />
          </div>
        )}
      <div hidden={!expanded}>
        {revision && !hasPending && (
          <div className="flex flex-wrap gap-x-4">
            {canCancel && caregiverBlocked && (
              <p className="text-sm text-muted">
                {t.party.caregiverCancel} {canCancelAll && t.party.wholeOption}
              </p>
            )}
            {canCancel && !caregiverBlocked && (!solo || !row.receipt?.entryVersion) && (
              <button
                className={dangerButton+' ml-auto'}
                aria-haspopup="dialog"
                aria-label={t.party.cancelOne + ' · ' + person.name}
                onClick={() => start('cancel')}
              >
                {t.party.cancelOne}
              </button>
            )}
            {state === 'canceled' &&
              row.phase === 'open' &&
              (needsCaregiver ? (
                <p>{t.party.caregiverFirst}</p>
              ) : (
                <button className={button} onClick={() => start('reapply')}>
                  {t.party.reapply}
                </button>
              ))}
          </div>
        )}
        {confirm==='cancel' && canCancel && !caregiverBlocked && (
          <CancellationDialog labels={t} title={person.name+' · '+t.party.cancelOne} busy={busy}
            dismiss={editor.back} confirm={()=>void run('cancel')}>
            <strong>{row.title} · {person.name}</strong>
            <p>{member.bookingState && t.party[member.bookingState]+' · '}{t.party.follow}</p>
            {isFirst && row.stayEnabled && !row.stayLocked && !stayStatus?.locked && <p>{t.stayImpact}</p>}
            {error && <p role="alert">{t.checkRecords}</p>}
          </CancellationDialog>
        )}
        {!hasPending && confirm==='reapply' && !needsCaregiver && (
          <div className="space-y-2">
            <button className={button} onClick={()=>void run('reapply')}>{person.name} · {t.party.reapply}</button>
            <button className={button+' ml-4'} onClick={editor.back}>{t.party.back}</button>
          </div>
        )}
      </div>
      {error && confirm!=='cancel' && (
        <p role="alert">
          {t.party.reconnect}{' '}
          <button className={button} onClick={refresh}>
            {t.retry}
          </button>
        </p>
      )}
      {delegated && member.stay && cutoff && <span>{stayClosed ? t.stayClosed : t.stayCutoff.replace('{time}', new Date(cutoff).toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}))}</span>}
    </fieldset>
    </CardEditing.Provider>
  );
}

function EmergencyEditor({person, expanded, eventId, entryId, auth, labels: t, refresh}:
  Pick<Props, 'entryId' | 'auth' | 'labels' | 'refresh'> & {
    person: Snapshot;
    expanded: boolean;
    eventId: string;
  }) {
  const saved = person.emergencyContact;
  const masked = saved && [
    (Array.from(saved.name).length > 1 ? Array.from(saved.name)[0] : '') + '＊＊',
    '••••' + (saved.phone.length > 6 ? saved.phone.slice(-4) : ''),
  ].join(' · ');
  const [draft, change] = useState<EmergencyContact>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const editor = useEditor(!!draft, busy, t.party.discard, () => {
    change(undefined);
    setFailed(false);
  });
  const contact = emergencyValue(draft);
  async function save() {
    if (!contact || pending.current || document.hidden) return;
    const controller = new AbortController();
    pending.current = controller;
    const {signal} = controller;
    setBusy(true);
    try {
      const result = await annualRequest({
        action: 'annual_emergency_update',
        eventId,
        entryId,
        subjectId: await self(auth, signal),
        participantId: person.subjectId,
        emergencyVersion: person.emergencyVersion,
        emergencyContact: contact,
      }, auth, signal) as {saved: boolean};
      if (!result.saved) throw Error();
      if (!signal.aborted) {
        change(undefined);
        refresh();
      }
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  if (!expanded && saved) return null;
  return (
    <div className="border-t border-line pt-2">
      <RegistrationField
        label={t.emergency.title}
        name={person.name}
        action={saved ? t.party.edit : t.party.fill}
        primary={!saved}
        expanded={!!draft}
        trigger={editor.trigger}
        disabled={busy}
        open={() => {
          if (editor.start() && !draft) change(saved ?? {name: '', phone: ''});
        }}
      >
        {masked ?? t.party.missingDocument}
      </RegistrationField>
      {draft && (
        <fieldset disabled={busy} onChangeCapture={editor.change} className="min-w-0 space-y-2">
          <EmergencyFields inline labels={t} value={draft} change={change} />
          <div className="flex flex-wrap gap-4">
            <button type="button" className={button} disabled={!contact || failed} onClick={save}>{t.emergency.save}</button>
            <button type="button" className={button} onClick={editor.back}>{t.party.back}</button>
          </div>
          {failed && <p role="alert">{t.party.reconnect} <button type="button" className={button} onClick={() => { change(undefined); setFailed(false); refresh(); }}>{t.retry}</button></p>}
        </fieldset>
      )}
    </div>
  );
}
