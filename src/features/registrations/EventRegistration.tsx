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
import {canJoinStay, StayRecord, StayInvitationDraft, type StayJoin} from './Stay';
import {FamilyGroup} from './FamilyGroup';
import {AnnualRegistration} from './AnnualRegistration';
import {ticketProgress, ticketProgressLabel, type Snapshot} from './participantChanges';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import {annualForm, isAnnualWindow, currentWindow, canApply, receiptLabel, validId, type AnnualOwnerRow} from './annual';
import {GeneralRegistration} from './GeneralRegistration';
import {PassportFollowUp} from './PassportFields';
import {useAccountAuthorization} from '@/components/layout/AccountControl';
import {useCallback, useContext, useState, useEffect, useLayoutEffect, useRef, useMemo, useImperativeHandle, type Ref} from 'react';
import {AddFamily,FamilyInvites} from './FamilyInvites';
import {AppendChoices,type AppendChoice} from './FamilyChoices';
import {mayAppend,useHousehold} from './household';
import {AnnualDates} from './AnnualDates';
import {minimumPassportExpiry, eventDates} from './deadlineDate';
import {AnnualSkyline} from './AnnualVisuals';
import {ArrowLeft, BedDouble, CalendarDays, Check, ChevronDown, ClipboardList, MapPin, Users} from 'lucide-react';
import {createRoomNavigation, RoomNavigation, type RoomInfo} from './PersonalRoom';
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
  const [stayRead, setStayRead] = useState<{receipt?: RegistrationWindowReceipt; status?: RegistrationStayResult}>();
  const stayStatus = stayRead?.status;
  const setStayStatus = useCallback((status?: RegistrationStayResult) => {
    setStayRead({receipt: saved, status});
  }, [saved]);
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
    recipient?.pendingStay ? t.party.stayPending : room.effective && t.party.alreadyJoined
  );
  const stayClosed = useStayDeadline(stayDeadlineOf(stayStatus) ?? stayDeadlineOf(row));
  const remaining = recipient && room?.groupId === joined?.groupId && room?.effective && !room.invitationInvalid &&
    !stayPending && !row.stayLocked && !stayClosed && !room.awaitingHost && activeParticipants.every(p => bySubject?.get(p.subjectId))
    ? activeParticipants.filter(p => canJoinStay(p, joined)) : [];
  const household = activeParticipants
    .filter((p) => p.position !== 1)
    .map((p) => ({
      subjectId: p.subjectId,
      name: bySubject?.get(p.subjectId) ?? '',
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
          affected.map((p) => [p.revision, ticketProgress(p), p.ticketChange,bySubject?.get(p.subjectId)]),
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
  const family=useHousehold(auth,row,resume,!expired && !fromInvitation && row.annualHousehold===true && currentWindow(row));
  const [sharedRooms,reportRooms]=useState<SharedRooms>({});
  const [roomNavigation] = useState(createRoomNavigation);
  const sharing=family.retained?.items.some(i=>i.state==='active');
  const annualLayout = family.enabled && !fromInvitation;
  const [panel,selectPanel]=useState<'mine'|'stay'|'manage'>('mine');
  const tabs=[
    {id:'mine',label:t.mine,icon:ClipboardList},
    {id:'stay',label:t.party.stay,icon:BedDouble},
    {id:'manage',label:t.co.manage,icon:Users},
  ] as const;
  function navigate(id:typeof panel){
    selectPanel(id);
    if(id==='stay'&&!saved)document.querySelector<HTMLButtonElement>('[data-annual-primary]')?.click();
    requestAnimationFrame(()=>{
      const target=document.getElementById(id==='stay'&&!saved?'annual-signup-stay':'annual-'+id);
      target?.focus({preventScroll:true});
      target?.scrollIntoView?.({block:'start'});
    });
  }
  useEffect(() => {
    if (!annualLayout || append || added || typeof IntersectionObserver === 'undefined') return;
    const targets: [typeof panel, HTMLElement | null][] = [
      ['mine', document.getElementById('annual-mine')],
      ['stay', document.getElementById(saved ? 'annual-stay' : 'annual-signup-stay')],
      ['manage', document.getElementById('annual-manage')],
    ];
    const elements = targets.filter((entry): entry is [typeof panel, HTMLElement] => !!entry[1]);
    if (!elements.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        const found = visible && elements.find(([, el]) => el === visible.target);
        if (found) selectPanel(found[0]);
      },
      {rootMargin: '-15% 0px -60% 0px', threshold: 0.05},
    );
    for (const [, el] of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [annualLayout, append, added, saved, usesStay]);
  const manageLayout = annualLayout && !!saved && !append && !added && !!participants?.length;
  const loadingPeople = manageLayout && (!currentPeople || currentPeople.status === 'loading');
  const invites = family.enabled && (!append || !mayAppend(family.data)) && <div tabIndex={-1} id="annual-manage" className="scroll-mt-24">
    <FamilyInvites busy={busy} family={family} labels={t} locale={locale}/>
  </div>;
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
    <RoomNavigation value={manageLayout ? roomNavigation : null}>
    <StayInvitationDraft value={fromInvitation || !saved ? invitation : undefined}>
    <FamilyReports value={report}>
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
      {annualLayout&&!append&&!added&&<nav aria-label={row.title} className="grid grid-cols-3 border-b border-line sm:flex sm:justify-center sm:gap-4 lg:hidden">
        {tabs.map(({id,label,icon:Icon})=><button type="button" key={id} aria-current={panel===id?'location':undefined}
          disabled={busy||(id==='stay'&&(saved?!usesStay:!row.stayEnabled||!!row.stayLocked))}
          onClick={()=>navigate(id)}
          className={'inline-flex min-h-12 min-w-0 items-center justify-center gap-1 border-b-2 py-2 text-sm font-semibold disabled:opacity-50 sm:gap-2 sm:px-4 sm:text-base '+(panel===id?'border-primary text-primary':'border-transparent text-muted hover:text-primary')}>
          <Icon size={17} className="shrink-0" aria-hidden="true"/>{label}
          {id==='manage'&&family.data?.items.some(i=>i.state==='pending'||i.state==='review'||i.state==='ready')&&
            <span aria-label={t.actionNeeded} className="size-2 shrink-0 rounded-full bg-primary-solid"/>}
        </button>)}
      </nav>}
      <header id="annual-mine" tabIndex={-1} className={annualLayout ? 'reg-card text-sm sm:text-base' : compact ? 'text-sm sm:text-base' : 'space-y-1.5 text-sm sm:space-y-3 sm:text-base'}>
        <div className={annualLayout ? 'relative overflow-hidden' : 'contents'}>
          {annualLayout && <AnnualSkyline />}
          <div className={annualLayout ? 'relative z-[1] space-y-2 p-4 sm:min-h-32 sm:p-6 sm:pe-[38%] lg:min-h-36 lg:pe-[41%]' : 'contents'}>
            {masked ? <p role="presentation">{t.loading}</p> : <>
            <h1 ref={title} tabIndex={-1} className={'text-2xl font-bold text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-3xl ' + (annualLayout ? 'lg:text-4xl' : '')}>{row.title}</h1>
            {eventFacts}
            <div className={'flex flex-wrap items-center gap-2.5 pt-1 text-sm empty:hidden ' + (annualLayout ? 'pe-[28%] sm:pe-0' : '')}>
              {row.basicUntil && row.activityUntil && (manageLayout ? (
                <button type="button" className="reg-btn-outline min-h-9 text-xs sm:text-sm" onClick={() => {
                  const dates = document.getElementById('registration-annual-dates');
                  dates?.focus({preventScroll:true});
                  dates?.scrollIntoView({block:'center'});
                }}>{t.annualDates.title}</button>
              ) : (
                <button
                  type="button"
                  aria-expanded={datesOpen}
                  className="reg-btn-outline min-h-9 text-xs sm:text-sm"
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
                  className="reg-btn-outline min-h-9 text-xs sm:text-sm"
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
        {!masked && !manageLayout && row.basicUntil && row.activityUntil && datesOpen && (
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
      {saved&&!append&&!added&&<FamilyProgress family={family} entry={saved.entryId} reports={reports} labels={t} busy={busy}/>}
      {!manageLayout && invites}
      {saved && !append && (
        <div className="reg-card flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
          <div role="status" className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={'reg-pill ' + (saved.state === 'confirmed' && !noActivePeople(row) ? 'reg-pill--success' : saved.state === 'canceled' || noActivePeople(row) ? 'reg-pill--muted' : 'reg-pill--primary')}>
                {receipt?.entryId === saved.entryId && saved.state !== 'canceled' && !noActivePeople(row) && (
                  <Check size={13} aria-hidden="true" />
                )}
                {saved.state === 'pending' ? <><span>{t.registered}</span> · {t.pending}</> :
                  noActivePeople(row) ? <span>{t.noActivePeople}</span> : <span>{t[receiptLabel(row, saved.state)]}</span>}
              </h2>
              <p className="reg-code-badge">{t.number} · {saved.entryId.slice(0, 8).toUpperCase()}</p>
            </div>
            {syncReceipt?.entryId === saved.entryId && !bySubject &&
              (syncReceipt.status === 'pending' || syncReceipt.status === 'rejected') && (
                <p className="text-sm text-muted">{syncReceipt.status === 'rejected' ? t.profileSyncRejected : t.profileSyncPending}</p>
              )}
          </div>
          {family.enabled && !added && (
            <div className="flex flex-wrap items-center gap-2">
              {storedAppend?.scope === appendScope && !appendExpired && appendMode && !appendBlocked && !intakeClosed &&
                <button type="button" className="reg-btn-soft" disabled={busy || family.pending}
                  onClick={() => openAppend(appendMode)}>
                  {storedAppend.position ? t.continueAppendFor.replace('{position}', String(storedAppend.position)) : t.continueAppend}
                </button>}
              <AddFamily key={resume} family={family} labels={t} closed={intakeClosed} blocked={appendBlocked}
                pendingReason={appendPending} disabled={busy||!family.data}>
                {close => <AppendChoices auth={auth} labels={t} row={row} locale={locale} choose={mode => openAppend(mode, close)}/>}
              </AddFamily>
            </div>
          )}
        </div>
      )}
      {family.enabled&&saved&&!append&&!added&&<>
        {addedMember&&bySubject?.has(addedMember.subjectId)&&
          (addedMember.state==='active'||addedMember.state==='append_pending')&&<p role="status">
            {bySubject.get(addedMember.subjectId)} · {addedMember.state==='append_pending'?t.familyAdd.appendPending:t.familyAdd.added}{' '}
            <button type="button" className="min-h-11 text-primary underline" onClick={()=>{
              const card=document.getElementById('person-'+saved.entryId+'-'+addedMember.subjectId);
              card?.focus({preventScroll:true});
              card?.scrollIntoView?.({block:'start'});
            }}>{t.familyAdd.view}</button>
          </p>}
      </>}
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
      <div className={manageLayout ? 'grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:gap-7' : 'contents'}>
      <div className={manageLayout ? 'min-w-0 space-y-4' : 'contents'}>
      {saved && !append && (
        <section className="space-y-4">
          {!fromInvitation && !added && saved.mode === 'live' && (saved.state === 'confirmed' || saved.state === 'pending') &&
            row.form?.ID !== annualForm && 'studioEnabled' in row && row.studioEnabled === true &&
            <Supplement key={[row.eventId, saved.entryId, saved.entryVersion, resume].join('/')}
              api={api} locale={locale} labels={t} eventId={row.eventId} entryId={saved.entryId}
              name={position => bySubject?.get(participants?.find(p => p.position === position)?.subjectId ?? '')} />}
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
          <div className={'min-w-0 space-y-4 empty:hidden ' + (manageLayout ? 'lg:sticky lg:top-24' : '')}>
          <div hidden={!fromInvitation && !!participants?.length && !bySubject} className="min-w-0 space-y-4 empty:hidden">
          {usesStay && (!fromInvitation || bySubject) && (
            <div id="annual-stay" tabIndex={-1} className="scroll-mt-24 space-y-3">
              {manageLayout&&activeParticipants.some(p=>p.stay)&&<section className="reg-card space-y-2 p-4 sm:p-5">
                <h2 className="flex items-center gap-2 font-bold"><BedDouble size={18} aria-hidden="true"/>{t.party.stay}</h2>
                {activeParticipants.map(p=>p.stay&&<button type="button" key={p.subjectId} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 text-start text-sm"
                  onClick={()=>roomNavigation.show({entryId:saved.entryId,subjectId:p.subjectId,name:bySubject?.get(p.subjectId)??''})}>
                  <span className="font-semibold">{bySubject?.get(p.subjectId)} · {p.position}</span>
                  <span>{t.party[p.stay.choice]} →</span>
                  {p.pendingStay&&<span className="reg-pill reg-pill--warning">{t.party.stayPending} · {t.party[p.pendingStay.choice]}</span>}
                </button>)}
                {stayStatus?.pending&&<p className="reg-callout reg-callout--warning">{t.party.stayPending} · {t.party[stayStatus.pending.choice]}</p>}
                <p className="text-xs text-muted">{t.room.preference}</p>
              </section>}
              {recipient && !joined?.continuing ? <>
                <p role="status" className="reg-callout reg-callout--primary font-semibold">
                  {recipient.position} · {bySubject?.get(recipient.subjectId)} · <span>{t.originalEntry}</span>
                  {joinStatus && <> · <span>{joinStatus}</span></>}
                </p>
                {joined && remaining.length > 0 &&
                  <Button variant="outline" onPress={() => setJoined({...joined, continuing: true})}>
                    {remaining.length === 1 && remaining[0].position ? t.reviewStayFor.replace('{position}', String(remaining[0].position)) : t.room.choose}
                  </Button>}
              </> : <StayRecord locale={locale}
                previousJoin={joined?.continuing && joined.entryId === saved.entryId ? joined : undefined}
                sharedPeople={Object.values(sharedRooms).flatMap(r=>family.data && family.data===r.generation?r.people:[])}
                people={activeParticipants.map(p=>({...p,name:bySubject?.get(p.subjectId)??''}))} integrated={activeParticipants.some(p=>p.position===1 && !!p.stay)}
                key={[resume, saved.entryId, saved.entryVersion, row.stayLocked].join('/')}
                stayChangeUntil={stayDeadlineOf(row)}
                onStatus={setStayStatus}
                receipt={saved}
                eventId={row.eventId}
                multiple={activeParticipants.length > 1}
                ownerName={bySubject?.get(activeParticipants.find(p => p.position === 1)?.subjectId ?? activeParticipants[0]?.subjectId)}
                household={household}
                refresh={result => {setJoined(result); refresh();}}
                personalPending={!!personalPending}
                blocked={!!row.stayLocked || activeParticipants.some((p) => !bySubject?.get(p.subjectId))}
                api={api}
                labels={t}
              />}
            </div>
            )}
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
                              {bySubject?.get(p.subjectId)}{sharing&&' · '+p.position}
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
    </main>
    </FamilyReports>
    </StayInvitationDraft>
    </RoomNavigation>
    </EditScope>
  );
}
