import {RegistrationValidation} from './RegistrationFeedback';
import {useMediaQuery} from '@/lib/use-media-query';
import {RegistrationMasked} from './RegistrationControls';
import {FamilyProgress, FamilyReports, useFamilyReports} from './FamilyProgress';
import {SharedEntries,type SharedRooms} from './SharedEntries';
import {CancellationContext, noActivePeople, unresolved} from './cancellation';
import {Button} from '@hallelujahhomechurch/ui';
import {Supplement} from './Supplement';
import {CancellationDialog,dangerButton} from './CancellationDialog';
import {EditScope, useEditor, useEditScope} from './RegistrationField';
import type {Locale} from '@/i18n/locales';
import {memberClient} from './memberClient';
import {LegacyBasic} from './LegacyBasic';
import {LegacyPhotoSupplement} from './LegacyPhotoSupplement';
import {AnnualPeople, nameScope, type ParticipantRead} from './AnnualPeople';
import {canJoinStay, waitLabel, StayRecord, StayInvitationDraft, type StayJoin} from './Stay';
import {FamilyGroup} from './FamilyGroup';
import {AnnualRegistration} from './AnnualRegistration';
import {ticketProgress, ticketProgressLabel, type Snapshot} from './participantChanges';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {annualForm, isAnnualWindow, currentWindow, canApply, receiptLabel, validId, type AnnualOwnerRow} from './annual';
import {GeneralRegistration} from './GeneralRegistration';
import {PassportFollowUp} from './PassportFollowUp';
import {useAccountAuthorization} from '@/components/layout/AccountControl';
import {useCallback, useContext, useState, useEffect, useLayoutEffect, useRef, useMemo, useImperativeHandle, type Ref} from 'react';
import {AddFamily,FamilyInvites} from './FamilyInvites';
import {AppendChoices,type AppendChoice} from './FamilyChoices';
import {mayAppend,useHousehold} from './household';
import {AnnualDates} from './AnnualDates';
import {minimumPassportExpiry, eventDates} from './deadlineDate';
import {AnnualSkyline} from './AnnualVisuals';
import {ArrowLeft, BedDouble, CalendarDays, Check, ChevronDown, MapPin} from 'lucide-react';
import {TicketPanel} from './AnnualTickets';
import {AnnualTabs,panelProps,type AnnualPanel} from './AnnualTabs';
import {RoomList, RoomNavigation, type RoomInfo} from './PersonalRoom';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowReceipt,
  RegistrationStayResult,
} from '@hallelujahhomechurch/operations-client';
import type {getMessages} from '@/i18n/messages';

// Only the two original annual templates have this obsolete booking instruction.
const legacyPassportNotes = new Set([
  '每位參加者都須提供護照資料。委託辦公室訂票者請在基本資料期限前補齊，海外及特殊狀況者請依護照補件期限完成。申辦或換發中可先報名，補齊並經同工核對後才能訂票。',
  '自行購票者請自行確認旅行證件。委託辦公室訂票請帶入或填寫護照英文姓名、號碼及效期。申辦或換發中可先報名，補齊並經同工核對後才能訂票。',
]);

export type InvitationGuard = {returnHash: string; release: () => boolean};
type Props = {
  invitationGuard?: Ref<InvitationGuard>;
  locale: Locale;
  resume: number;
  row: AnnualOwnerRow;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: ReturnType<typeof getMessages>['registrations'];
  back: () => void;
  fromMine?: boolean;
  records: () => void;
  refresh: () => void;
};
export function EventRegistration({
  invitationGuard,
  locale,
  resume,
  row,
  api,
  labels: t,
  back,
  fromMine,
  records,
  refresh,
}: Props) {
  const masked = useContext(RegistrationMasked);
  const editor = useEditScope();
  const session = useAccountAuthorization();
  const title = useRef<HTMLHeadingElement>(null);
  const backLabel = t.party.back;
  useEffect(() => {
    title.current?.focus({preventScroll: true});
    title.current?.closest('main')?.scrollIntoView?.({block: 'start'});
  }, []);
  const [expired, expire] = useState(false);
  const auth = useMemo(() => ({...session, registration: {expire: () => expire(true)}}), [session]);
  const [receipt, setReceipt] = useState<RegistrationWindowReceipt>();
  const [busy, setBusy] = useState(false);
  const [reports, report] = useFamilyReports();
  const [appendMode,setAppendMode]=useState<AppendChoice>();
  const [append, setAppend] = useState(false);
  const beforeReturn = useRef<() => Promise<boolean>>(null);
  const [leaving, setLeaving] = useState(false);
  async function returnFromForm(destination?: () => void) {
    if (leaving || busy || (!append && !editor.release())) return;
    setLeaving(true);
    try {
      if (beforeReturn.current && !(await beforeReturn.current())) return;
      if (destination) destination();
      else if (append) setAppend(false);
      else back();
    } finally { setLeaving(false); }
  }
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  useEffect(() => {
    if (!append && !receipt) return;
    title.current?.focus({preventScroll: true});
    title.current?.closest('main')?.scrollIntoView?.({block: 'start'});
  }, [append, receipt]);
  const [people, setPeople] = useState<ParticipantRead>();
  const split = 'splitAuthority' in row && row.splitAuthority === true;
  const participants = row.participants;
  const saved = row.receipt ?? receipt;
  const eventHash = '#event-' + row.eventId;
  const inviteHash = eventHash + '/stay';
  const [invitation] = useState(() => {
    if (!location.hash.startsWith(eventHash + '/')) return undefined;
    // This reserved fragment is not a code. It keeps a reload, long
    // background pause or event revision change on the invitation screen.
    if (location.hash === inviteHash) return '';
    return location.hash.slice(eventHash.length + 1).slice(0, 17);
  });
  const [fromInvitation, setFromInvitation] = useState(invitation !== undefined);
  useLayoutEffect(() => {
    if (fromInvitation && location.hash !== inviteHash)
      history.replaceState(history.state, '', inviteHash);
  }, [fromInvitation, inviteHash]);
  function openRegistration() {
    if (!editor.release()) return;
    history.replaceState(history.state, '', eventHash);
    if (saved && joined) selectPanel('stay');
    setFromInvitation(false);
  }
  useImperativeHandle(invitationGuard, () => ({
    returnHash: fromInvitation ? inviteHash : eventHash,
    release: () => !busy && !leaving && (append || (!saved && !fromInvitation) ? window.confirm(t.party.discard) : editor.release()),
  }));
  const compact = !append && (!!row.delegations?.length ||
    (!!saved && (row.form?.ID === annualForm || !!participants?.length)));
  const dates = eventDates(locale,row);
  const facts = row.layout.filter((b) => (!dates && b.Kind === 'schedule') || b.Kind === 'location');
  if (dates) facts.unshift({Kind:'schedule',Text:dates});
  const notes = row.layout.filter((b) => b.Kind === 'paragraph');
  const eventFacts = facts.map(({Kind, Text}, i) => {
    const Icon = Kind === 'schedule' ? CalendarDays : MapPin;
    return (
      <p key={i} className="flex items-start gap-2 whitespace-pre-wrap text-muted">
        <Icon className="mt-1 shrink-0" size={17} aria-hidden="true" />
        {Text}
      </p>
    );
  });
  // A successful append can arrive before the refreshed member projection.
  const [added, setAdded] = useState<string>();
  const [lastAdded, setLastAdded] = useState<string>();
  const [syncReceipt, setSyncReceipt] = useState<{entryId: string; status: Snapshot['profileSyncStatus']}>();
  if (added && (receipt?.entryId !== saved?.entryId || participants?.some((p) => p.subjectId === added))) {
    setAdded(undefined);
  }
  const [cancelVersion, confirmCancellation] = useState<string>();
  const scope = saved && nameScope(saved.entryId, participants ?? [], resume);
  const currentPeople = people?.scope === scope ? people : undefined;
  const bySubject = currentPeople?.status === 'ready' ? currentPeople.bySubject : undefined;
  const family=useHousehold(auth,row,resume,!expired && !fromInvitation && row.annualHousehold===true && currentWindow(row));
  const [stayRead, setStayRead] = useState<{receipt?: RegistrationWindowReceipt; status?: RegistrationStayResult; generation?:object}>();
  const stayStatus = stayRead && stayRead.receipt === saved && stayRead.generation===family.data ? stayRead.status : undefined;
  const setStayStatus = useCallback((status?: RegistrationStayResult) => {
    setStayRead({receipt: saved, status, generation:family.data});
  }, [saved,family.data]);
  const personalPending = participants?.some((p) => p.pendingStay);
  const stayPending = personalPending || !!stayStatus?.pending;
  const usesStay = saved?.mode === 'live' && (saved.state === 'confirmed' || saved.state === 'pending') &&
    row.stayEnabled && !split && !!participants?.length;
  const activeParticipants = participants?.filter((p) => p.state === 'active') ?? [];
  // The receipt version changes after a join. Retain only the target, never the invitation code.
  const [joined, setJoined] = useState<StayJoin & {continuing?: boolean}>();
  const recipient = fromInvitation && joined && joined.entryId === saved?.entryId
    ? activeParticipants.find(p => p.subjectId === joined.subjectId) : undefined;
  const room: RoomInfo | undefined = recipient?.pendingStay ?? recipient?.stay;
  const joinStatus = room && room.groupId === joined?.groupId && (
    room.invitationInvalid ? t.party.pendingInvalid : room.awaitingHost ? t.party.awaitingHost :
    recipient?.pendingStay ? waitLabel(t,recipient.pendingStay) : room.effective && t.party.alreadyJoined
  );
  const stayClosed = useStayDeadline(stayDeadlineOf(stayStatus) ?? stayDeadlineOf(row));
  const remaining = recipient && room?.groupId === joined?.groupId && room?.effective && !room.invitationInvalid &&
    !stayPending && !row.stayLocked && !stayClosed && !room.awaitingHost && activeParticipants.every(p => bySubject?.get(p.subjectId)?.name)
    ? activeParticipants.filter(p => canJoinStay(p, joined)) : [];
  const household = activeParticipants
    .filter((p) => p.position !== 1)
    .map((p) => ({
      subjectId: p.subjectId,
      name: bySubject?.get(p.subjectId)?.name ?? '',
      required: !!p.requiresCare,
      stay: p.stay,
    }));
  const affected = (participants ?? []).filter((p) => p.state !== 'canceled' && p.state !== 'rejected');
  // Older windows have no per-person projection. For current windows a partial
  // Account response must never authorize a blind whole-entry cancellation.
  const legacy = participants === undefined && !row.stayEnabled;
  const completeList = legacy || (affected.length > 0 && affected.every((p) => bySubject?.has(p.subjectId)));
  const cancellation =
    saved?.entryVersion && completeList && !split && !stayPending
      ? JSON.stringify([
          saved.entryVersion,
          'directPartyCancellation' in row && row.directPartyCancellation,
          row.stayLocked,stayStatus?.locked,
          scope,
          affected.map((p) => [p.revision, ticketProgress(p), p.ticketChange,bySubject?.get(p.subjectId)?.name]),
        ])
      : undefined;
  const confirm = !!cancellation && cancellation === cancelVersion;
  useEditor(confirm, busy, t.party.discard, () => confirmCancellation(undefined), false, editor);
  const {begin, checks} = useContext(CancellationContext);
  const checking = saved && unresolved(checks.get(saved.entryId));
  const [namesAttempt, retryNames] = useState(0);
  const direct = 'directPartyCancellation' in row && row.directPartyCancellation === true && !stayStatus?.locked;
  const cancelLabel = (participants?.length ?? 0) > 1
    ? direct ? t.directAll : t.party.cancelAll
    : direct ? t.directCancel : t.requestCancel;
  const request = useRef<AbortController | null>(null);
  const requestButton = useRef<HTMLDivElement>(null);
  const restoreCancelFocus = useRef(false);
  useEffect(() => {
    if (!confirm && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      requestButton.current?.querySelector('button')?.focus();
    }
  }, [confirm]);
  function dismiss() {
    if (busy) return;
    restoreCancelFocus.current = true;
    confirmCancellation(undefined);
  }
  useEffect(() => () => request.current?.abort(), []);
  async function cancel() {
    if (!cancellation || !saved || saved.mode !== 'live' || saved.state !== 'confirmed' || request.current)
      return;
    if (!confirm) return;
    const finish = begin({eventId: row.eventId, entryId: saved.entryId});
    if (!finish) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await memberClient(auth).requestMyRegistrationCancellation(
        row.eventId,
        saved.entryId,
        {
          eventVersion: row.eventVersion,
          entryVersion: saved.entryVersion,
          operationId: crypto.randomUUID(),
        },
        controller.signal,
      );
      if (result.entryId !== saved.entryId || !['cancel_pending', 'canceled'].includes(result.state)) throw Error();
      if (!controller.signal.aborted) records();
    } catch {
      // The request may have committed. Re-read before offering another attempt.
    } finally {
      finish();
      if (!controller.signal.aborted) {setBusy(false); confirmCancellation(undefined);}
      request.current = null;
    }
  }
  const [sharedRooms,reportRooms]=useState<SharedRooms>({});
  const phone = useMediaQuery('(width < 40rem)');
  const [roomTarget,setRoomTarget] = useState<HTMLDivElement | null>(null);
  const sharing=family.retained?.items.some(i=>i.state==='active');
  const annualLayout = isAnnualWindow(row) && !fromInvitation;
  const [panel,setPanel]=useState<AnnualPanel>('mine');
  const reading=useRef<Partial<Record<AnnualPanel,number>>>({});
  function selectPanel(next:AnnualPanel) {
    if (panel===next) return;
    reading.current[panel]=window.scrollY;
    setPanel(next);
  }
  useLayoutEffect(()=>{
    const top=reading.current[panel];
    if (top!==undefined && window.scrollY!==top) window.scrollTo({top,behavior:'instant'});
  },[panel]);
  const roomView = useMemo(() => roomTarget && {target:roomTarget, compact:phone}, [roomTarget, phone]);
  const signup = !saved && canApply(row) && row.form?.ID === annualForm;
  const individualRooms = !!row.stayEnabled && [...activeParticipants,...(row.delegations ?? [])].some(p=>p.state==='active' && !!p.stay);
  const hasStay=!!usesStay || individualRooms;
  const manageLayout = annualLayout && !!saved && !append && !added && !!participants?.length;
  const tabsAllowed=annualLayout && !append && !added;
  const management=tabsAllowed &&
    ((saved?.state==='confirmed' || saved?.state==='pending') && activeParticipants.length>0 ||
      !!row.delegations?.some(p=>p.state==='active'));
  const available = panel==='stay' ? hasStay : management;
  const selected = tabsAllowed && (hasStay || management) ? (available ? panel : 'mine') : undefined;
  const inlineDates=!manageLayout || (selected!==undefined && selected!=='mine');
  const [memberHeader,setMemberHeader]=useState<HTMLDivElement|null>(null);
  const [transport,setTransport]=useState<HTMLDivElement|null>(null);
  const [fees,setFees]=useState<HTMLDivElement|null>(null);
  const applicant=activeParticipants.find(p=>p.position===1);
  const lodging=applicant?.stay;
  const advance=row.myTicketAdvanceTwd;
  const showAdvance=selected==='fees' && !masked && saved?.state==='confirmed' && saved.mode==='live' &&
    applicant && bySubject?.get(applicant.subjectId)?.kind==='self' &&
    typeof advance==='number' && Number.isSafeInteger(advance) && advance>0 && advance<=999_999_999_999;
  const effectiveCount=lodging?.effective && !lodging.awaitingHost && !lodging.invitationInvalid &&
    lodging.groupId && lodging.groupId===stayStatus?.groupId && lodging.choice===stayStatus.choice && lodging.people===stayStatus.people &&
    Number.isSafeInteger(lodging.people) && lodging.people;
  const sharedIds = family.data?.items.flatMap(i=>i.state==='active' ? (i.entries ?? []).filter(id=>id!==saved?.entryId).map(id=>i.scopeId+'/'+id) : []) ?? [];
  const sharedReady = !family.enabled || (!!family.data && sharedIds.every(id=>sharedRooms[id]?.generation===family.data));
  const loadingPeople = manageLayout && (!currentPeople || currentPeople.status === 'loading');
  const invites = family.enabled && (!append || !mayAppend(family.data)) && <FamilyInvites busy={busy} family={family} labels={t} locale={locale}
    inviteOnly={!saved&&!signup}/>;
  const intakeClosed=useStayDeadline(row.closesAt);
  const hasAppendPending=participants?.some(p=>p.state==='append_pending');
  const appendPending = stayPending ? t.familyAdd.stayPending : hasAppendPending ? t.familyAdd.appendPending : undefined;
  const appendBlocked=appendPending ?? (!completeList||!family.data?.supported?t.co.incomplete:
    !mayAppend(family.data)||!canApply(row)||row.form?.ID!==annualForm||
      (saved?.state!=='confirmed'&&saved?.state!=='pending')?t.co.blocked:undefined);
  // Keep only a pointer to the last acknowledged draft. The form rechecks the
  // subject and protected draft version against a fresh directory on entry.
  const [storedAppend, setStoredAppend] = useState<{scope: string; expiresAt: string; position?: number}>();
  const appendExpired = useStayDeadline(storedAppend?.expiresAt);
  const appendScope = [row.eventId, row.eventVersion, saved?.entryId, saved?.entryVersion, family.data?.revision, resume].join('/');
  function openAppend(mode: AppendChoice, close?: () => void) {
    if (busy || masked || family.pending || appendBlocked || intakeClosed || !editor.release()) return;
    close?.();
    setStoredAppend(undefined);
    setAppendMode(mode);
    confirmCancellation(undefined);
    setPeople(undefined);
    setAppend(true);
  }
  // A new device can show an outstanding addition, but only this tab's
  // acknowledged submission can display the one-time success notice.
  const addedMember = lastAdded ? participants?.find(p => p.subjectId === lastAdded) :
    participants?.find(p => p.state === 'append_pending' && validId(p.appendOperationId));
  if (expired || !currentWindow(row) || (saved && saved.mode !== 'live'))
    return (
      <main className="shell py-8">
        <button className="underline" onClick={back}>
          {backLabel}
        </button>
        <p role="alert">{t.failed}</p>
      </main>
    );
  return (
    <EditScope value={editor}>
    <TicketPanel value={!masked && selected==='transport' && transport ? {view:selected,target:transport} :
      !masked && selected==='fees' && fees ? {view:selected,target:fees} : null}>
    <RoomNavigation value={selected && hasStay ? roomView : null}>
    <StayInvitationDraft value={fromInvitation || !saved ? invitation : undefined}>
    <FamilyReports value={report}>
    <RegistrationValidation>
    <main data-registration-page data-registration-management={saved || row.delegations?.length ? true : undefined} data-sentry-block data-sentry-mask
      className={'shell space-y-3 py-3 sm:space-y-5 sm:py-7 [overflow-wrap:anywhere] ' + (annualLayout && !append ? 'max-w-5xl' : 'max-w-3xl')}>
      <button
        className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary"
        aria-label={append ? undefined : t.party.back + ' · ' + (fromMine ? t.mine : t.list)}
        disabled={busy || leaving}
        onClick={()=>void returnFromForm()}
      >
        <ArrowLeft size={18} aria-hidden="true" />
        {leaving ? t.drafts.saving : append ? t.party.back + ' · ' + t.manage : backLabel}
      </button>
      <header id="annual-mine" tabIndex={-1} className={annualLayout ? 'reg-card text-sm sm:text-base' : compact ? 'text-sm sm:text-base' : 'space-y-1.5 text-sm sm:space-y-3 sm:text-base'}>
        <div className={annualLayout ? 'relative overflow-hidden' : 'contents'}>
          {annualLayout && <AnnualSkyline />}
          <div className={annualLayout ? 'relative z-[1] space-y-2 p-4 sm:min-h-32 sm:p-6 sm:pe-[38%] lg:min-h-36 lg:pe-[41%]' : 'contents'}>
            {masked ? <p role="presentation">{t.loading}</p> : <>
            <h1 ref={title} tabIndex={-1} className={'text-2xl font-bold text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-3xl ' + (annualLayout ? 'lg:text-4xl' : '')}>{row.title}</h1>
            {eventFacts}
            <div className="flex flex-wrap items-center gap-2.5 pt-1 text-sm empty:hidden">
              {row.basicUntil && row.activityUntil && (!inlineDates ? (
                <button type="button" className="reg-btn-outline min-h-11! max-w-full text-balance py-1! text-xs sm:text-sm" onClick={() => {
                  const dates = document.getElementById('registration-annual-dates');
                  dates?.focus({preventScroll:true});
                  dates?.scrollIntoView({block:'center'});
                }}>{t.annualDates.title}</button>
              ) : (
                <button
                  type="button"
                  aria-expanded={datesOpen}
                  className="reg-btn-outline min-h-11! max-w-full text-balance py-1! text-xs sm:text-sm"
                  onClick={() => setDatesOpen((open) => !open)}
                >
                  {t.annualDates.title}
                  <ChevronDown size={15} aria-hidden="true" className={datesOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                </button>
              ))}
              {notes.length > 0 && (
                <button
                  type="button"
                  aria-expanded={detailsOpen}
                  className="reg-btn-outline min-h-11! max-w-full text-balance py-1! text-xs sm:text-sm"
                  onClick={() => setDetailsOpen((open) => !open)}
                >
                  {t.eventDetails}
                  <ChevronDown size={15} aria-hidden="true" className={detailsOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                </button>
              )}
            </div>
            </>}
          </div>
        </div>
        {!masked && inlineDates && row.basicUntil && row.activityUntil && datesOpen && (
          <div className={annualLayout ? 'border-t border-line bg-[var(--reg-surface-inset)] px-4 py-3.5 text-sm sm:px-6' : 'reg-inset mt-2 p-4 text-sm'}>
            <AnnualDates row={row} labels={t} locale={locale} bodyOnly />
          </div>
        )}
        {!masked && notes.length > 0 && detailsOpen && (
          <div className={annualLayout ? 'space-y-1.5 border-t border-line bg-[var(--reg-surface-inset)] px-4 py-3.5 text-sm leading-relaxed sm:px-6' : 'reg-inset mt-2 space-y-1.5 p-4 text-sm leading-relaxed'}>
            {notes.map((b, i) => (
              <p key={i} className="whitespace-pre-wrap text-ink">
                {isAnnualWindow(row) && legacyPassportNotes.has(b.Text) ? t.passportDeferred : b.Text}
              </p>
            ))}
          </div>
        )}
      </header>
      {/* Only the static navigation and artwork may remain visible before the fresh window check. */}
      <div hidden={masked} className="space-y-3 sm:space-y-5">
      {selected && <AnnualTabs title={row.title} labels={t} selected={selected} select={selectPanel}
        minePending={family.data?.items.some(i=>i.state==='pending'||i.state==='review'||i.state==='ready')}
        stayPending={stayPending} management={management} stay={hasStay}/>}
      <div {...panelProps('mine',selected)}
        className="space-y-3 sm:space-y-5">
      {saved&&!append&&!added&&<FamilyProgress family={family} entry={saved.entryId} reports={reports} labels={t} busy={busy}/>}
      {!manageLayout && invites}
      {saved && !append && (
        <div className="reg-card flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div role="status" className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={'reg-pill ' + (saved.state === 'confirmed' && !noActivePeople(row) ? 'reg-pill--success' : saved.state === 'canceled' || noActivePeople(row) ? 'reg-pill--muted' : 'reg-pill--primary')}>
                {receipt?.entryId === saved.entryId && saved.state !== 'canceled' && !noActivePeople(row) && (
                  <Check size={13} aria-hidden="true" />
                )}
                {saved.state === 'pending' ? <><span>{t.registered}</span> · {saved.waitReason && saved.waitReason!=='office' ? waitLabel(t,saved) : t.pending}</> :
                  noActivePeople(row) ? <span>{t.noActivePeople}</span> : <span>{t[receiptLabel(row, saved.state)]}</span>}
              </h2>
              <p className="reg-code-badge">{t.number} · {saved.entryId.slice(0, 8).toUpperCase()}</p>
            </div>
            {syncReceipt?.entryId === saved.entryId && !bySubject &&
              (syncReceipt.status === 'pending' || syncReceipt.status === 'rejected') && (
                <p className="text-sm text-muted">{syncReceipt.status === 'rejected' ? t.profileSyncRejected : t.profileSyncPending}</p>
              )}
          </div>
          {manageLayout && <div ref={setMemberHeader} className="min-w-0 empty:hidden"/>}
          </div>
          <div className="flex min-w-0 flex-wrap items-stretch gap-2 empty:hidden">
          {selected && hasStay && (!participants?.length || bySubject) && <button type="button" className="reg-btn-outline min-h-11" onClick={() => {
            selectPanel('stay');
            document.getElementById('annual-tab-stay')?.focus();
          }}>
            <BedDouble aria-hidden="true" size={17}/>
            {effectiveCount && effectiveCount>0 ? t.room.groupCount.replace('{count}',String(effectiveCount))+' · ' : null}
            {t.room.view}
          </button>}
          {family.enabled && !added && (<>
              {storedAppend?.scope === appendScope && !appendExpired && appendMode && !appendBlocked && !intakeClosed &&
                <button type="button" className="reg-btn-soft" disabled={busy || family.pending}
                  onClick={() => openAppend(appendMode)}>
                  {storedAppend.position ? t.continueAppendFor.replace('{position}', String(storedAppend.position)) : t.continueAppend}
                </button>}
              <AddFamily key={resume} family={family} labels={t} closed={intakeClosed} blocked={appendBlocked}
                pendingReason={appendPending} disabled={busy||!family.data}>
                {close => <AppendChoices auth={auth} labels={t} row={row} locale={locale} choose={mode => openAppend(mode, close)}/>}
              </AddFamily>
          </>)}
          </div>
        </div>
      )}
      {family.enabled&&saved&&!append&&!added&&<>
        {addedMember&&bySubject?.has(addedMember.subjectId)&&
          (addedMember.state==='active'||addedMember.state==='append_pending')&&<p role="status">
            {bySubject.get(addedMember.subjectId)?.name} · {addedMember.state==='append_pending'?t.familyAdd.appendPending:t.familyAdd.added}{' '}
            <button type="button" className="min-h-11 text-primary underline" onClick={()=>{
              const card=document.getElementById('person-'+saved.entryId+'-'+addedMember.subjectId);
              card?.focus({preventScroll:true});
              card?.scrollIntoView?.({block:'start'});
            }}>{t.familyAdd.view}</button>
          </p>}
      </>}
      <div className="space-y-4 empty:hidden">
      {!fromInvitation && !append && !added && row.delegations?.map((p) => (
        <AnnualPeople
          locale={locale}
          resume={resume}
          key={p.entryId + p.subjectId + p.agentVersion}
          row={row}
          members={[p]}
          entryId={p.entryId}
          auth={auth}
          api={api}
          labels={t}
          refresh={refresh}
          delegated
        />
      ))}
      </div>
      <div className={manageLayout ? 'grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-7' : 'contents'}>
      <div className={manageLayout ? 'min-w-0 space-y-4' : 'contents'}>
      {saved && !append && (
        <section className="space-y-4">
          {!fromInvitation && !added && saved.mode === 'live' && (saved.state === 'confirmed' || saved.state === 'pending') &&
            row.form?.ID !== annualForm && 'studioEnabled' in row && row.studioEnabled === true &&
            <Supplement key={[row.eventId, saved.entryId, saved.entryVersion, resume].join('/')}
              api={api} locale={locale} labels={t} eventId={row.eventId} entryId={saved.entryId}
              name={position => bySubject?.get(participants?.find(p => p.position === position)?.subjectId ?? '')?.name} />}
          {!added && saved.mode === 'live' && !!participants?.length && (!fromInvitation || usesStay) && (
            <>
              <AnnualPeople
                locale={locale}
                invitationOnly={fromInvitation}
                key={saved.entryId + (fromInvitation ? '/stay' : '')}
                resume={resume}
                row={row}
                compactFamily={!!sharing || (family.enabled && participants.length>1 && !fromInvitation)}
                members={participants}
                headerTarget={manageLayout ? memberHeader : null}
                household={household}
                stayStatus={stayStatus}
                stayReceipt={stayRead?.receipt}
                entryId={saved.entryId}
                auth={auth}
                api={api}
                labels={t}
                refresh={refresh}
                onPeople={setPeople}
                namesAttempt={namesAttempt}
                canCancelAll={!!cancellation && saved.state === "confirmed" && !checking}
                onAppend={!family.enabled && canApply(row) && row.form?.ID === annualForm && !stayPending &&
                  (saved.state === 'confirmed' || saved.state === 'pending')
                  ? () => { confirmCancellation(undefined); setPeople(undefined); setAppend(true); } : undefined}
              />
            </>
          )}
        </section>
      )}
      {family.enabled&&saved&&!added&&!append&&<SharedEntries reportRooms={reportRooms} family={family} labels={t} row={row}
        auth={auth} api={api} resume={resume} locale={locale}/>}
      </div>
      {/* Query in parallel, revealing the actions once all member rows settle. */}
      {added ? (
        <p role="status">
          {t.loading}{' '}
          <button className="min-h-11 underline" onClick={refresh}>{t.retry}</button>
        </p>
      ) : saved && !append ? (
        <div className={manageLayout ? 'contents' : 'space-y-4'}>
          <div id={manageLayout ? "annual-manage" : undefined} className="min-w-0 space-y-4 empty:hidden">
          <div hidden={!fromInvitation && !!participants?.length && !bySubject} className="min-w-0 space-y-4 empty:hidden">
          {fromInvitation && (
            <Button variant="outline" onPress={openRegistration}>{t.openReceipt}</Button>
          )}
          {!fromInvitation && saved.mode === 'live' && !split && saved.state === 'confirmed' && (
            <FamilyGroup
              key={resume}
              eventId={row.eventId}
              eventVersion={row.eventVersion}
              entryId={saved.entryId}
              auth={auth}
              labels={t}
            />
          )}
          {!fromInvitation && saved.mode === 'live' && !participants?.length &&
            (saved.state === 'confirmed' || saved.state === 'pending') &&
            (row.form?.ID === annualForm || row.ticketFollowUp || !!row.dependentTicketSubjects?.length || 'annualConsent' in row && row.annualConsent === true) && (
              <LegacyBasic locale={locale} key={saved.entryId} auth={auth} eventId={row.eventId} entryId={saved.entryId} labels={t}/>
          )}
          {!fromInvitation && saved.mode === 'live' && !participants?.length &&
            (saved.state === 'confirmed' || saved.state === 'pending') &&
            'passportUntil' in row && !!row.passportUntil && (
              <LegacyPhotoSupplement key={[resume, saved.entryId, saved.entryVersion].join('/')} locale={locale}
                labels={t} auth={auth} eventId={row.eventId} entryId={saved.entryId} dependents={row.dependentTicketSubjects ?? []} />
          )}
          {!fromInvitation && saved.mode === 'live' && !participants?.length && row.ticketFollowUp && (
            <PassportFollowUp minimumExpiry={minimumPassportExpiry(row)}
              locale={locale}
              resume={resume}
              eventId={row.eventId}
              entryId={saved.entryId}
              scopeVersion={[row.eventVersion, saved.entryVersion].join('/')}
              auth={auth}
              labels={t}
            />
          )}
          {!fromInvitation && saved.mode === 'live' &&
            !participants?.length &&
            row.dependentTicketSubjects?.map((id) => (
              <PassportFollowUp minimumExpiry={minimumPassportExpiry(row)}
                locale={locale}
                key={id}
                resume={resume}
                dependent={id}
                eventId={row.eventId}
                entryId={saved.entryId}
                auth={auth}
                labels={t}
              />
            ))}
          </div>
          {manageLayout && invites}
          {manageLayout && <AnnualDates row={row} labels={t} locale={locale} panel loading={loadingPeople} />}
          </div>
          {!fromInvitation && saved.mode === 'live' &&
            !split &&
            saved.state === 'confirmed' &&
            !noActivePeople(row) && (
              <div hidden={!!participants?.length && !bySubject} className="col-span-full space-y-3">
                {stayPending ? <p>{t.cancelStayBlocked}</p> : bySubject && !completeList &&
                  <p>{t.cancelListBlocked} <button className="underline" onClick={()=>retryNames(n=>n+1)}>{t.retry}</button></p>}
                <div ref={requestButton} className="reg-inset col-span-full flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <span className="text-xs font-medium text-muted tabular-nums">
                    {t.number} · <span className="font-mono font-bold text-ink">{saved.entryId.slice(0, 8).toUpperCase()}</span>
                  </span>
                  <Button variant="outline"
                    type="button"
                    className={dangerButton+' registration-cancel-entry'}
                    aria-haspopup="dialog"
                    isDisabled={busy || checking || !cancellation || confirm}
                    aria-expanded={confirm}
                    onPress={() => { if (editor.release()) confirmCancellation(cancellation); }}
                  >
                    {cancelLabel}{sharing && " · "+saved.entryId.slice(0,8).toUpperCase()}
                  </Button>
                </div>
                {confirm && (
                  <CancellationDialog labels={t} title={direct ? t.confirmDirect : t.confirmCancel} heading={cancelLabel} busy={busy} dismiss={dismiss} confirm={()=>void cancel()}>
                    <strong>{row.title}</strong>
                    {sharing && <p>{t.number} · {saved.entryId.slice(0,8).toUpperCase()} · {t.co.cancelOwner}</p>}
                    {!legacy && (
                      <>
                        <p>
                          {affected.length} {t.party.count} · {t.party.follow}
                        </p>
                        {affected.some(p => p.requiresCare && (p.state === 'active' || p.state === 'cancel_pending')) &&
                          <p>{t.party.caregiverCancel}</p>}
                        <ul>
                          {affected.map((p) => (
                            <li key={p.subjectId}>
                              {bySubject?.get(p.subjectId)?.name}{sharing&&' · '+p.position}
                              {p.state === 'append_pending' && ' · ' + t.pending}
                              {(p.state === 'cancel_pending' || p.state === 'reapply_pending') &&
                                ' · ' + t.party[p.state]}
                              {ticketProgressLabel(p, t) && ' · ' + ticketProgressLabel(p, t)}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {legacy && <p>{t.party.follow}</p>}
                    {row.stayEnabled && !row.stayLocked && !stayStatus?.locked && affected.some(p=>p.position===1) &&
                      <p>{t.stayImpact}</p>}
                  </CancellationDialog>
                )}
              </div>
            )}
        </div>
      ) : fromInvitation ? (
        <section className="space-y-3 rounded-xl border border-line bg-paper p-4">
          <h2 className="text-lg font-bold">{t.invitationTitle}</h2>
          {canApply(row) && <p>{t.invitationStartHint}</p>}
          <Button onPress={openRegistration}>{canApply(row) ? t.startInvitationRegistration : t.openReceipt}</Button>
        </section>
      ) : canApply(row) && row.form?.ID === annualForm ? (
        <AnnualRegistration
          beforeReturn={beforeReturn}
          onAppendStored={(expiresAt, position) => {
            if (saved?.entryVersion && appendMode && (appendMode === 'manual' || position))
              setStoredAppend({scope: appendScope, expiresAt: new Date(expiresAt).toISOString(), position});
          }}
          leaving={leaving}
          refresh={refresh}
          family={family} appendMode={appendMode} appendStay={append?stayStatus:undefined}
          returnToEntry={()=>setAppend(false)}
          key={row.mode + (append ? saved?.entryId : '')}
          append={append ? saved?.entryId : undefined}
          locale={locale}
          row={row}
          resume={resume}
          auth={auth}
          api={api}
          labels={t}
          done={(value, subjectId, syncStatus) => {
            if (syncStatus) setSyncReceipt({entryId: value.entryId, status: syncStatus});
            setReceipt(value);
            selectPanel('mine');
            family.refresh();
            setAdded(subjectId);
            setLastAdded(subjectId);
            setAppend(false);
            refresh();
          }}
          records={()=>void returnFromForm(records)}
          busy={busy}
          setBusy={setBusy}
        />
      ) : canApply(row) && row.form && !append && !row.delegations?.length ? (
        <GeneralRegistration
          key={row.mode + '/' + resume}
          locale={locale}
          row={row}
          auth={auth}
          api={api}
          labels={t}
          busy={busy}
          setBusy={setBusy}
          records={records}
          done={(value) => {
            setReceipt(value);
            refresh();
          }}
        />
      ) : row.delegations?.length ? null : (
        <p role="status">{t.failed}</p>
      )}
      </div>
      </div>
      {management && <>
        <div {...panelProps('transport',selected)} className="mx-auto max-w-3xl space-y-3">
          <h2 className="font-bold">{t.trip.transport} <span className="text-sm font-normal text-muted">· {t.trip.local}</span></h2>
          <div ref={setTransport} className="space-y-3"/>
        </div>
        <div {...panelProps('itinerary',selected)} className="reg-card mx-auto max-w-3xl p-5">
          <p>{t.trip.soon}</p>
        </div>
        <div {...panelProps('fees',selected)} className="mx-auto max-w-3xl space-y-3">
          <h2 className="font-bold">{t.trip.airfare}</h2>
          <div className="reg-card has-[>div:only-child:empty]:hidden">
            <div ref={setFees} className="divide-y divide-line"/>
            {showAdvance && <dl className="reg-card-footer font-bold">
              <dt>{t.trip.advance}</dt>
              <dd className="ms-auto text-end text-lg text-primary tabular-nums wrap-anywhere" dir="ltr">NT$ {advance.toLocaleString(locale)}</dd>
            </dl>}
          </div>
        </div>
      </>}
      {(!append && !added && ((selected && hasStay) || (saved && usesStay))) && (
        <div {...panelProps('stay',selected)}
          className={selected && usesStay && activeParticipants.some(p=>p.position===1 && p.stay) ?
            'grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] lg:gap-7' :
            'mx-auto w-full min-w-0 max-w-3xl space-y-4'}>
          {selected && usesStay && !bySubject && (currentPeople?.status==='failed'
            ? <p role="alert">{t.failed} <button type="button" className="min-h-11 underline" onClick={()=>retryNames(n=>n+1)}>{t.retry}</button></p>
            : <p role="status">{t.loading}</p>)}
          <div hidden={!fromInvitation && !!participants?.length && !bySubject} className="min-w-0 space-y-4 empty:hidden">
          {saved && usesStay && (!fromInvitation || bySubject) && (
            <div id="annual-stay" tabIndex={-1} className="scroll-mt-24 space-y-3">
              {recipient && !joined?.continuing ? <>
                <p role="status" className="reg-callout reg-callout--primary font-semibold">
                  {recipient.position} · {bySubject?.get(recipient.subjectId)?.name} · <span>{t.originalEntry}</span>
                  {joinStatus && <> · <span>{joinStatus}</span></>}
                </p>
                {joined && remaining.length > 0 &&
                  <Button variant="outline" onPress={() => setJoined({...joined, continuing: true})}>
                    {remaining.length === 1 && remaining[0].position ? t.reviewStayFor.replace('{position}', String(remaining[0].position)) : t.room.choose}
                  </Button>}
              </> : <StayRecord locale={locale}
                previousJoin={joined?.continuing && joined.entryId === saved.entryId ? joined : undefined}
                sharedPeople={sharedIds.flatMap(id=>family.data && family.data===sharedRooms[id]?.generation?sharedRooms[id].people:[])}
                familyGeneration={family.data}
                familyReading={family.enabled && !family.data && !family.issue}
                sharedReady={sharedReady} sharedFailed={!!family.issue || sharedIds.some(id=>sharedRooms[id]?.failed)}
                retryShared={family.refresh}
                people={activeParticipants.map(p=>({...p,...(bySubject?.get(p.subjectId) ?? {name:''})}))} integrated={activeParticipants.some(p=>p.position===1 && !!p.stay)}
                key={[resume, saved.entryId, saved.entryVersion, row.stayLocked].join('/')}
                stayChangeUntil={stayDeadlineOf(row)}
                onStatus={setStayStatus}
                receipt={saved}
                eventId={row.eventId}
                multiple={activeParticipants.length > 1}
                ownerName={bySubject?.get(activeParticipants.find(p => p.position === 1)?.subjectId ?? activeParticipants[0]?.subjectId)?.name}
                household={household}
                refresh={(result,wholeJoin) => {
                  setJoined(result);
                  if (fromInvitation && wholeJoin) selectPanel('stay');
                  refresh();
                }}
                personalPending={!!personalPending}
                blocked={!!row.stayLocked || activeParticipants.some((p) => !bySubject?.get(p.subjectId)?.name)}
                api={api}
                labels={t}
              />}
            </div>
            )}
          </div>
          {selected && <RoomList target={setRoomTarget} compact={phone} labels={t} hidden={!!usesStay && (!bySubject || !stayStatus)} />}
        </div>
      )}
      </div>
    </main>
    </RegistrationValidation>
    </FamilyReports>
    </StayInvitationDraft>
    </RoomNavigation>
    </TicketPanel>
    </EditScope>
  );
}
