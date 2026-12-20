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
type Snapshot = {
  subjectId: string;
  name: string;
  kind: 'self' | 'elder' | 'child';
  needs?: string;
  canSave?: boolean;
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
  const passportSections = useRef(new Map<string, HTMLDivElement>());
  const tasks = members.filter(
    (p) =>
      p.state === 'active' &&
      officeBooking(p) &&
      p.ticketChange !== 'pending' &&
      ['missing', 'returned', 'closed', 'failed'].includes(ticketStates[p.subjectId]),
  );
  const waiting = tasks.filter((p) => ['missing', 'returned'].includes(ticketStates[p.subjectId])).length;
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
        <h2 className="font-bold text-lg">
          {t.party.members} · {members.filter((p) => p.state !== 'canceled' && p.state !== 'rejected').length}{' '}
          {t.party.count}
          {waiting > 0 && (
            <span className="ml-2 text-sm font-normal text-muted">
              {waiting} {t.party.count}
              {t.party.wait}
            </span>
          )}
        </h2>
        {props.onAppend && (
          <button
            type="button"
            className="min-h-11 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-primary"
            onClick={props.onAppend}
          >
            ＋ {t.party.append}
          </button>
        )}
      </div>
      {members.length > 1 && tasks.length > 0 && (
        <nav aria-label={t.passportTitle} className="flex flex-wrap gap-x-5">
          {tasks.map(({subjectId}) => {
            const state = ticketStates[subjectId];
            const name = people.find((p) => p.subjectId === subjectId)?.name;
            return (
              name && (
                <button
                  type="button"
                  key={subjectId}
                  className={button + ' text-sm'}
                  onClick={() => {
                    const section = passportSections.current.get(subjectId);
                    section?.focus({preventScroll: true});
                    section?.scrollIntoView?.({block: 'start'});
                  }}
                >
                  {name} ·{' '}
                  {state === 'closed'
                    ? t.closed
                    : state === 'failed'
                      ? t.party.passportError
                      : t.updatePassport}
                </button>
              )
            );
          })}
        </nav>
      )}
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
            sectionRef={(node) => {
              if (node) passportSections.current.set(member.subjectId, node);
              else passportSections.current.delete(member.subjectId);
            }}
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
  sectionRef,
  onTicket,
}: Props & {
  sectionRef: (node: HTMLDivElement | null) => void;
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
      <h3 className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3 text-lg font-bold">
        {person.name}
        {status && (!solo || state !== 'active') && (
          <span className="text-sm font-normal text-muted">{status}</span>
        )}
      </h3>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <div>
          <p className="text-sm text-muted">{t.party.first}</p>
          <p>{member.firstTime ? t.party.yes : t.party.no}</p>
        </div>
        {revision && !hasPending && row.phase === 'open' && (active || state === 'append_pending') && (
          <button
            type="button"
            className={button}
            aria-label={t.party.correct + ' · ' + person.name}
            aria-expanded={confirm === 'correct'}
            onClick={() => setConfirm(confirm === 'correct' ? undefined : 'correct')}
          >
            {t.party.correct}
          </button>
        )}
      </div>
      {confirm === 'correct' && !hasPending && (
        <div className="flex flex-wrap gap-x-4">
          <button className={button} onClick={() => void run('correct')}>
            {person.name} · {t.party.correct} → {member.firstTime ? t.party.no : t.party.yes}
          </button>
          <button className={button} onClick={() => setConfirm(undefined)}>
            {t.party.back}
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-line pt-2">
        <div>
          <p className="text-sm text-muted">{t.party.flight}</p>
          <p>{ticketLabel(member, t)}</p>
          {member.bookingState && <p className="text-sm font-semibold">{t.party[member.bookingState]}</p>}
        </div>
        {revision && canCancel && member.canChangeFlight && member.ticketChange !== 'pending' && (
          <button
            className={button}
            type="button"
            aria-label={t.party.editFlight + ' · ' + person.name}
            aria-expanded={confirm === 'flight'}
            onClick={() => {
              choose(original);
              consent(false);
              setConfirm(confirm === 'flight' ? undefined : 'flight');
            }}
          >
            {t.party.editFlight}
          </button>
        )}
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
            <button type="button" className={button} onClick={() => setConfirm(undefined)}>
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
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <div>
              <p className="text-sm text-muted">{t.party.stay}</p>
              <p>
                {t.party[member.stay.choice]}
                {member.stay.groupId && ' · ' + member.stay.groupId.slice(0, 8)}
              </p>
            </div>
            {canEditStay && !stayEdit && !solo && (
              <button
                className={button}
                aria-label={t.party.personStay + ' · ' + person.name}
                type="button"
                onClick={() =>
                  setStayEdit({choice: member.stay?.choice === 'friends' ? 'friends' : 'office'})
                }
              >
                {t.party.personStay}
              </button>
            )}
          </div>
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
                close={() => setStayEdit(undefined)}
                name={person.name}
              />
            </>
          )}
        </div>
      )}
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
          <div ref={sectionRef} tabIndex={-1} className="scroll-mt-24">
            <PassportFollowUp
              personId={subjectId}
              name={members.length > 1 ? person.name : undefined}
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
      {revision && !hasPending && (
        <div className="flex flex-wrap gap-x-4">
          {canCancel && (!solo || !row.receipt?.entryVersion) && (
            <button
              className="min-h-11 border-t border-line w-full text-left text-sm text-muted underline underline-offset-4"
              aria-label={t.party.cancelOne + ' · ' + person.name}
              onClick={() => setConfirm('cancel')}
            >
              {t.party.cancelOne}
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
      {!hasPending && (confirm === 'cancel' || (confirm === 'reapply' && !needsCaregiver)) && (
        <div className="space-y-2">
          {confirm === 'cancel' && (
            <p>
              {member.bookingState && t.party[member.bookingState] + ' · '}
              {t.party.follow}
            </p>
          )}
          <button className={button} onClick={() => void run(confirm)}>
            {person.name} · {confirm === 'cancel' ? t.party.cancelOne : t.party.reapply}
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
      {delegated && member.stay && cutoff && <span>{stayClosed ? t.stayClosed : t.stayCutoff.replace('{time}', new Date(cutoff).toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}))}</span>}
    </fieldset>
  );
}
