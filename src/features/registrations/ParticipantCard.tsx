import {PassportValidation, useCheckField} from './RegistrationFeedback';
import {FirstPassportPhoto, stageFirstPhoto, useFirstPhoto} from './FirstPassportPhoto';
import {minimumPassportExpiry} from './deadlineDate';
import {BedDouble, CalendarDays, Check, ChevronDown, Loader2, Phone, Plane, UserRound} from 'lucide-react';
import {MemberMark} from './AnnualVisuals';
import {onlyPassportPhotoMissing, needsPassportRenewal, passportReasons, photoSupplementReason} from './passportIssues';
import {createPortal} from 'react-dom';
import {RoomCode,RoomNavigation,roomSectionId} from './PersonalRoom';
import {SectionDeadline} from './SectionDeadline';
import {familyIssue} from './household';
import {useProtectedDraft} from './ProtectedDraft';
import {CancellationContext, resultMessage, unresolved} from './cancellation';
import {Button, Checkbox} from '@hallelujahhomechurch/ui';
import {useState, useEffect, useEffectEvent, useRef, useContext, useLayoutEffect, type ReactNode} from 'react';
import type {AnnualPeopleProps} from './AnnualPeople';
import {originalFields, basicChange, basicIssue} from './basicChange';
import {asInput} from './ApplicantFields';
import {restoredName} from './registrationName';
import {ReceiptBasic, Value} from './ReceiptFields';
import {NeedsField, participantCardClass, ParticipantSections} from './ParticipantForm';
import {Choices, ChoiceTiles} from './RegistrationControls';
import {EmergencyFields, emergencyValue} from './EmergencyFields';
import {CancellationDialog, dangerButton} from './CancellationDialog';
import {savedType, guestLabel} from './GuestPolicy';
import {useEditor, EditScope} from './RegistrationField';
import {deadlinePassed, stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {receiptLabel, self, validId} from './annual';
import {completePassportInput, passportWire, isPassportDraft, samePassport} from './passport';
import {StayFields, useStaySelection, sameStay, familyNotice, mayLeaveFamily, waitLabel} from './Stay';
import {annualRequest} from './annualTransport';
import {PhotoPreview, SupplementPhoto} from './AnnualPhotoControls';
import {PassportFields, type Labels} from './PassportFields';
import {PassportFollowUp, PassportHeading, type TicketSave, type TicketViewSnapshot} from './PassportFollowUp';
import {
  saveParticipant,
  currentFlight,
  officeBooking,
  ticketProgress,
  ticketProgressLabel,
  flightOptions,
  options,
  type Flight,
  type Person,
  type Snapshot,
  type SaveSection,
  type Draft,
} from './participantChanges';
export type ReceiptSection = 'basic' | 'emergency' | 'passport' | 'activity' | 'flight' | 'stay';
export type Task = 'activity' | 'ticket' | 'emergency' | 'contact';
type PersonAction = 'cancel' | 'reapply';
function ticketLabel(member: Person, t: Labels) {
  const key = currentFlight(member);
  if (key) return t[key];
  // Older receipts can contain contact even though the client narrows choice for new submissions.
  const choice: string = member.choice;
  if (choice === 'contact') return t.legacyContact;
  if (member.ticketChange === 'independent') return t.party.noTicket;
  return t.flightUnknown;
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
  peer,peerOrder,reportCancel,compactFamily,originalApplicant,
  delegated,
  stayStatus,
  stayReceipt,
  household = [],
  members,
  childNames,
  canCancelAll,
  reloadBasic,
  masked,
  registerTask,
  nextTask,
  restore,
  savedFeedback,
  reloadCount = 0,
  reloading = false,
  markSaved,
  onEdit,
  onTicket,
  onActivity,
}: AnnualPeopleProps & {
  reloadBasic: (saved: boolean, section?: ReceiptSection) => void;
  registerTask: (open: (task: Task) => void) => () => void;
  nextTask?: string;
  restore?: ReceiptSection;
  savedFeedback?: {section?: ReceiptSection; reloading: boolean; request: boolean};
  reloadCount?: number;
  reloading?: boolean;
  markSaved?: (section?: ReceiptSection) => void;
  onEdit: () => void;
  childNames: string[];
  person: Snapshot;
  member: Person;
  onTicket: (id: string, state: string, until?: string) => void;
  onActivity: (id: string, until: string) => () => void;
}) {
  const {eventId} = row;
  const {subjectId, state, revision, agentVersion} = member;
  const [saved, setSaved] = useState(false);
  const [checkFamily, setCheckFamily] = useState(false);
  const [error, setError] = useState(false);
  const [unclearOrder,unclear]=useState<typeof peerOrder>();
  if(error&&peerOrder&&unclearOrder!==peerOrder)setError(false);
  const [busy, setBusy] = useState(false);
  const [runningAction, setRunningAction] = useState<'save' | 'contact' | PersonAction>();
  const [draft, setDraft] = useState<Draft & {section: ReceiptSection}>();
  const firstPhoto = useFirstPhoto();
  const [photoPicking,setPhotoPicking] = useState(false);
  const [scanning, setScanBusy] = useState(false);
  const scanBusy = scanning || photoPicking;
  const ticketSave = useRef<TicketSave>(null);
  const [passportVersion, setPassportVersion] = useState<string>();
  const [ticketRecheck, setTicketRecheck] = useState(0);
  const [ticketView, setTicketView] = useState<TicketViewSnapshot>();
  const [reconciling, setReconciling] = useState<{
    reloadGen: number;
    ticketGen: number;
    passportVersion?: string;
    order?: typeof peerOrder;
    previousMember?: Person;
    sharedStay: boolean;
    person: Snapshot;
  }>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [committedReconcile, setCommittedReconcile] = useState<{section: ReceiptSection; discard: boolean}>();
  const announcedReconcile = useRef<object | undefined>(undefined);
  const [editorTouched, setEditorTouched] = useState(false);
  const touched = useRef(false);
  function touchEditor() {
    touched.current = true;
    setEditorTouched(true);
  }
  const [progress, setProgress] = useState<Partial<Record<SaveSection, boolean>>>({});
  const [submittedSections, setSubmittedSections] = useState<[SaveSection, string, boolean][]>([]);
  const [saveIssue,setSaveIssue]=useState<ReturnType<typeof familyIssue>>();
  const [saveError, setSaveError] = useState('');
  const [slowSave, setSlowSave] = useState(false);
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
    !peer && !delegated && members.length === 1 && !('splitAuthority' in row && row.splitAuthority === true);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function run(action: 'save' | 'contact' | PersonAction) {
    if (pending.current || document.hidden) return;
    if(peer&&(!member.joint||action==='save'||action==='contact'||error))return;
    const finish = !peer && action === 'cancel' ? begin({eventId, entryId, subjectId}) : undefined;
    if (!peer && action === 'cancel' && !finish) return;
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setRunningAction(action);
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
        )) as {saved: boolean; checkGuests?: boolean};
        if (!signal.aborted && !result.saved && result.checkGuests === true) {
          setCheckFamily(true);
          return;
        }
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
        if(peer){
          const {participantState}=await peer.change({eventId,entryId,person},signal);
          if(action==='cancel'&&!signal.aborted){
            if(participantState!=='canceled'&&participantState!=='cancel_pending')throw Error();
            reportCancel?.({entryId,position:member.position??members.indexOf(member)+1,state:participantState});
          }
        }else await api.person({eventId,entryId,person:{...person,...(agentVersion?{agentVersion}:{})}},signal);
      }
      succeeded = true;
      if (!signal.aborted && !finish) refresh();
    } catch (error) {
      if (!signal.aborted && !finish) {
        unclear(peerOrder);
        setError(true);
        if(peer&&action==='cancel'){
          reportCancel?.({entryId,position:member.position??members.indexOf(member)+1,state:'unknown'});
        }
        if(peer&&(action==='cancel'||['access','late'].includes(familyIssue(error))))refresh();
      }
    } finally {
      finish?.();
      pending.current = null;
      if (!signal.aborted) {
        setBusy(false);
        setRunningAction(undefined);
        if (succeeded || action === 'cancel') {
          setConfirm(undefined);
          firstPhoto.choose();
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
  const heldRoom = !!peerOrder?.stayPending || !!stayStatus?.pending || members.some(m => m.pendingStay);
  const general = !!peer && !member.joint;
  const canCancel = !general && active && confirmed && !heldRoom && !(peer&&error);
  const version = JSON.stringify([revision, agentVersion, state, confirmed, heldRoom, caregiverBlocked, cancelLabel, person.name]);
  const confirm = confirmation?.version === version ? confirmation.action : undefined;
  const familyLocked = member.familyLocked === true;
  const cutoff = stayDeadlineOf(stayStatus) ?? stayDeadlineOf(member) ?? stayDeadlineOf(row);
  const stayClosed = useStayDeadline(cutoff);
  const canEditStay =
    !general && (!peer || person.kind==='elder') && !stayClosed &&
    active && confirmed && !hasPending && !peerOrder?.stayPending &&
    !!revision &&
    !!row.stayEnabled &&
    !row.stayLocked &&
    !familyLocked &&
    !!member.stay &&
    !stayStatus?.pending &&
    !stayStatus?.locked &&
    (!isFirst || !stayStatus?.familyLocked) &&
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
            ? t[receiptLabel(row, row.receipt.state)]
            : '';
  const checkField = useCheckField();
  const cardRef = useRef<HTMLFieldSetElement>(null);
  const section = draft?.section;
  const passportEdit = section === 'passport';
  const stayEdit = section === 'stay';
  const activityEdit = section === 'activity';
  const [opened, expand] = useState<boolean>();
  const expanded=opened??(!!restore || (!compactFamily && !delegated && (person.kind === 'self' || members.length === 1)));
  const mayLeave = !peer && !delegated && person.kind==='self' && member.position===1 &&
    !agentVersion && !member.requiresCare && mayLeaveFamily(stayStatus);
  const sharedAllowed = !!(
    !peer && isFirst &&
    !delegated &&
    active &&
    row.stayEnabled &&
    member.stay &&
    stayStatus &&
    !stayStatus.locked &&
    !stayStatus.pending &&
    (!stayStatus.familyLocked || mayLeave) &&
    !row.stayLocked &&
    !stayClosed &&
    !hasPending &&
    (!familyLocked || mayLeave) &&
    member.ticketChange !== 'pending' &&
    household.every((p) => p.name) &&
    !('splitAuthority' in row && row.splitAuthority)
  );
  const details=member.stay;
  const flexible=!peer && !delegated && details?.canInvite===true;
  const returnGroup = !isFirst && !peer && !delegated && stayStatus?.choice==='family' &&
    validId(stayStatus.groupId) && member.stay?.groupId!==stayStatus.groupId ? stayStatus.groupId : undefined;
  const personalAllowed = canEditStay && !solo;
  const shared = draft?.touchedStay ? draft.shared : sharedAllowed && (!personalAllowed || !!draft?.shared);
  const {stay, changeStay, needsSelection, familyUI, reset} = useStaySelection(
    api,
    eventId,
    stayEdit && shared && sharedAllowed,
    household,
    resume,
    stayStatus,
  );
  const surveyUntil=person.activityUntil ?? row.activityUntil;
  const surveyClosed=useStayDeadline(surveyUntil);
  const flightClosed=useStayDeadline(person.basicUntil ?? row.basicUntil);
  const canFirst = validId(revision) && (surveyUntil ? !surveyClosed :
    !heldRoom && row.phase === 'open') && (active || state === 'append_pending');
  useLayoutEffect(() => {
    if (active && canFirst && surveyUntil && member.firstTime === undefined) {
      return onActivity(subjectId, surveyUntil);
    }
  }, [active, canFirst, surveyUntil, member.firstTime, onActivity, subjectId]);
  const canFlight =
    validId(revision) &&
    canCancel &&
    member.canChangeFlight &&
    (member.ticketProgress ? member.ticketProgress === 'pending' : !member.bookingState) &&
    !flightClosed &&
    member.ticketChange !== 'pending';
  const emergencyUntil = person.basicUntil ?? row.basicUntil;
  const emergencyClosed = useStayDeadline(emergencyUntil);
  const canContact = active && !general && person.canEditEmergency && !emergencyClosed;
  const progressChanged = !!member.ticketProgress && !!person.ticketProgress && member.ticketProgress !== person.ticketProgress;
  const bookedPhoto = person.ticketProgress === 'purchased' && onlyPassportPhotoMissing(person.passportMissing) &&
    (person.passportStatus === 'missing' || person.passportStatus === 'overdue');
  const identityLocked = person.identityLocked || bookedPhoto || progressChanged || (!person.ticketProgress &&
    (member.bookingState === 'issued' || member.ticketProgress === 'purchased'));
  const passportLocked = identityLocked || (!!person.ticketProgress && person.canEditRegistrationPassport === false);
  const eventOnly = person.passportMode === 'event' && !officeBooking(member) ||
    person.passportMode === 'booking' && person.ticketProgress === 'purchased';
  const eventClosed = useStayDeadline(person.passportUntil) || person.passportStatus === 'overdue';
  const eventEditable = eventOnly && person.canEditEventPassport && !passportLocked && !eventClosed;
  const eventProvided = !!person.eventPassportVersion || !!person.eventPassportProvided;
  const passportLabel = person.passportStatus === 'provided' ? t.passportProvided :
    person.passportStatus === 'unverified' ? t.passportUnavailable :
    person.passportStatus === 'overdue' ? t.passportOverdue :
    person.passportStatus === 'missing' ? eventClosed ? t.passportOverdue :
      onlyPassportPhotoMissing(person.passportMissing) ? t.passportPhotoPending : needsPassportRenewal(person.passportMissing) ? t.passportRenewalPending : t.passportPending
      : undefined;
  const passportIssues = !masked && passportLabel !== t.passportPhotoPending && person.passportStatus !== 'unverified'
    ? passportReasons(t, person.passportMissing).map(reason => <p className="text-sm" key={reason}>{reason}</p>)
    : [];
  useEffect(() => {
    if (eventOnly) onTicket(subjectId, person.eventPassportUnverified ? 'failed' : person.passportStatus === 'missing' || person.passportStatus === 'overdue' ? eventClosed ? 'closed' : 'missing' : eventProvided ? 'ready' : eventClosed ? 'closed' : eventEditable ? 'missing' : 'failed', person.passportUntil);
  }, [eventOnly, person.eventPassportUnverified, person.passportStatus, eventProvided, eventEditable, eventClosed, subjectId, person.passportUntil, onTicket]);
  const previewSubject = members.length > 1 || compactFamily ? person.name : undefined;
  const photoPreview = !masked && active && !peer && !delegated && person.kind==='self' && validId(person.photoVersion) &&
    <PhotoPreview key={person.photoVersion} locale={locale} subjectLabel={previewSubject} auth={auth} version={person.photoVersion} request={{action:'annual_photo_preview',subjectId,eventId,entryId,version:person.photoVersion}}/>;
  const [stalePhoto, setStalePhoto] = useState<'focus' | 'notice'>();
  // Keep a returning camera attached only to the same receipt and photo permissions.
  const photoSupplement = active && person.canSupplementPhoto && validId(person.supplementPassportVersion) && !eventClosed &&
    <SupplementPhoto key={[eventId, entryId, subjectId, peer?.scopeId, delegated, agentVersion, revision,
      row.eventVersion, row.receipt?.entryVersion, person.eventPassportVersion, person.photoVersion,
      person.supplementPassportVersion, person.pendingPhotoVersion, person.sourcePhotoVersion].join('/')}
      hidden={masked || (compactFamily && !expanded)} locale={locale} t={t} auth={auth}
      eventId={eventId} entryId={entryId} subjectId={subjectId} subjectLabel={previewSubject}
      stale={stalePhoto} setStale={setStalePhoto} reloading={reloading}
      refresh={(saved = false)=>{reloadBasic(saved, saved ? 'passport' : undefined);refresh();}}
      scopeId={peer?.scopeId} eventVersion={row.eventVersion} passportVersion={person.supplementPassportVersion}
      pendingPhotoVersion={person.pendingPhotoVersion} sourcePhotoVersion={person.sourcePhotoVersion}/>;
  const photoIssue = !masked && active && !general && person.passportMissing?.includes('passportPhoto') && !photoSupplement &&
    <p className="text-sm text-muted">{photoSupplementReason(t, person.photoSupplementBlockedReason, eventClosed)}</p>;
  const showPassport = (eventOnly && active && member.ticketChange !== 'pending') ||
    active &&
    officeBooking(member) &&
    member.ticketChange !== 'pending' &&
    (peer ? !!person.peerTicket : delegated ||
      (row.ticketFollowUp && person.kind === 'self') ||
      row.dependentTicketSubjects?.includes(subjectId));
  const basicClosed = useStayDeadline(person.basicUntil);
  const hasBasic = active && !delegated && typeof person.basic?.registrationName==='string' && validId(person.basicVersion) && !basicClosed;
  const canBasic = hasBasic && !identityLocked;
  const canNeeds=active&&!delegated&&!!person.basic&&!surveyClosed&&
    (surveyUntil?validId(person.activityVersion):hasBasic);
  const basicSection = useRef<HTMLDivElement>(null);
  const profile = draft?.basic ?? originalFields(person);
  const target = draft?.target ?? original;
  const flightChanged = section === 'flight' && !!target && target !== original;
  const firstChanged = activityEdit && draft?.firstTime !== member.firstTime;
  const correction =
    (section === 'basic' || activityEdit) &&
    draft?.basic &&
    basicChange(draft.source, draft.basic, draft.needs);
  const basicChanged = !!correction;
  const contactChanged =
    section === 'emergency' &&
    !!draft &&
    (draft.contact?.name !== draft.source.emergencyContact?.name ||
      draft.contact?.phone !== draft.source.emergencyContact?.phone);
  const manualPassport = draft?.ticket.useSaved ? undefined : draft?.ticket.passport;
  const ticketChanged =
    passportEdit && !!(draft?.ticket.passport || draft?.ticket.useSaved);
  const room = shared ? stay : draft?.room;
  const stayChanged = !!(
    stayEdit &&
    draft?.touchedStay &&
    room &&
    (shared ? !sameStay(room, stayStatus) : (room.choice==='family' && !!returnGroup && room.previewGroupId===returnGroup) || room.choice !== member.stay?.choice || room.code !== undefined || !!room.create || (flexible && !!member.stay?.groupId && !room.keepGroup))
  );
  const dirty =
    firstChanged || flightChanged || basicChanged || contactChanged || ticketChanged || stayChanged;
  const stale =
    editing &&
    (draft.revision !== revision ||
      (passportEdit && draft.source.eventPassportVersion !== person.eventPassportVersion) ||
      (activityEdit ? draft.source.activityVersion !== person.activityVersion :
        draft.source.basicVersion !== person.basicVersion) ||
      draft.source.emergencyVersion !== person.emergencyVersion ||
      (section !== 'emergency' && (draft.source.identityLocked !== person.identityLocked ||
        draft.source.ticketProgress !== person.ticketProgress ||
        (passportEdit && draft.source.canEditRegistrationPassport !== person.canEditRegistrationPassport))) ||
      (section === 'emergency' && (!canContact || draft.source.canEditEmergency !== person.canEditEmergency)) ||
      (stayChanged &&
        (((shared || room?.choice==='family') && draft.roomVersion !== stayStatus?.revision) ||
          !(shared ? sharedAllowed : personalAllowed))) ||
      (basicChanged && !(activityEdit ? canNeeds : canBasic)) ||
      (firstChanged && !canFirst) ||
      (flightChanged && !canFlight));

  // Reconcile an uncertain write against fresh reads without prompting to
  // discard or dropping the recovery envelope before the server state is known.
  function startReconcile() {
    if (busy || scanBusy || pending.current || reconciling || !draft) return;
    const nextTicket = ticketChanged && !eventOnly && !peer ? ticketRecheck + 1 : 0;
    if (nextTicket) setTicketRecheck(nextTicket);
    const needsMember = !peer && submittedSections.some(([key]) =>
      key === 'first' || key === 'flight' || key === 'stay');
    setCheckFailed(false);
    setReconciling({
      previousMember: needsMember ? member : undefined,
      sharedStay: needsMember && stayEdit && !!shared,
      reloadGen: reloadCount,
      ticketGen: nextTicket,
      passportVersion,
      order: peerOrder,
      person,
    });
    if (peer) {
      refresh();
      return;
    }
    reloadBasic(false);
    if (needsMember) refresh();
  }

  const checkOnce = useEffectEvent(() => {
    if (saveError === t.partialSave && !document.hidden && navigator.onLine) startReconcile();
  });
  useEffect(() => {
    if (saveError !== t.partialSave) return;
    // Give the outstanding transaction time to settle. Only read, never replay the write.
    const check = () => checkOnce();
    const timer = window.setTimeout(check, 1500);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [saveError, t.partialSave]);

  useEffect(() => {
    if (!reconciling) return;
    // A missing read permits another check, never another write.
    const timer = window.setTimeout(() => {
      setReconciling(undefined);
      setCheckFailed(true);
    }, 30_000);
    return () => window.clearTimeout(timer);
  }, [reconciling]);

  // Account and Operations resolve independently. Even when versions are unchanged,
  // a fresh directory response supplies new participant and receipt objects.
  const reconcileArrived =
    !!reconciling &&
    !!draft &&
    !masked &&
    !reloading &&
    (peer
      ? !!peerOrder && peerOrder !== reconciling.order && person !== reconciling.person
      : reloadCount > reconciling.reloadGen &&
        member !== reconciling.previousMember &&
        (!reconciling.sharedStay || (!!row.receipt && stayReceipt === row.receipt)) &&
        (reconciling.ticketGen === 0 ||
          (!!ticketView && ticketView.recheck === reconciling.ticketGen && ticketView.ready)));
  if (reconcileArrived && reconciling && draft) {
    const expectedContact = emergencyValue(draft.contact, draft.source.emergencyContact?.phone);
    const sectionCommitted = (key: SaveSection) => {
      if (key === 'basic') {
        const versionChanged = activityEdit
          ? person.activityVersion !== draft.source.activityVersion || person.basicVersion !== draft.source.basicVersion
          : person.basicVersion !== draft.source.basicVersion;
        return versionChanged && (!draft.basic || !basicChange(person, draft.basic, draft.needs));
      }
      if (key === 'emergency') {
        return (
          person.emergencyVersion !== draft.source.emergencyVersion &&
          !!expectedContact &&
          person.emergencyContact?.name === expectedContact.name &&
          person.emergencyContact?.phone === expectedContact.phone
        );
      }
      if (key === 'ticket') {
        // Event-only reads contain no document to compare. Another device can rotate the version.
        if (eventOnly || draft.source.passportMode === 'event') return false;
        if (peer) {
          return (
            JSON.stringify(person.peerTicket) !== JSON.stringify(draft.source.peerTicket) &&
            (person.peerTicket?.state === 'review' || person.peerTicket?.state === 'ready')
          );
        }
        if (!ticketView?.version || ticketView.version === reconciling.passportVersion) return false;
        if (draft.ticket.useSaved) return ticketView.state === 'review' || ticketView.state === 'ready';
        return ticketView.passport
          ? samePassport(ticketView.passport, draft.ticket.passport)
          : ticketView.state === 'review' || ticketView.state === 'ready';
      }
      if (key === 'first') return revision !== draft.revision && member.firstTime === draft.firstTime;
      if (key === 'flight') {
        return (
          revision !== draft.revision &&
          (currentFlight(member) === draft.target ||
            (member.ticketChange === 'pending' && !!draft.target && member.pendingFlightOptionId === flightOptions[draft.target]))
        );
      }
      if (key === 'stay') {
        if (!draft.room) return false;
        return shared
          ? stayStatus?.revision !== draft.roomVersion && sameStay(draft.room, stayStatus?.pending ?? stayStatus)
          : revision !== draft.revision && sameStay(draft.room, member.pendingStay ?? member.stay);
      }
      return false;
    };
    setReconciling(undefined);
    if ((reconciling.ticketGen && !ticketView?.version) ||
        (reconciling.previousMember && !validId(revision)) ||
        (reconciling.sharedStay && !validId(stayStatus?.revision))) {
      // An unreadable version is not evidence that the server rejected our change.
      setCheckFailed(true);
    } else if (submittedSections.length > 0 && submittedSections.every(([key]) => sectionCommitted(key))) {
      setCommittedReconcile({section: draft.section, discard: dirty});
      setConfirm(undefined);
      firstPhoto.choose();
      setDraft(undefined);
      setSaveError('');
      reset();
    } else {
      const someCommitted = submittedSections.some(([key]) => sectionCommitted(key));
      if (someCommitted && !firstChanged && !flightChanged && !stayChanged) {
        setSaveError('');
      } else if (someCommitted) {
        const nextProgress = {...progress};
        for (const [key] of submittedSections) {
          if (sectionCommitted(key)) nextProgress[key] = true;
        }
        setProgress(nextProgress);
        setDraft({...draft, source: person});
        const remainingConflict =
          (firstChanged && !sectionCommitted('first') && revision !== draft.revision) ||
          (flightChanged && !sectionCommitted('flight') && revision !== draft.revision) ||
          (stayChanged &&
            !sectionCommitted('stay') &&
            (shared ? stayStatus?.revision !== draft.roomVersion : revision !== draft.revision));
        setSaveError(remainingConflict ? '' : t.saveNotSent);
      } else {
        setSaveError(stale ? '' : t.saveNotSent);
      }
    }
  }
  const invalid =
    stale ||
    !dirty ||
    scanBusy || (passportEdit && person.firstPhotoRequired && !firstPhoto.ready) ||
    saveError === t.partialSave ||
    (ticketChanged &&
      (!showPassport || (eventOnly && !eventEditable) || flightChanged || (!!manualPassport && !completePassportInput(manualPassport)))) ||
    (flightChanged && target === 'assisted' && ((flightClosed || member.canDelegateFlight === false) || !draft?.delegate)) ||
    (stayChanged &&
      ((shared && (needsSelection || familyUI.locked)) ||
        (room?.choice === 'friends' && ((!shared&&!flexible) || room.code !== undefined) && !room.checked)));
  type SavedEdit={section:ReceiptSection;values:Partial<Omit<Draft,'source'|'delegate'|'revision'|'roomVersion'>>};
  const recovery=useProtectedDraft<SavedEdit>({
    auth,target:{eventId,eventVersion:row.eventVersion,scopeId:peer?.scopeId,entryId,subjectId,kind:'person'},
    enabled:!general&&active&&!delegated&&!agentVersion&&row.annualHousehold===true,
    paused:masked||busy||scanBusy||stale||saveError===t.partialSave,
    restoreWhen:(expanded||stayEdit)&&!editorTouched&&!dirty&&!confirmation&&
      (section!=='passport'||passportVersion)&&(section!=='stay'||!familyUI.loading)?section:undefined,
    version:[row.receipt?.entryVersion,revision,state,member.returnId,ticketProgress(member),member.ticketChange,
      person.basicVersion,person.activityVersion,person.emergencyVersion,person.identityLocked,person.canEditEmergency,
      person.eventPassportVersion, person.passportMode, person.peerTicket?.revision,person.peerTicket?.returnId,stayStatus?.revision,row.stayLocked],
    values:dirty&&draft&&(!passportEdit||draft.ticket.passport)&&(!stayEdit||(!room?.leaveFamily&&room?.choice!=='friends'))?{section:draft.section,values:{
      ...(section==='basic'?{basic:draft.basic}:{}),
      ...(activityEdit?{needs:draft.needs,firstTime:draft.firstTime}:{}),
      ...(section==='emergency'?{contact:draft.contact}:{}),
      ...(passportEdit&&draft.ticket.passport?{ticket:{version:draft.ticket.version,passport:draft.ticket.passport}}:{}),
      ...(section==='flight'?{target:draft.target}:{}),
      ...(stayEdit&&room&&room.choice!=='friends'?{room:{choice:room.choice,familySubjects:room.familySubjects,previewGroupId:room.previewGroupId},shared,touchedStay:true}:{}),
    }}:undefined,
    restore({section:key,values}){
      if(section!==key||touched.current||pending.current||confirmation)return null;
      if(!values||!Object.keys(values).length)return false;
      const allowed={basic:canBasic,emergency:canContact,passport:showPassport,flight:canFlight,activity:canFirst||canNeeds,stay:values.shared?sharedAllowed:personalAllowed};
      if(!Object.hasOwn(allowed,key)||!allowed[key])return false;
      if(key==='basic'&&!values.basic)return false;
      if(key==='passport'&&(!isPassportDraft(values.ticket?.passport)||values.ticket?.version!==passportVersion))return false;
      setDraft(before=>before&&before.section===key?{
        ...before,
        ...(key==='basic'&&values.basic&&before.basic?{basic:asInput({...values.basic,email:person.registrationEmail??'',
          registrationName:restoredName(values.basic,before.basic)})}:{}),
        ...(key==='emergency'?{contact:values.contact}:{}),
        ...(key==='activity'?{needs:values.needs??'',firstTime:values.firstTime??before.firstTime}:{}),
        ...(key==='passport'?{ticket:{passport:values.ticket?.passport,version:values.ticket?.version}}:{}),
        ...(key==='flight'?{target:values.target}:{}),
        ...(key==='stay'&&values.room?{touchedStay:true,room:values.room,shared:!!values.shared}:{}),
      }:before);
      if(key==='stay'&&values.shared&&values.room){
        changeStay(values.room);
        if(values.room.choice==='family')for(const p of familyUI.relatives)familyUI.toggle(p.subjectId,!!values.room.familySubjects?.includes(p.subjectId));
      }
      return true;
    },
  });
  useLayoutEffect(() => {
    if (!committedReconcile || announcedReconcile.current === committedReconcile) return;
    announcedReconcile.current = committedReconcile;
    if (committedReconcile.discard) recovery.discard();
    markSaved?.(committedReconcile.section);
  }, [committedReconcile, recovery, markSaved]);

  function close() {
    if(editing&&dirty)recovery.discard();
    setConfirm(undefined);
    firstPhoto.choose();
    setDraft(undefined);
    setReconciling(undefined);
    setSaveError('');
    reset();
  }
  const closeExpiredEmergency = useEffectEvent(close);
  useEffect(() => {
    // A write already in flight or awaiting reconciliation must settle normally.
    if (section === 'emergency' && emergencyClosed && !busy && !pending.current && !reconciling && saveError !== t.partialSave) {
      closeExpiredEmergency();
    }
  }, [section, emergencyClosed, busy, reconciling, saveError, t.partialSave]);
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
  const roomView = useContext(RoomNavigation);
  const rooms = roomView?.target;
  const roomId = roomSectionId(entryId,subjectId);
  function findSection(key: string) {
    return key === 'stay' && rooms ? document.getElementById(roomId) :
      cardRef.current?.querySelector<HTMLElement>(`[data-section="${key}"]`);
  }
  function focusSection(key: ReceiptSection | 'contact', edit = false) {
    requestAnimationFrame(() => {
      const area = findSection(key);
      if (!area || document.hidden) return;
      const control =
        edit && key !== 'passport' && key !== 'contact'
          ? area.querySelector<HTMLElement>(
              'input:enabled:not([type=hidden]),textarea:enabled,[role=spinbutton]',
            )
          : null;
      (control ?? area).focus({preventScroll: true});
      area.scrollIntoView?.({block: 'start'});
    });
  }
  function open(key: ReceiptSection, initialRoom?: import('./Stay').Selection) {
    if (busy || scanBusy || pending.current) return;
    if (key === 'emergency' && (!canContact || (emergencyUntil !== undefined && deadlinePassed(Date.parse(emergencyUntil))))) return;
    if (section === key) return focusSection(key, true);
    if (stale || saveError === t.partialSave || !editor.start()) return;
    onEdit();
    if (key !== 'stay' || !rooms) expand(true);
    focusSection(key, true);
    reset();
    if(initialRoom && !personalAllowed)changeStay(initialRoom);
    touched.current = !!initialRoom;
    setEditorTouched(!!initialRoom);
    setSaveError('');
    setDraft({
      section: key,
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
      room:initialRoom,
      touchedStay: !!initialRoom,
    });
    return true;
  }
  useLayoutEffect(() =>
    registerTask((task) => {
      if (busy || scanBusy || pending.current) return;
      if(task==='activity'){if(canFirst)open('activity');}
      else if (task === 'contact') {
        if (scope?.release() === false) return;
        expand(true);
        focusSection('contact');
      } else if (task === 'ticket' && passportLabel && (!showPassport || eventClosed || passportLocked || person.passportMissing?.includes('passportPhoto'))) {
        if (scope?.release() === false) return;
        expand(true);
        focusSection('passport');
      } else if (task === 'ticket' ? showPassport : canContact) {
        open(task === 'ticket' ? 'passport' : 'emergency');
      }
    }),
  );
  function patch(value: Partial<Draft>) {
    if (stale || saveError === t.partialSave || busy) return;
    if (value.ticket) firstPhoto.confirm(false);
    touchEditor();
    setSaveError('');
    setDraft((current) => current && {...current, ...value});
  }
  async function save() {
    if (!draft || invalid || pending.current || document.hidden) return;
    if (section === 'emergency' && emergencyUntil !== undefined && deadlinePassed(Date.parse(emergencyUntil))) return;
    if (correction && draft.basic) {
      const issue = basicIssue(correction, t, draft.source.basic?.registrationName);
      if (issue) {
        setSaveError(issue + ' · ' + t.invalidBasic);
        const section = basicSection.current;
        checkField(section?.querySelector<HTMLElement>('[data-registration-invalid=true]') ?? section);
        return;
      }
    }
    const contact = emergencyValue(draft.contact, draft.source.emergencyContact?.phone);
    if (contactChanged && !contact) {
      const section = cardRef.current?.querySelector<HTMLElement>('[data-emergency]');
      checkField(section?.querySelector<HTMLElement>('[data-registration-invalid=true]') ?? section);
      setSaveError(t.emergency.hint);
      return;
    }
    const ticket = ticketChanged ? (eventOnly ? {
      ready: !!eventEditable && !!manualPassport && completePassportInput(manualPassport),
      submit: async () => {
        const pair = person.firstPhotoRequired ? await stageFirstPhoto({auth,subjectId,eventId,entryId,peer},firstPhoto,{passport:passportWire(manualPassport)},signal) : {};
        if (peer) return (await peer.update('eventPassport', subjectId, {
          ...pair, previous: draft.source.eventPassportVersion, dataUseConsent: true, passport: passportWire(manualPassport),
        }, signal)).saved;
        const result = await annualRequest({
          ...pair, action: 'annual_event_passport', subjectId: await self(auth, signal), eventId, entryId,
          participantId: subjectId, eventPassportVersion: draft.source.eventPassportVersion,
          dataUseConsent: true, passport: passportWire(manualPassport),
        }, auth, signal) as {saved: boolean};
        return result.saved;
      },
    } : ticketSave.current) : undefined;
    if (ticketChanged && !ticket?.ready) {
      setSaveError(t.party.reconnect);
      return;
    }
    // A pending stay can hide the family picker. Compare the submitted roster,
    // not the list recomputed from the next response.
    if (stayChanged && shared) setDraft({...draft, room});
    setSubmittedSections(changedSections.filter(([, , changed]) => changed));
    setProgress({});
    const controller = new AbortController();
    const {signal} = controller;
    pending.current = controller;
    setBusy(true);
    setSaveError('');
    setSaveIssue(undefined);
    setCheckFailed(false);
    let writeStarted = false;
    const slow = window.setTimeout(() => setSlowSave(true), 5000);
    const deadline = window.setTimeout(() => {
      // A lost response does not tell us whether the server committed the change.
      controller.abort();
      pending.current = null;
      setSlowSave(false);
      setBusy(false);
      setSaveError(writeStarted ? t.partialSave : t.saveNotSent);
    }, 30_000);
    function clearTimers() {
      window.clearTimeout(slow);
      window.clearTimeout(deadline);
    }
    signal.addEventListener('abort', clearTimers, {once: true});

    try {
      const result = await saveParticipant({
        report: (section, saved) => {
          writeStarted = true;
          if (!signal.aborted) setProgress((last) => ({...last, [section]: saved}));
        },
        member,
        draft,
        api,
        auth,
        eventId,
        entryId,
        peer,
        delegated,
        signal,
        basicChanged,
        contact: contactChanged ? contact : undefined,
        emergencyUntil,
        ticket: ticket ?? undefined,
        firstChanged,
        flightChanged,
        room: stayChanged ? room : undefined,
        shared,
        stayStatus,
      });
      if (result === 'expiredEmergency') {
        if (!signal.aborted) close();
        return;
      }
      if (result === 'invalidBasic') {
        if (!signal.aborted) setSaveError(t.invalidBasic);
        return;
      }
      if (!signal.aborted) {
        close();
        reloadBasic(true, section);
        if (firstChanged || flightChanged || stayChanged || ticketChanged) refresh();
      }
    } catch (error) {
      if (!signal.aborted){
        const issue=peer?familyIssue(error):undefined;
        setSaveIssue(issue);
        setSaveError(t.partialSave);
        if(issue==='access'||issue==='late') refresh();
      }
    } finally {
      clearTimers();
      if (pending.current === controller) {
        pending.current = null;
        if (!signal.aborted) {
          setSlowSave(false);
          setBusy(false);
        }
      }
    }
  }
  const changedSections: [SaveSection, string, boolean][] = [
    ['basic', activityEdit ? t.party.needs : t.basicTitle, basicChanged],
    ['emergency', t.emergency.title, contactChanged],
    ['ticket', t.passportTitle, ticketChanged],
    ['first', t.party.first, firstChanged],
    ['flight', t.party.flight, flightChanged],
    ['stay', t.party.stay, stayChanged],
  ];
  const saving = section === 'flight' || stayEdit ? t.submittingRequest : t.savingChanges;
  const checkingSave = saveError === t.partialSave;
  const reviewConflict = stale && saveError !== t.partialSave &&
    ((passportEdit && eventOnly) || (stayEdit && draft.room?.choice === 'friends'));
  const controls = editing && (
    <div className="space-y-2.5 pt-2">
      <p role="status" aria-atomic="true" className={busy && slowSave ? 'reg-callout reg-callout--info flex items-center gap-2 font-semibold text-ink' : 'sr-only'}>
        {busy && slowSave && <Loader2 size={15} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none text-primary" />}
        {busy && (slowSave ? t.saveWaiting : saving)}
      </p>
      {(stale || saveError) && (
        <div role="alert" className={'reg-callout space-y-2 ' + (stale || saveError === t.partialSave || saveError === t.saveNotSent ? 'reg-callout--warning' : 'reg-callout--danger')}>
          <span className="block font-semibold">{checkingSave
            ? checkFailed ? t.saveCheckFailed : t.saveChecking
            : stale ? t.party.reconnect : saveError}</span>
          {checkingSave && checkFailed && saveIssue && saveIssue !== 'unavailable' && <p>{t.co[saveIssue]}</p>}
          {saveError === t.partialSave && (
            <ul className="max-h-[22dvh] space-y-1.5 overflow-auto py-0.5 text-sm">
              {submittedSections.map(([key, label]) => (
                <li className="flex flex-wrap items-center gap-2" key={key}>
                  <span>{label}</span>
                  <strong className={'reg-pill ' + (progress[key] === true ? 'reg-pill--success' : progress[key] === false ? 'reg-pill--warning' : 'reg-pill--muted')}>
                    {progress[key] === true
                      ? t.savedSections
                      : progress[key] === false
                        ? t.unknownSections
                        : t.unsentSections}
                  </strong>
                </li>
              ))}
            </ul>
          )}
          {reviewConflict && <p>{t.saveConflict}</p>}
          {(checkingSave && checkFailed || !stale && saveError === t.party.reconnect) && (
            <button type="button" disabled={!!reconciling} className={button} onClick={startReconcile}>
              {t.checkSaveAgain}
            </button>
          )}
        </div>
      )}
      <div className="reg-action-pair">
        <Button
          variant="outline"
          isDisabled={busy || scanBusy || !!reconciling}
          onPress={() => {
            if (editor.back())
              requestAnimationFrame(() =>
                section && findSection(section)?.querySelector<HTMLButtonElement>('[data-section-action]')
                  ?.focus(),
              );
          }}
        >
          {(checkingSave || stale) && !reviewConflict ? t.discardEdit : t.cancelSection}
        </Button>
        <Button isDisabled={busy || invalid || !!reconciling} onPress={() => void save()}>
          {busy ? (
            <>
              <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              {saving}
            </>
          ) : section === 'flight' || stayEdit ? (
            t.sendRequest
          ) : (
            t.emergency.save
          )}
        </Button>
      </div>
    </div>
  );
  function deadline(key: ReceiptSection, editable: boolean) {
    const common = {labels: t, locale};
    if (key === 'basic') {
      if (!hasBasic) return (
        <p className="text-sm text-muted">
          {delegated ? t.basicRestricted : basicClosed ? t.expiredBasic : t.basicUnavailable}
        </p>
      );
      if (identityLocked) return (
        <p className="text-sm text-muted">
          {person.identityLockReason === 'downloaded' ? t.basicDownloaded
            : person.identityLockReason === 'booked' || bookedPhoto ? t.basicBooked : t.ticketLocked}
        </p>
      );
      return <SectionDeadline {...common} until={person.basicUntil} />;
    }
    if (key === 'emergency' && emergencyUntil) {
      return <SectionDeadline {...common} until={emergencyUntil} label={editable ? undefined : t.deadline} closedLabel={t.expiredBasic} />;
    }
    if (key === 'activity' && (editable || (active && surveyClosed))) {
      return <SectionDeadline {...common} until={surveyUntil} />;
    }
    if (key === 'stay') {
      if (editable) return <SectionDeadline {...common} until={cutoff} />;
      if (active && stayClosed) return <p className="text-sm text-muted">{t.stayClosed}</p>;
      if (active && (row.stayLocked || stayStatus?.locked)) return <p className="text-sm text-muted">{t.party.locked}</p>;
    }
    if (key === 'flight' && editable && original !== 'assisted' && (flightClosed || member.canDelegateFlight !== false)) {
      return <SectionDeadline {...common} until={person.basicUntil ?? row.basicUntil}
        label={t.sectionDates.delegate} closedLabel={t.sectionDates.delegateClosed} />;
    }
    return null;
  }
  function sectionBadge(key: ReceiptSection) {
    if (section === key || savedFeedback?.section !== key) return null;
    if (savedFeedback.reloading) {
      return (
        <span role="status" className="reg-pill reg-pill--primary">
          <Loader2 size={13} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          {savedFeedback.request ? t.requestSubmitted : t.savedRefreshing}
        </span>
      );
    }
    return (
      <span role="status" className="reg-pill reg-pill--success">
        <Check size={13} aria-hidden="true" />
        {savedFeedback.request ? t.requestSubmitted : t.originalEntry}
      </span>
    );
  }
  function area(key: ReceiptSection, title: string, action: string | undefined, content: ReactNode) {
    const current = section === key;
    const compactRoom = key === 'stay' && roomView?.compact;
    const Icon = {basic: UserRound, emergency: Phone, flight: Plane, activity: CalendarDays, stay: BedDouble, passport: null}[key];
    return (
      <section
        key={key}
        data-section={key}
        id={key === 'stay' ? roomId : undefined}
        onPointerDownCapture={current ? touchEditor : undefined}
        onClickCapture={current ? touchEditor : undefined}
        onChangeCapture={current ? touchEditor : undefined}
        onKeyDownCapture={current ? event => {if(event.key!=='Tab')touchEditor();} : undefined}
        tabIndex={-1}
        aria-label={person.name + ' · ' + title}
        className={'min-w-0 scroll-mt-24 wrap-anywhere focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ' + (compactRoom ? 'space-y-2 ' : 'space-y-3 border-t border-line pt-4 ') + (current ? 'reg-edit-surface mt-2 border-t-0' : '')}
      >
        {key === 'basic' && person.profileSyncStatus === 'rejected' && (
          <p role="status" className="text-sm text-muted">{t.profileSyncRejected}</p>
        )}
        {key === 'basic' && person.profileSyncStatus === 'pending' && (
          <p role="status" className="text-sm text-muted">{t.profileSyncPending}</p>
        )}
        {key !== 'passport' && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={'flex min-w-0 flex-1 flex-wrap items-center gap-2 ' + (compactRoom ? 'basis-40' : '')}>
                {compactRoom ? roomHeading : <h4 className="text-base font-bold sm:text-lg">
                  <span className="inline-flex items-center gap-2.5">{Icon && <span className="reg-sec-icon"><Icon aria-hidden="true" size={16} /></span>}<span>{title}</span></span>
                </h4>}
                {sectionBadge(key)}
              </div>
              {current ? (
                <strong className="reg-pill reg-pill--primary">{t.editingCard}</strong>
              ) : (
                action && (
                  <button
                    type="button"
                    data-section-action
                    className="reg-btn-outline min-h-9 min-w-12 text-xs sm:text-sm"
                    aria-label={[action, person.name, title].join(' · ')} aria-describedby={'position-'+entryId+'-'+subjectId}
                    onClick={() => open(key)}
                  >
                    {action}
                  </button>
                )
              )}
            </div>
            {deadline(key, !!action)}
          </div>
        )}
        <fieldset className="min-w-0 space-y-3" disabled={current && (stale || saveError === t.partialSave)}>
          {content}
        </fieldset>
        {current && controls}
      </section>
    );
  }
  function roomArea(content: ReactNode) {
    if (!rooms) return content;
    if (!active || masked) return null;
    return createPortal(
      <fieldset aria-label={person.name + ' · ' + position} disabled={busy || reloading}
        data-room-care={member.requiresCare || undefined}
        className={roomView?.compact ? 'min-w-0 px-4 py-3' : 'reg-card min-w-0 space-y-3 p-4 sm:p-5'}>
        {!roomView?.compact && roomHeading}
        {content}
      </fieldset>, rooms, roomId);
  }
  const positionId = 'position-' + entryId + '-' + subjectId;
  const position = entryId.slice(0, 8).toUpperCase() + ' · ' + (member.position ?? members.indexOf(member) + 1);
  const roomHeading = rooms && <h3 className="flex min-w-0 items-center gap-2 font-bold wrap-anywhere">
    <MemberMark name={person.name} />
    <bdi className="min-w-0">{person.name}{roomView?.compact
      ? <span className="block text-xs font-normal tabular-nums text-muted">{position}</span>
      : ' · ' + position}</bdi>
  </h3>;
  const snapshot = savedType(member);
  const identity = delegated
    ? undefined
    : person.kind === 'self'
      ? peer?t.co.peer:t.party.applicant
      : snapshot
        ? guestLabel(snapshot, locale, t.party.familyMember)
        : person.kind === 'child' || person.kind === 'elder'
          ? t.party[person.kind]
          : t.party.familyMember;
  return (
    <fieldset
      ref={cardRef}
      id={'person-' + entryId + '-' + subjectId}
      tabIndex={-1}
      disabled={busy}
      className={'scroll-mt-24 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ' + (compactFamily&&!expanded?'reg-card min-w-0 px-3.5 py-2.5 [&_[data-participant-form]]:hidden':participantCardClass)}
    >
      <div className="reg-person-header flex flex-wrap items-center gap-2">
        {compactFamily || delegated || members.length > 1 ? (
          <button
            type="button"
            className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-3 rounded-xl px-1 py-1 text-start transition-colors hover:bg-primary-soft/50 focus-visible:outline-2 focus-visible:outline-primary"
            aria-labelledby={positionId + '-name'}
            aria-describedby={positionId + '-role ' + positionId + (status ? ' ' + positionId + '-status' : '')}
            data-person-toggle
            aria-expanded={expanded}
            onClick={() => {
              if (scope?.release() !== false) expand(!expanded);
            }}
          >
            <MemberMark name={person.name} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span id={positionId + '-name'} className={'min-w-[2em] text-base font-bold text-ink sm:text-lg wrap-anywhere' + (expanded ? '' : ' line-clamp-2')}>
                  {person.name}
                </span>
                {identity && <span id={positionId + '-role'} className="reg-pill reg-pill--muted">{identity}
                  {originalApplicant && ' · '+t.co.owner+' '+originalApplicant}
                </span>}
              </span>
              <span id={positionId} className={compactFamily ? 'mt-0.5 block text-xs tabular-nums text-muted' : 'sr-only'}>
                {position}
                {nextTask && <span className="mt-1 block text-xs font-semibold text-primary sm:text-sm wrap-anywhere">{t.actionNeeded} · {nextTask}</span>}
              </span>
            </span>
            {status && <span id={positionId + '-status'} className={'reg-pill max-w-[38%] shrink-0 text-end ' + (status === t.annualConfirmed ? 'reg-pill--success' : 'reg-pill--primary')}>{status}</span>}
            <ChevronDown size={18} aria-hidden="true" className={'shrink-0 text-muted transition-transform' + (expanded ? ' rotate-180' : '')} />
          </button>
        ) : (
          <>
            <MemberMark name={person.name} />
            <h3 className="min-w-0 text-lg font-bold wrap-anywhere">{person.name}</h3>
            {identity && <span className="reg-pill reg-pill--muted">{identity}</span>}
            {status && <span className={'reg-pill ms-auto ' + (status === t.annualConfirmed ? 'reg-pill--success' : 'reg-pill--primary')}>{status}</span>}
            <span id={positionId} className="sr-only">{position}</span>
          </>
        )}
        {outcome && outcome.phase !== 'unknown' && <p role="status" data-sentry-mask>{person.name} · {resultMessage(outcome, t)}</p>}
      </div>
      <ParticipantSections
        basic={expanded &&
          (profile || delegated) &&
          area(
            'basic',
            t.basicTitle,
            canBasic ? t.registrationModify : undefined,
            <div ref={basicSection} className="space-y-3">
              {profile && (
                <ReceiptBasic
                  labels={t}
                  person={person}
                  value={profile}
                  editing={section === 'basic' && canBasic}
                  change={(basic) => patch({basic})}
                />
              )}
              {!editing && active && !delegated && !canBasic && !basicClosed && (
                <Button variant="outline" isDisabled={busy} onPress={() => reloadBasic(false)}>
                  {t.retry}
                </Button>
              )}
            </div>,
          )}
        emergency={expanded &&
          (canContact || person.emergencyContact || section === 'emergency' ||
            (active && !general && emergencyClosed && (person.canEditEmergency || !!person.basicUntil))) &&
          area(
            'emergency',
            t.emergency.title,
            canContact ? (person.emergencyContact ? t.party.edit : t.party.fill) : undefined,
            section === 'emergency' && canContact ? (
              <EmergencyFields
                labels={t}
                value={draft?.contact ?? person.emergencyContact}
                change={(contact) => patch({contact})}
              />
            ) : person.emergencyContact ? (
              <>
                <Value label={t.emergency.name} value={person.emergencyContact.name} />
                <Value label={t.emergency.phone} value={person.emergencyContact.phone} />
              </>
            ) : (
              <p>{emergencyClosed ? t.missingAnswer : t.emergency.waiting}</p>
            ),
          )}
        activity={expanded && !masked &&
          area(
            'activity',
            t.activityDetails,
            canFirst || canNeeds ? t.party.edit : undefined,
            <>
              {activityEdit && canFirst ? (
                <Choices
                  question={{
                    title: t.party.first,
                    items: [
                      {id: 'yes', label: t.party.yes},
                      {id: 'no', label: t.party.no},
                    ],
                    value: draft?.firstTime === undefined ? undefined : draft.firstTime ? 'yes' : 'no',
                    change: (v) => patch({firstTime: v === 'yes'}),
                  }}
                />
              ) : (
                <Value
                  label={t.party.first}
                  value={
                    member.firstTime === undefined ? t.missingAnswer : member.firstTime ? t.party.yes : t.party.no
                  }
                />
              )}
              {!canFirst && canNeeds && <p className="text-sm text-muted">{t.needsOnly}</p>}
              {activityEdit && canNeeds ? (
                <NeedsField
                  labels={t}
                  needs={{
                    name: person.name,
                    disabled: busy,
                    value: draft?.needs ?? '',
                    change: (needs) => patch({needs}),
                  }}
                />
              ) : (
                ((!compactFamily && profile) || person.basic?.needs || person.needs) && (
                  <Value label={t.party.needs} value={person.basic?.needs ?? person.needs} />
                )
              )}
            </>,
          )}
        flight={!general && expanded &&
          area(
            'flight',
            t.party.flight,
            canFlight ? t.passportChange : undefined,
            <>
              {section === 'flight' && canFlight ? (
                <Choices
                  question={{
                    title: t.party.flight,

                    value: target ?? 'legacy',
                    items: [
                      ...(!original ? [{id: 'legacy', label: ticketLabel(member, t)}] : []),
                      ...options.map((id) => ({
                        id,
                        label: t[id],
                        disabled: id === 'assisted' && original !== id && (flightClosed || member.canDelegateFlight === false),
                      })),
                    ],
                    change: (id) =>
                      patch({target: id === 'legacy' ? undefined : (id as Flight), delegate: false}),
                  }}
                />
              ) : (
                <p>{ticketLabel(member, t)}</p>
              )}
              <>
                {active &&
                  !flightChanged &&
                  member.ticketChange !== 'pending' &&
                  (original === 'overseas' ||
                    original === 'specialCircumstances' ||
                    String(member.choice) === 'contact') && (
                    <p className="text-sm text-muted">{t.checkWithOffice}</p>
                  )}
                {heldRoom && active && <p className="text-sm text-muted">{t.stayReviewHold}</p>}
                {ticketProgressLabel(member, t) && <p>{ticketProgressLabel(member, t)}</p>}
                {member.ticketChange === 'pending' && (
                  <p role="status">
                    {t.party.changePending}
                    {requested && ' → ' + t[requested]}
                  </p>
                )}
                {flightChanged && target === 'assisted' && (
                  <label className="flex min-h-11 items-center gap-2">
                    <Checkbox
                      checked={draft?.delegate}
                      onChange={(e) => patch({delegate: e.target.checked})}
                    />
                    {t.party.delegatedFlight}
                  </label>
                )}
                {flightChanged && <p className="text-sm text-muted">{t.party.follow}</p>}
              </>
            </>,
          )}
        passport={general ? passportLabel&&<p className="text-sm">{passportLabel}</p> : (showPassport || photoPreview || photoSupplement || passportLabel) && <div hidden={compactFamily && !expanded}>{area(
            'passport',
            t.passportTitle,
            undefined,
            eventOnly ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <PassportHeading labels={t} status={passportLabel ?? (person.eventPassportUnverified ? t.passportUnavailable : eventProvided ? t.passportProvided :
                    eventClosed ? t.passportOverdue : eventEditable ? t.passportPending : member.contactPending ? t.party.pendingContact : t.eventPassportLocked)}
                    feedback={!passportEdit ? sectionBadge('passport') : undefined} />
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {photoPreview}
                    {passportEdit ? (
                      <strong className="reg-pill reg-pill--primary">{t.editingCard}</strong>
                    ) : eventEditable && (
                      <button
                        type="button"
                        data-section-action
                        className="reg-btn-outline min-h-11 min-w-12 text-sm"
                        aria-label={[eventProvided ? t.passportChange : t.passportSupplement, person.name, t.passportTitle].join(' · ')}
                        onClick={() => open('passport')}
                      >
                        {eventProvided ? t.passportChange : t.passportSupplement}
                      </button>
                    )}
                    {photoSupplement}
                  </div>
                </div>
                {bookedPhoto && photoSupplement && !masked && <p className="text-sm text-muted">{t.bookedPhotoHint}</p>}
                {passportIssues}{photoIssue}
                {(eventEditable || photoSupplement || eventClosed) && <SectionDeadline until={person.passportUntil}
                  locale={locale} labels={t} closedLabel={t.passportClosed}
                  label={!eventProvided || passportLabel === t.passportPhotoPending ? t.due : undefined} />}
                {eventEditable && passportEdit && (
                  <PassportValidation>
                    {person.firstPhotoRequired && <FirstPassportPhoto auth={auth} subjectId={subjectId} eventId={eventId} entryId={entryId} peer={peer}
                      locale={locale} photo={firstPhoto} onBehalf={person.kind !== 'self' || !!peer} hidden={!!masked} disabled={busy}
                      onBusy={setScanBusy} onPicking={setPhotoPicking} value={draft?.ticket.passport}
                      onFields={fields=>patch({ticket:{passport:{...draft?.ticket.passport,...fields}}})} />}
                    <PassportFields followUp minimumExpiry={minimumPassportExpiry(row)} locale={locale} labels={t} disabled={busy}
                      value={draft?.ticket.passport ?? {}}
                      change={(passport) => patch({ticket: {passport}})} />
                    <p className="text-sm text-muted">{t.eventPassportConsent}</p>
                  </PassportValidation>
                )}
              </div>
            ) : !showPassport ? <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <PassportHeading labels={t} status={passportLabel} feedback={sectionBadge('passport')} />
                {photoPreview}
                {photoSupplement}
              </div>
              {passportIssues}{photoIssue}
              {photoSupplement && <SectionDeadline until={person.passportUntil} locale={locale} labels={t} label={t.due} />}
            </> : <PassportFollowUp minimumExpiry={minimumPassportExpiry(row)}
              passportLabel={passportLabel}
              statusFeedback={sectionBadge('passport')}
              photoPreview={photoPreview}
              photoSupplement={photoSupplement || photoIssue || passportIssues.length ? <>{passportIssues}{photoIssue}{photoSupplement}</> : undefined}
              photoUntil={photoSupplement ? person.passportUntil : undefined}
              card={{
                editing: passportEdit,
                open: () => open('passport'),
                draft: draft?.ticket ?? {},
                change: (ticket) => patch({ticket}),
                firstPhoto, saveRef: ticketSave,
                busy,
                onBusy: setScanBusy,
                recheck: ticketRecheck,
                onTicketView: setTicketView,
              }}
              personId={subjectId}
              name={person.name}
              summary={!expanded}
              readOnly={passportLocked}
              blocked={masked}
              scopeVersion={[row.eventVersion, row.receipt?.entryVersion, revision].join('/')}
              onVersion={setPassportVersion}
              awaitingPassport={member.awaitingPassport}
              locale={locale}
              resume={resume}
              onTicket={onTicket}
              rebook={member.rebook}
              peer={peer} peerTicket={person.peerTicket} refreshPeer={refresh}
              dependent={!delegated && !peer && person.kind === 'self' ? undefined : subjectId}
              eventId={eventId}
              entryId={entryId}
              auth={auth}
              labels={t}
            />,
          )}</div>}
        stay={!general && (expanded || !!rooms) &&
          member.stay &&
          roomArea(area(
            'stay',
            t.party.stay,
            sharedAllowed || personalAllowed ? t.registrationModify : undefined,
            <section className="space-y-2">
              {stayEdit && sharedAllowed && personalAllowed && (
                <fieldset className="min-w-0" aria-label={t.party.stay}>
                  <ChoiceTiles required={false} value={shared ? 'shared' : 'personal'}
                    items={[{id: 'personal', label: t.party.individualStay}, {id: 'shared', label: t.party.sharedStay}]}
                    change={id => {
                      reset();
                      patch({shared: id === 'shared', room: undefined, touchedStay: false});
                    }} />
                </fieldset>
              )}
              {stayEdit && (shared ? sharedAllowed : personalAllowed) ? (
                <>
                  <StayFields
                    eventId={eventId}
                    api={api}
                    labels={t}
                    names={[]}
                    inline
                    personal={!shared}
                    canReturn={!!returnGroup}
                    separateFamily={!!returnGroup && member.stay.choice==='family'}
                    flexible={flexible}
                    confirmed={confirmed}
                    currentGroup={shared ? stayStatus?.choice==='friends'?stayStatus.groupId:undefined : member.stay.choice==='friends'?member.stay.groupId:undefined}
                    value={
                      room ?? {
                        choice: member.stay.choice,
                        keepGroup: member.stay.choice === 'friends' && !!member.stay.groupId,
                      }
                    }
                    change={(next) => {
                      if (shared) changeStay(next);
                      patch({room: !shared && next.choice==='family' ? {...next,previewGroupId:returnGroup} : next, touchedStay: true, shared});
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
                  {shared && !room?.leaveFamily && household.length > 0 && stay.choice !== 'family' && (
                    <p>
                      {t.party.sharedChange} {household.map((p) => p.name).join('、')}
                    </p>
                  )}
                  {(!shared || room?.leaveFamily) && isFirst && childNames.length > 0 && (
                    <p className="text-balance">
                      {t.party.childStay} {childNames.join('、')}
                    </p>
                  )}
                  {stayChanged && !room?.leaveFamily && stayStatus?.groupId && <p>{t.party.moveWarning}</p>}
                </>
              ) : (
                <>
                  <div>{t.party[member.stay.choice]}</div>
                  {(details?.awaitingHost || (isFirst && stayStatus?.awaitingHost)) &&
                    <p role="status">{details?.invitationInvalid || (isFirst && stayStatus && 'invitationInvalid' in stayStatus && stayStatus.invitationInvalid) ? t.party.invitationInvalid : t.party.awaitingHost}</p>}
                  {isFirst && stayStatus?.pending && <p role="status">
                    {waitLabel(t,stayStatus.pending)} · {t.party[stayStatus.pending.choice]}
                    {('create' in stayStatus.pending && stayStatus.pending.create===true) && ' · '+t.party.createAfterApproval}
                    {('invitationInvalid' in stayStatus.pending && stayStatus.pending.invitationInvalid===true) && ' · '+t.party.pendingInvalid}
                    {household.length>0 && ' · '+household.filter(p=>p.required||!p.stay||p.stay.groupId===member.stay?.groupId).map(p=>p.name).join('、')}
                  </p>}
                  {!editing && !masked && !peer && !delegated && (personalAllowed||sharedAllowed) &&
                    member.stay.choice==='friends' && (member.stay.groupId && !details?.invitationInvalid && !details?.awaitingHost &&
                    !(isFirst && stayStatus?.awaitingHost) ? (
                      (isFirst ? stayStatus?.groupId===member.stay.groupId : flexible) &&
                      <RoomCode key={[entryId,subjectId,revision,stayStatus?.revision,resume].join('/')} api={api} eventId={eventId}
                        entryId={entryId} member={member} labels={t} primary={isFirst?stayStatus:undefined} refresh={refresh}/>
                    ) : (!member.stay.groupId || details?.invitationInvalid) && (flexible || sharedAllowed) &&
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button type="button" className="reg-btn-soft min-h-9 text-xs sm:text-sm" onClick={()=>open('stay',{choice:'friends',create:true})}>{t.party.inviteRoommate}</button>
                        <button type="button" className="reg-btn-outline min-h-9 text-xs sm:text-sm" onClick={()=>open('stay',{choice:'friends',code:''})}>{t.party.enterCode}</button>
                      </div>)}
                </>
              )}
              {pendingStay && (
                <p role="status">
                  {waitLabel(t,pendingStay)} · {t.party[pendingStay.choice]}
                  {pendingStay.create && ' · '+t.party.createAfterApproval}
                  {pendingStay.invitationInvalid && ' · '+t.party.pendingInvalid}
                  {pendingStay.awaitingHost && ' · '+t.party.awaitingHost}
                  {isFirst && childNames.length>0 && ' · '+childNames.join('、')}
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
              {member.requiresCare && !roomView?.compact && <p>{t.party.childStay}</p>}
            </section>,
          ))}
      />
      {!general && !rooms && !expanded && pendingStay && (
        <p role="status">
          {waitLabel(t,pendingStay)} · {t.party[pendingStay.choice]}
        </p>
      )}
      <div hidden={!expanded} className="space-y-2">
        {!peer && member.contactPending && validId(agentVersion) && (
          <p data-section="contact" tabIndex={-1} className="scroll-mt-24">
            {t.party.pendingContact}{' '}
            {!editing && (
              <button
                type="button"
                data-task-contact=""
                className={button + ' inline-flex items-center gap-1.5'}
                onClick={() => void run('contact')}
              >
                {busy && runningAction === 'contact' ? (
                  <>
                    <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    {t.savingChanges}
                  </>
                ) : (
                  t.party.confirmContact
                )}
              </button>
            )}
          </p>
        )}
        {!editing &&
          (person.kind === 'child' || person.kind === 'elder') &&
          !peer && person.canSave &&
          !delegated &&
          (checkFamily ? (
            <p role="alert" className="reg-callout reg-callout--warning">{t.familyAdd.checkFamily}</p>
          ) : saved ? (
            <p role="status" className="reg-pill reg-pill--success w-fit">
              <Check size={13} aria-hidden="true" />
              <span>{t.party.saved}</span>
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={busy}
                className="reg-btn-soft min-h-10 text-sm"
                onClick={() => void run('save')}
              >
                {busy && runningAction === 'save' ? (
                  <>
                    <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    {t.savingChanges}
                  </>
                ) : (
                  t.party.save
                )}
              </button>
              <span className="text-xs text-muted">{t.party.pendingSave}</span>
            </div>
          ))}
      </div>
      <div hidden={general || !expanded || editing}>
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
            {!general && !peerOrder?.stayPending && (state === 'canceled' || (state === 'rejected' && !isFirst)) &&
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
              {ticketProgressLabel(member, t) && ticketProgressLabel(member, t) + ' · '}
              {t.party.follow}
            </p>
            {isFirst && row.stayEnabled && !row.stayLocked && !stayStatus?.locked && <p>{t.stayImpact}</p>}
            {error && <p role="alert">{t.checkRecords}</p>}
          </CancellationDialog>
        )}
        {!hasPending && confirm === 'reapply' && !needsCaregiver && (
          <div className="space-y-2">
            <button className={button + ' inline-flex items-center gap-1.5'} onClick={() => void run('reapply')}>
              {busy && runningAction === 'reapply' ? (
                <>
                  <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  {t.submittingRequest}
                </>
              ) : (
                `${person.name} · ${t.party.reapply}`
              )}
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
    </fieldset>
  );
}
