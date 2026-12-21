import {CancellationContext, resultMessage, unresolved} from './cancellation';
import {Button, Checkbox, Radio} from '@hallelujahhomechurch/ui';
import {useState, useEffect, useRef, useContext} from 'react';
import type {AnnualPeopleProps} from './AnnualPeople';
import {originalFields, basicChange, basicIssue} from './basicChange';
import {BasicDetails} from './BasicDetails';
import {ParticipantForm} from './ParticipantForm';
import {emergencyValue} from './EmergencyFields';
import {CancellationDialog, dangerButton} from './CancellationDialog';
import {savedType, guestLabel} from './GuestPolicy';
import {useEditor, EditScope} from './RegistrationField';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {complete, self, validId} from './annual';
import {StayFields, useStaySelection, sameStay, familyNotice} from './Stay';
import {annualRequest} from './annualTransport';
import {PassportFollowUp, type TicketSave, type Labels} from './PassportFields';
import {
  saveParticipant,
  currentFlight,
  officeBooking,
  flightOptions,
  options,
  type Flight,
  type Person,
  type Snapshot,
  type SaveSection,
  type Draft,
} from './participantChanges';
type PersonAction = 'cancel' | 'reapply';
function ticketLabel(member: Person, t: Labels) {
  const key = currentFlight(member);
  if (key) return t[key];
  // Older receipts can contain contact even though the client narrows choice for new submissions.
  const choice: string = member.choice;
  if (choice === 'contact') return t.legacyContact;
  if (member.ticketChange === 'independent') return t.party.noTicket;
  return t.independent;
}
const button =
  'min-h-11 text-left text-sm font-semibold text-primary underline underline-offset-4 disabled:opacity-50';
export function ParticipantCard({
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
  household = [],
  members,
  childNames,
  canCancelAll,
  reloadBasic,
  onTicket,
}: AnnualPeopleProps & {
  reloadBasic: (saved: boolean) => void;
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
  const [draft, setDraft] = useState<Draft>();
  const [scanBusy, setScanBusy] = useState(false);
  const ticketSave = useRef<TicketSave>(null);
  const [progress, setProgress] = useState<Partial<Record<SaveSection, boolean>>>({});
  const [submittedSections, setSubmittedSections] = useState<[SaveSection, string, boolean][]>([]);
  const [saveError, setSaveError] = useState('');
  const editing = !!draft;
  const [confirmation, setConfirm] = useState<{action: PersonAction; version: string}>();

  const {begin, checks} = useContext(CancellationContext);
  const check = checks.get(entryId);
  const outcome = check?.entryId === entryId && check.subjectId === subjectId ? check : undefined;
  const cancelLabel = 'directCancellation' in member && member.directCancellation === true && !stayStatus?.locked
    ? t.party.cancelOne : t.requestOne;
  const original = currentFlight(member);
  const requested = options.find((key) => flightOptions[key] === member.pendingFlightOptionId);
  const solo =
    !delegated && members.length === 1 && !('splitAuthority' in row && row.splitAuthority === true);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function run(action: 'save' | 'contact' | PersonAction) {
    if (pending.current || document.hidden) return;
    const finish = action === 'cancel' ? begin({eventId, entryId, subjectId}) : undefined;
    if (action === 'cancel' && !finish) return;
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setError(false);
    let succeeded = false;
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
        const person = {action, subjectId, revision};
        await api.person(
          {eventId, entryId, person: {...person, ...(agentVersion ? {agentVersion} : {})}},
          signal,
        );
      }
      succeeded = true;
      if (!signal.aborted && !finish) refresh();
    } catch {
      if (!signal.aborted && !finish) setError(true);
    } finally {
      finish?.();
      pending.current = null;
      if (!signal.aborted) {
        setBusy(false);
        if (succeeded || action === 'cancel') {
          setConfirm(undefined);
          setDraft(undefined);
        }
      }
    }
  }
  const active = state === 'active';
  const caregiver = members.find((p) => p.position === 1);
  const needsCaregiver =
    (person.kind === 'child' || member.requiresCare) &&
    (caregiver ? caregiver.state !== 'active' : row.receipt?.state === 'canceled');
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
  const heldRoom = !!stayStatus?.pending || members.some(m => m.pendingStay);
  const canCancel = active && confirmed && !heldRoom;
  const version = JSON.stringify([revision, agentVersion, state, confirmed, heldRoom, caregiverBlocked, cancelLabel, person.name]);
  const confirm = confirmation?.version === version ? confirmation.action : undefined;
  const familyLocked = member.familyLocked === true;
  const cutoff = stayDeadlineOf(stayStatus) ?? stayDeadlineOf(member) ?? stayDeadlineOf(row);
  const stayClosed = useStayDeadline(cutoff);
  const canEditStay =
    !stayClosed &&
    active && confirmed && !hasPending &&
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
    (!delegated ||
      person.kind === 'elder' ||
      (person.kind === 'eventGuest' && member.requiresCare === false)) &&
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
  const passportSection = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLDivElement>(null);
  const [expanded, expand] = useState(!delegated && (person.kind === 'self' || members.length === 1));
  const sharedAllowed = !!(
    isFirst &&
    !delegated &&
    active &&
    row.stayEnabled &&
    member.stay &&
    stayStatus &&
    !stayStatus.locked &&
    !stayStatus.pending &&
    !stayStatus.familyLocked &&
    !row.stayLocked &&
    !stayClosed &&
    !hasPending &&
    !familyLocked &&
    member.ticketChange !== 'pending' &&
    household.every((p) => p.name) &&
    !('splitAuthority' in row && row.splitAuthority)
  );
  const personalAllowed = canEditStay && !solo;
  const shared = draft?.touchedStay ? draft.shared : sharedAllowed && (!personalAllowed || !!draft?.shared);
  const {stay, changeStay, needsSelection, familyUI, reset} = useStaySelection(
    api,
    eventId,
    editing && shared && sharedAllowed,
    household,
    resume,
    stayStatus,
  );
  const canFirst =
    validId(revision) && !heldRoom && row.phase === 'open' && (active || state === 'append_pending');
  const canFlight =
    validId(revision) &&
    canCancel &&
    member.canChangeFlight &&
    member.ticketChange !== 'pending';
  const canContact = active && person.canEditEmergency;
  const showPassport =
    active &&
    officeBooking(member) &&
    member.ticketChange !== 'pending' &&
    (delegated ||
      (row.ticketFollowUp && person.kind === 'self') ||
      row.dependentTicketSubjects?.includes(subjectId));
  const basicClosed = useStayDeadline(person.basicUntil);
  const canBasic = active && !delegated && !!person.basic && validId(person.basicVersion) && !basicClosed;
  const basicSection = useRef<HTMLDivElement>(null);
  const canEdit =
    canBasic || canContact || canFlight || canFirst || personalAllowed || sharedAllowed || showPassport;
  const profile = draft?.basic ?? originalFields(person);
  const target = draft?.target ?? original;
  const flightChanged = !!target && target !== original;
  const firstChanged = editing && draft.firstTime !== member.firstTime;
  const correction = draft?.basic && basicChange(draft.source, draft.basic, draft.needs);
  const basicChanged = !!correction;
  const contactChanged =
    editing &&
    (draft.contact?.name !== draft.source.emergencyContact?.name ||
      draft.contact?.phone !== draft.source.emergencyContact?.phone);
  const ticketChanged = !!(draft?.ticket.passport || draft?.ticket.useSaved || draft?.ticket.confirmed);
  const room = shared ? stay : draft?.room;
  const stayChanged = !!(
    draft?.touchedStay &&
    room &&
    (shared ? !sameStay(room, stayStatus) : room.choice !== member.stay?.choice || room.code !== undefined)
  );
  const dirty =
    firstChanged || flightChanged || basicChanged || contactChanged || ticketChanged || stayChanged;
  const stale =
    editing &&
    (draft.revision !== revision ||
      draft.source.basicVersion !== person.basicVersion ||
      draft.source.emergencyVersion !== person.emergencyVersion ||
      draft.source.identityLocked !== person.identityLocked ||
      draft.source.canEditEmergency !== person.canEditEmergency ||
      (stayChanged &&
        ((shared && draft.roomVersion !== stayStatus?.revision) ||
          !(shared ? sharedAllowed : personalAllowed))) ||
      (basicChanged && !canBasic) ||
      (firstChanged && !canFirst) ||
      (flightChanged && !canFlight));
  const conflictingRequests = flightChanged && stayChanged && !!member.bookingState;
  const invalid =
    stale ||
    !dirty ||
    scanBusy ||
    saveError === t.partialSave ||
    (ticketChanged &&
      (!showPassport || flightChanged || (!!draft?.ticket.passport && !complete(draft.ticket.passport)))) ||
    (flightChanged && target === 'assisted' && (member.canDelegateFlight === false || !draft?.delegate)) ||
    (stayChanged &&
      (conflictingRequests ||
        (shared && (needsSelection || familyUI.locked)) ||
        (room?.choice === 'friends' && (!shared || room.code !== undefined) && !room.checked)));
  function close() {
    setConfirm(undefined);
    setDraft(undefined);
    setSaveError('');
    reset();
  }
  const editor = useEditor(
    !!confirm || editing,
    busy || scanBusy,
    t.party.discard,
    () => {
      close();
      if (saveError === t.partialSave || stale) {
        reloadBasic(false);
        refresh();
      }
    },
    dirty,
  );
  const scope = useContext(EditScope);
  function start(action: PersonAction) {
    if (editor.start() && confirm !== action) setConfirm({action, version});
  }
  function open(section?: 'passport' | 'emergency' | 'basic') {
    if (editing || !canEdit || !editor.start()) return;
    expand(true);
    if (section)
      requestAnimationFrame(() => {
        if (section === 'basic') {
          const area = basicSection.current;
          area?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus({preventScroll:true});
          area?.scrollIntoView?.({block: 'start'});
          return;
        }
        const node =
          section === 'passport'
            ? passportSection.current
            : editButton.current?.closest('fieldset')?.querySelector<HTMLElement>('[data-emergency]');
        node?.scrollIntoView?.({block: 'start'});
      });
    reset();
    setSaveError('');
    setDraft({
      source: person,
      revision,
      basic: originalFields(person),
      needs: person.basic?.needs ?? person.needs ?? '',
      contact: person.emergencyContact,
      firstTime: member.firstTime,
      target: original,
      delegate: false,
      ticket: {},
      roomVersion: stayStatus?.revision,
      shared: sharedAllowed && !personalAllowed,
      touchedStay: false,
    });
  }
  function patch(value: Partial<Draft>) {
    if (saveError === t.partialSave || busy) return;
    setSaveError('');
    setDraft((current) => current && {...current, ...value});
  }
  async function save() {
    if (!draft || invalid || pending.current || document.hidden) return;
    if (correction && draft.basic) {
      const issue = basicIssue(correction, t);
      if (issue) {
        setSaveError(issue + ' · ' + t.invalidBasic);
        const section = basicSection.current;
        const input = section?.querySelector<HTMLInputElement>('input[aria-invalid=true]:not(:disabled)');
        input?.focus();
        (input ?? section)?.scrollIntoView?.({block: 'center'});
        return;
      }
    }
    const contact = emergencyValue(draft.contact, draft.source.emergencyContact?.phone);
    if (contactChanged && !contact) {
      const section = editButton.current?.closest('fieldset')?.querySelector<HTMLElement>('[data-emergency]');
      const input = section?.querySelector<HTMLInputElement>('input[aria-invalid=true]') ??
        Array.from(section?.querySelectorAll<HTMLInputElement>('input') ?? []).find((field) => !field.value.trim());
      input?.focus();
      (input ?? section)?.scrollIntoView?.({block: 'center'});
      setSaveError(t.emergency.hint);
      return;
    }
    const ticket = ticketChanged ? ticketSave.current : undefined;
    if (ticketChanged && !ticket?.ready) {
      setSaveError(ticket?.focusConfirmation?.() ? t.confirmPassportHint : t.party.reconnect);
      return;
    }
    setSubmittedSections(changedSections.filter(([, , changed]) => changed));
    setProgress({});
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setSaveError('');

    try {
      const result = await saveParticipant({
        report: (section, saved) => {
          if (!signal.aborted) setProgress((last) => ({...last, [section]: saved}));
        },
        member,
        draft,
        api,
        auth,
        eventId,
        entryId,
        delegated,
        signal,
        basicChanged,
        contact: contactChanged ? contact : undefined,
        ticket: ticket ?? undefined,
        firstChanged,
        flightChanged,
        room: stayChanged ? room : undefined,
        shared,
        stayStatus,
      });
      if (result === 'invalidBasic') {
        if (!signal.aborted) setSaveError(t.invalidBasic);
        return;
      }
      if (!signal.aborted) {
        close();
        reloadBasic(true);
        if (firstChanged || flightChanged || stayChanged || ticketChanged) refresh();
      }
    } catch {
      if (!signal.aborted) setSaveError(t.partialSave);
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  const changedSections: [SaveSection, string, boolean][] = [
    ['basic', basicChanged && draft?.needs !== draft?.source.basic?.needs ? t.basicTitle + ' / ' + t.party.needs : t.basicTitle, basicChanged],
    ['emergency', t.emergency.title, contactChanged],
    ['ticket', t.passportTitle, ticketChanged],
    ['first', t.party.first, firstChanged],
    ['flight', t.party.flight, flightChanged],
    ['stay', t.party.stay, stayChanged],
  ];
  const snapshot = savedType(member);
  const identity = delegated
    ? undefined
    : person.kind === 'self'
      ? t.party.applicant
      : snapshot
        ? guestLabel(snapshot, locale, t.party.familyMember)
        : person.kind === 'child' || person.kind === 'elder'
          ? t.party[person.kind]
          : t.party.familyMember;
  return (
    <fieldset
      id={'person-' + entryId + '-' + subjectId}
      tabIndex={-1}
      disabled={busy}
      className="scroll-mt-24 min-w-0 space-y-4 rounded-2xl border border-line bg-paper p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {delegated || members.length > 1 ? (
          <button
            type="button"
            className="min-h-11 flex items-center gap-2 text-left text-primary"
            data-person-toggle
            aria-expanded={expanded}
            onClick={() => {
              if (scope?.release() !== false) expand(!expanded);
            }}
          >
            <span aria-hidden>{expanded ? '⌃' : '⌄'}</span>
            <span className="font-bold text-lg">{person.name}</span>
          </button>
        ) : (
          <h3 className="text-lg font-bold">{person.name}</h3>
        )}
        <span className="font-semibold">{identity}</span>
        {outcome && outcome.phase !== 'unknown' && <p role="status" data-sentry-mask>{person.name} · {resultMessage(outcome, t)}</p>}
        {status && <span className="rounded-full bg-primary-soft px-2 py-1 text-sm">{status}</span>}
        {canEdit && (
          <div ref={editButton} className="ms-auto">
            {editing ? (
              <strong className="text-primary">{t.editingCard}</strong>
            ) : (
              <Button
                variant="outline"
                aria-label={t.editPerson + ' · ' + person.name}
                onPress={() => open()}
              >
                {t.editPerson}
              </Button>
            )}
          </div>
        )}
      </div>
      {!editing && canContact && !person.emergencyContact && (
        <Button
          variant="soft"
          data-task-emergency=""
          aria-label={[t.party.fill, person.name, t.emergency.title].join(' · ')}
          onPress={() => open('emergency')}
        >
          {t.party.fill} · {t.emergency.title}
        </Button>
      )}
      <fieldset disabled={saveError === t.partialSave} className={expanded ? 'border-t border-line pt-4' : ''}>
        <ParticipantForm
          collapsed={!expanded}
          passportFirst={!delegated && person.kind === 'self'}
          labels={t}
          identity={
            profile ? (
              <div className="scroll-mt-24" ref={basicSection}>
                <BasicDetails
                  labels={t} person={person} editing={editing} disabled={busy}
                  allowed={canBasic} closed={basicClosed} delegated={delegated}
                  onEdit={() => open('basic')}
                  basic={profile} needs={draft?.needs ?? person.basic?.needs ?? person.needs ?? ''}
                  change={patch}
                />
                {!editing && active && !delegated && !canBasic && !basicClosed && (
                  <Button variant="outline" isDisabled={busy} onPress={() => reloadBasic(false)}>{t.retry}</Button>
                )}
              </div>
            ) : delegated && active ? <p className="text-sm text-muted">{t.basicRestricted}</p> : null
          }
          emergency={
            canContact || person.emergencyContact
              ? {
                  disabled: !editing || !canContact || busy,
                  value: draft?.contact ?? person.emergencyContact,
                  change: (contact) => patch({contact}),
                }
              : undefined
          }
          first={{
            title: t.party.first,
            items: [
              {id: 'yes', label: t.party.yes},
              {id: 'no', label: t.party.no},
            ],
            value: (draft?.firstTime ?? member.firstTime) ? 'yes' : 'no',
            disabled: !editing || !canFirst,
            change: (v) => patch({firstTime: v === 'yes'}),
          }}
          flight={{
            title: t.party.flight,
            disabled: !editing || !canFlight,
            value: target ?? 'legacy',
            items: [
              ...(!original ? [{id: 'legacy', label: ticketLabel(member, t)}] : []),
              ...(editing && canFlight ? options : original ? ([original] as Flight[]) : []).map((id) => ({
                id,
                label: t[id],
                disabled: id === 'assisted' && original !== id && member.canDelegateFlight === false,
              })),
            ],
            change: (id) => patch({target: id === 'legacy' ? undefined : (id as Flight), delegate: false}),
          }}
          travel={
            <>
              {active && !flightChanged && member.ticketChange !== 'pending' &&
                (original === 'overseas' || original === 'specialCircumstances' || String(member.choice) === 'contact') &&
                <p className="text-sm text-muted">{t.checkWithOffice}</p>}
              {heldRoom && active && <p className="text-sm text-muted">{t.stayReviewHold}</p>}
              {member.bookingState && <p>{t.party[member.bookingState]}</p>}
              {member.ticketChange === 'pending' && (
                <p role="status">
                  {t.party.changePending}
                  {requested && ' → ' + t[requested]}
                </p>
              )}
              {flightChanged && target === 'assisted' && (
                <label className="flex min-h-11 items-center gap-2">
                  <Checkbox checked={draft?.delegate} onChange={(e) => patch({delegate: e.target.checked})} />
                  {t.party.delegatedFlight}
                </label>
              )}
              {flightChanged && <p className="text-sm text-muted">{t.party.follow}</p>}
            </>
          }
          stay={
            member.stay && (
              <section className="space-y-2">
                {editing && sharedAllowed && personalAllowed && (
                  <div className="flex flex-wrap gap-4">
                    {[false, true].map((all) => (
                      <label key={String(all)} className="flex min-h-11 items-center gap-2">
                        <Radio
                          name={'scope-' + subjectId}
                          checked={shared === all}
                          onChange={() => {
                            reset();
                            patch({shared: all, room: undefined, touchedStay: false});
                          }}
                        />
                        {all ? t.party.sharedStay : t.party.individualStay}
                      </label>
                    ))}
                  </div>
                )}
                {editing && (shared ? sharedAllowed : personalAllowed) ? (
                  <>
                    <StayFields
                      eventId={eventId}
                      api={api}
                      labels={t}
                      names={[]}
                      personal={!shared}
                      confirmed={confirmed}
                      currentGroup={shared ? stayStatus?.groupId : member.stay.groupId}
                      value={room ?? {choice: member.stay.choice, keepGroup: member.stay.choice === 'friends' && !!member.stay.groupId}}
                      change={(next) => {
                        if (shared) changeStay(next);
                        patch({room: next, touchedStay: true, shared});
                      }}
                      familyUI={
                        shared
                          ? {
                              ...familyUI,
                              toggle: (id, v) => {
                                familyUI.toggle(id, v);
                                patch({touchedStay: true, shared: true});
                              },
                            }
                          : undefined
                      }
                    />
                    {shared && household.length > 0 && stay.choice !== 'family' && (
                      <p>
                        {t.party.sharedChange} {household.map((p) => p.name).join('、')}
                      </p>
                    )}
                    {!shared && isFirst && childNames.length > 0 && (
                      <p>
                        {t.party.childStay} {childNames.join('、')}
                      </p>
                    )}
                    {stayChanged && stayStatus?.groupId && <p>{t.party.moveWarning}</p>}
                  </>
                ) : (
                  <div>
                    <strong>{t.party.stay}</strong>
                    <label className="mt-2 flex min-h-11 items-center gap-2 rounded-xl border border-primary bg-primary-soft px-3">
                      <Radio checked disabled readOnly />
                      {t.party[member.stay.choice]}
                      {member.stay.groupId && ' · ' + member.stay.groupId.slice(0, 8)}
                    </label>
                  </div>
                )}
                {pendingStay && (
                  <p role="status">
                    {t.party.stayPending} · {t.party[pendingStay.choice]}{pendingStay.groupId && ' · ' + pendingStay.groupId.slice(0, 8)}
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
              </section>
            )
          }
          needs={
            !profile && person.needs
              ? {
                  name: person.name,
                  disabled: true,
                  value: draft?.needs ?? person.basic?.needs ?? person.needs ?? '',
                  change: (needs) => patch({needs}),
                }
              : undefined
          }
          passport={
            showPassport && (
              <div data-task-ticket="" ref={passportSection} hidden={flightChanged} className="scroll-mt-24">
                <PassportFollowUp
                  card={{
                    editing: editing && !flightChanged,
                    open: () => open('passport'),
                    draft: draft?.ticket ?? {},
                    change: (ticket) => patch({ticket}),
                    saveRef: ticketSave,
                    busy,
                    onBusy: setScanBusy,
                  }}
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
            )
          }
        />
      </fieldset>
      {!expanded && pendingStay && (
        <p role="status">
          {t.party.stayPending} · {t.party[pendingStay.choice]}{pendingStay.groupId && ' · ' + pendingStay.groupId.slice(0, 8)}
        </p>
      )}
      <div hidden={!expanded} className="space-y-2">
        {member.contactPending && validId(agentVersion) && (
          <p>
            {t.party.pendingContact}{' '}
            {!editing && (
              <button type="button" data-task-contact="" className={button} onClick={() => void run('contact')}>
                {t.party.confirmContact}
              </button>
            )}
          </p>
        )}
        {!editing &&
          (person.kind === 'child' || person.kind === 'elder') &&
          person.canSave &&
          !delegated &&
          (saved ? (
            <p>{t.party.saved}</p>
          ) : (
            <>
              <label className="flex min-h-11 items-center gap-2">
                <Checkbox checked={selected} onChange={(e) => setSelected(e.target.checked)} />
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
      {expanded && person.basicUpdated && (
        <p className="text-sm text-muted">
          {t.updatedAt} ·{' '}
          {new Date(person.basicUpdated).toLocaleString(locale, {timeZone: 'Asia/Taipei', hour12: false})}
        </p>
      )}
      {expanded && canBasic && person.basicUntil && (
        <p className="text-sm text-muted">
          {t.basicTitle} · {t.party.editUntil} ·{' '}
          {new Date(person.basicUntil).toLocaleString(locale, {timeZone: 'Asia/Taipei', hour12: false})}{' '}
          (UTC+8)
        </p>
      )}
      {editing && (
        <div className="sticky bottom-[var(--site-bottom-inset,0px)] z-10 space-y-2 border-t border-line bg-paper py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {conflictingRequests && <p role="alert">{t.separateRequests}</p>}
          {flightChanged && ticketChanged && (
            <div role="alert">
              <p>{t.flightPassportConflict}</p>
              <Button
                variant="ghost"
                isDisabled={scanBusy || busy}
                onPress={() => {
                  if (window.confirm(t.party.discard)) patch({ticket: {}});
                }}
              >
                {t.cancelEdit} · {t.passportTitle}
              </Button>
            </div>
          )}
          {(stale || saveError) && (
            <div role="alert">
              <span>{stale ? t.party.reconnect : saveError}</span>
              {saveError === t.partialSave && (
                <ul className="max-h-[22dvh] overflow-auto py-1 text-sm">
                  {submittedSections.map(([key, label]) => (
                    <li className="flex flex-wrap justify-between gap-x-2" key={key}>
                      {label}
                      <strong>
                        {progress[key] === true ? t.savedSections :
                          progress[key] === false ? t.unknownSections : t.unsentSections}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
              {(stale || saveError === t.partialSave || saveError === t.party.reconnect) && (
              <button
                type="button"
                className={button}
                onClick={() => {
                  if (editor.back() && !stale && saveError !== t.partialSave) {
                    reloadBasic(false);
                    refresh();
                  }
                }}
              >
                {t.retry}
              </button>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              isDisabled={busy || scanBusy}
              onPress={() => {
                if (editor.back())
                  requestAnimationFrame(() => editButton.current?.querySelector('button')?.focus());
              }}
            >
              {t.cancelEdit}
            </Button>
            <Button isDisabled={busy || invalid} onPress={() => void save()}>
              {busy ? t.loading : t.saveChanges}
            </Button>
          </div>
        </div>
      )}
      <div hidden={!expanded || editing}>
        {active && confirmed && heldRoom && <p>{t.cancelStayBlocked}</p>}
        {revision && !hasPending && (
          <div className="flex flex-wrap gap-x-4">
            {canCancel && caregiverBlocked && (
              <p className="text-sm text-muted">
                {t.party.caregiverCancel} {canCancelAll && t.party.wholeOption}
              </p>
            )}
            {canCancel && !caregiverBlocked && (!solo || !row.receipt?.entryVersion) && (
              <Button
                variant="outline"
                className={dangerButton + ' ml-auto w-full sm:w-auto'}
                aria-haspopup="dialog"
                isDisabled={unresolved(check)}
                aria-label={cancelLabel + ' · ' + person.name}
                onPress={() => start('cancel')}
              >
                {cancelLabel}
              </Button>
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
        {confirm === 'cancel' && canCancel && !caregiverBlocked && (
          <CancellationDialog
            labels={t}
            heading={cancelLabel}
            title={person.name + ' · ' + cancelLabel}
            busy={busy}
            dismiss={editor.back}
            confirm={() => void run('cancel')}
          >
            <strong>
              {row.title} · {person.name}
            </strong>
            <p>
              {member.bookingState && t.party[member.bookingState] + ' · '}
              {t.party.follow}
            </p>
            {isFirst && row.stayEnabled && !row.stayLocked && !stayStatus?.locked && <p>{t.stayImpact}</p>}
            {error && <p role="alert">{t.checkRecords}</p>}
          </CancellationDialog>
        )}
        {!hasPending && confirm === 'reapply' && !needsCaregiver && (
          <div className="space-y-2">
            <button className={button} onClick={() => void run('reapply')}>
              {person.name} · {t.party.reapply}
            </button>
            <button className={button + ' ml-4'} onClick={editor.back}>
              {t.party.back}
            </button>
          </div>
        )}
      </div>
      {error && confirm !== 'cancel' && (
        <p role="alert">
          {t.party.reconnect}{' '}
          <button className={button} onClick={refresh}>
            {t.retry}
          </button>
        </p>
      )}
      {delegated && member.stay && cutoff && (
        <span>
          {stayClosed
            ? t.stayClosed
            : t.stayCutoff.replace(
                '{time}',
                new Date(cutoff).toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}),
              )}
        </span>
      )}
    </fieldset>
  );
}
