import {useFieldFeedback} from './RegistrationFeedback';
import {BedDouble, Loader2} from 'lucide-react';
import {RoomGroups,type RoomInfo,type RoomPerson} from './PersonalRoom';
import type {Person} from './participantChanges';
import type {Locale} from '@/i18n/locales';
import {SectionDeadline} from './SectionDeadline';
import {Checkbox,Radio,Input} from '@hallelujahhomechurch/ui';
import {RegistrationField,useEditor} from './RegistrationField';
import {createContext, useContext, useEffect, useEffectEvent, useId, useState, useRef} from 'react';
import {ChoiceTiles} from './RegistrationControls';
import type {
  createRegistrationWindowsClient,
  RegistrationStay,
  RegistrationStayResult,
  RegistrationWindowReceipt,
  FamilyStaySuggestion,
} from '@hallelujahhomechurch/operations-client';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';
import type {Labels} from './PassportFields';
import {validId} from './annual';
import {annualStep} from './annualStep';
import {StayInvitation} from './StayInvitation';

type Props = {eventId: string; api: ReturnType<typeof createRegistrationWindowsClient>['me']; labels: Labels};
export function mayLeaveFamily(status?: RegistrationStayResult) {
  return status?.choice === 'family' && status.canLeaveFamily === true && !status.locked && !status.pending;
}
export function waitLabel(labels: Labels, pending: Pick<RegistrationWindowReceipt, 'waitReason'>) {
  const reason = pending.waitReason;
  if (reason === 'host') return labels.party.awaitingHost;
  if (reason === 'self') return labels.room.waitSelf;
  if (reason === 'verifying') return labels.room.verifying;
  return labels.party.stayPending;
}
export type StayJoin = {entryId: string; subjectId: string; groupId: string};
export function canJoinStay(p: Person, previous?: StayJoin) {
  return (!previous || (p.subjectId !== previous.subjectId && p.stay?.groupId !== previous.groupId)) &&
    p.revision && !p.requiresCare && !p.familyLocked &&
    !p.pendingStay && p.ticketChange!=='pending' && p.stay?.canInvite===true &&
    (p.position!==1 || p.stay?.choice!=='family');
}
export function familyNotice(t: Labels['party'], name?: string, locked = false) {
  const host = name?.trim();
  if (!host) return locked ? t.locked : t.familyLocked;
  return (locked ? t.familyHostLocked : t.familyHost).replaceAll('{name}', () => host);
}
export type Selection = RegistrationStay & {checked?: boolean; previewGroupId?: string; keepGroup?: boolean};
const action = 'min-h-11 font-semibold text-primary underline disabled:opacity-50';
const validCode = /^[A-Z2-7]{16}$/;

function groupSummary(t: Labels['party'], count: number) {
  return t.stayGroupSize.replace('{count}', String(count));
}

// An empty string opens manual entry after a reload. The invitation itself
// lives only in the current event's draft, never in persistent storage.
export const StayInvitationDraft = createContext<string | undefined>(undefined);
export type Household = {subjectId: string; name: string; required: boolean; stay?: Pick<RegistrationStayResult, "choice" | "groupId">}[];
async function readFamily(api: Props['api'], eventId: string, signal: AbortSignal) {
  const result = await api.stay({eventId, stay: {action: 'family'}}, signal);
  if (
    typeof result.familyLocked !== 'boolean' ||
    typeof result.suggestFamily !== 'boolean' ||
    !Array.isArray(result.members) ||
    result.members.some((m) => !validId(m.subjectId) || typeof m.available !== 'boolean')
  )
    throw Error();
  return result;
}

export function useStaySelection(
  api: Props['api'],
  eventId: string,
  enabled: boolean,
  household: Household,
  resume: number,
  current?: RegistrationStayResult,
  adultApplicant = false,
) {
  const code = useContext(StayInvitationDraft);
  const [manual, changeStay] = useState<Selection | undefined>(() =>
    code === undefined ? undefined : {choice: 'friends', code});
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [attempt, retry] = useState(0);
  const key = [eventId, resume, attempt, current?.revision].join('/');
  const [snapshot, setSnapshot] = useState<{key: string; result?: FamilyStaySuggestion}>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const result = await annualStep(signal, step => readFamily(api, eventId, step));
      if (!signal.aborted) setSnapshot({key, result});
    }
    load().catch(() => {
      if (!signal.aborted) setSnapshot({key});
    });
    return () => controller.abort();
  }, [enabled, api, eventId, key]);
  const family = enabled && snapshot?.key === key ? snapshot.result : undefined;
  const inherited = !!(family?.familyLocked || current?.familyLocked);
  const canLeave = current ? mayLeaveFamily(current) :
    inherited && adultApplicant && family?.canLeaveFamily === true;
  const familyOnly = current?.choice === 'family' && !canLeave;
  const locked = inherited && !canLeave;
  // An invitation URL or an older draft cannot opt somebody out. Only an
  // explicit choice made with the current permission can override inheritance.
  const selectedStay: Selection = (inherited || current?.choice==='family') && !(canLeave && manual?.leaveFamily)
    ? {choice: 'family'}
    : (manual ?? {
        choice: current?.choice ?? (family?.suggestFamily ? 'family' : 'office'),
        keepGroup: current?.choice === 'friends' && !!current.groupId,
      });
  const relatives = [
    ...household.map((p) => ({
      ...p,
      available: true,
      selected: current?.familySubjects?.includes(p.subjectId),
    })),
    ...(family?.members ?? [])
      .filter((p) => !household.some((h) => h.subjectId === p.subjectId))
      .map((p) => ({
        ...p,
        required: false,
        selected:
          current?.familySubjects?.includes(p.subjectId) ??
          (current?.choice === 'family' || (!current && family?.suggestFamily) ? p.selected : undefined),
      })),
  ].map((p) => ({
    ...p,
    checked: p.available && (p.required || locked || (overrides[p.subjectId] ?? p.selected ?? true)),
  }));
  const stay: Selection =
    selectedStay.choice === 'family' && !inherited
      ? {...selectedStay, familySubjects: relatives.filter((p) => p.checked).map((p) => p.subjectId)}
      : selectedStay;
  return {
    stay,
    changeStay,
    edited: !locked && (!!manual || Object.keys(overrides).length > 0),
    // On a failed look-up, only an explicit office choice may proceed. The
    // service still verifies that no inherited or locked stay is overridden.
    needsSelection: enabled && !family && !(snapshot?.key===key && !locked && manual?.choice==='office'),
    reset: () => {
      changeStay(undefined);
      setOverrides({});
    },
    familyUI: {
      locked, inherited, canLeave, familyOnly,
      async changedBeforeSubmit(signal: AbortSignal) {
        // A relative may have included this applicant while the form was open.
        const latest: FamilyStaySuggestion | undefined = await readFamily(api, eventId, signal).catch(() => undefined);
        signal.throwIfAborted();
        if (!latest) return false; // Preserve the server-verified fallback on a directory outage.
        const changed = latest.familyLocked !== inherited ||
          (!current && !manual && !Object.keys(overrides).length && !!family &&
            (latest.suggestFamily !== family.suggestFamily || latest.suggestFamily && latest.members.find(p=>p.selected)?.subjectId!==family.members.find(p=>p.selected)?.subjectId)) ||
          (inherited && (latest.familyHostName !== family?.familyHostName ||
            latest.canLeaveFamily !== family?.canLeaveFamily)) ||
          stay.familySubjects?.some(id => !household.some(p => p.subjectId === id) &&
            !latest.members.some(m => m.subjectId === id && m.available));
        if (changed) setSnapshot({key, result: latest});
        return changed;
      },
      host: family?.familyHostName ?? current?.familyHostName,
      relatives,
      toggle: (subject: string, checked: boolean) => setOverrides((old) => ({...old, [subject]: checked})),
      officeSelected:manual?.choice==='office',
      unavailable: enabled && snapshot?.key === key && !family,
      loading: enabled && snapshot?.key !== key,
      retry: () => retry((n) => n + 1),
    },
  };
}
export function stayRequest({choice, code, create, checked, familySubjects, previewRevision, leaveFamily}: Selection) {
  if (code !== undefined && (choice !== 'friends' || !checked || !validCode.test(code) || !validId(previewRevision))) throw Error();
  if (leaveFamily && choice === 'family') throw Error();
  return {
    choice,
    ...(leaveFamily ? {leaveFamily} : {}),
    ...(code ? {code,previewRevision} : {}),
    ...(create ? {create} : {}),
    ...(choice === 'family' && familySubjects ? {familySubjects} : {}),
  };
}
export function StayFields({
  signupDeadline,
  eventId,
  api,
  labels,
  value,
  change,
  names,
  familyUI,
  currentGroup,
  personal = false,
  canReturn = false,
  separateFamily = false,
  codeOnly = false,
  previewStatus,
  flexible = false,
  inline = false,
  confirmed = false,
}: {
  signupDeadline?: React.ReactNode;
  value: Selection;
  change: (v: Selection) => void;
  names: string[];
  familyUI?: ReturnType<typeof useStaySelection>['familyUI'];
  currentGroup?: string;
  personal?: boolean;
  canReturn?: boolean;
  separateFamily?: boolean;
  codeOnly?: boolean;
  previewStatus?: string;
  flexible?:boolean;
  inline?:boolean;
  confirmed?: boolean;
} & Props) {
  const t = labels.party;
  const invitation = useContext(StayInvitationDraft);
  const familyInvitation = invitation !== undefined && familyUI?.canLeave && value.choice==='family';
  const flexibleFriends = !personal || flexible;
  const friendOptions = [
    ...(currentGroup ? [{id: 'keep', label: labels.retainStay}] : []),
    ...(flexibleFriends ? (['create', 'haveCode', 'later'] as const).map(id => ({id, label: t[id]}))
      : currentGroup ? [{id: 'switch', label: labels.switchStay}] : []),
  ];
  const friendChoice = value.keepGroup ? 'keep' : !flexibleFriends ? 'switch'
    : value.create ? 'create' : value.code !== undefined ? 'haveCode' : 'later';
  const [preview, setPreview] = useState<{groupId: string; people: number}>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const update = (next: Selection) => {
    pending.current?.abort();
    pending.current=null;
    setPreview(undefined);
    setError(false);
    setLoading(false);
    change(familyUI?.canLeave && next.choice !== 'family' ? {...next,leaveFamily:true} : next);
  };
  async function join() {
    const code = value.code;
    if (pending.current) return;
    if (!code || !validCode.test(code)) {
      setError(true);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const result = await annualStep(controller.signal, step => api.stay({eventId, stay: {action: 'preview', code}}, step));
      if (!validId(result.groupId) || !Number.isInteger(result.people) || result.people < 0 ||
          !validId(result.previewRevision)) throw Error();
      if (controller.signal.aborted) return;
      setPreview(result);
      setError(false);
      change({choice: 'friends', code, checked: true, previewGroupId: result.groupId,
        previewRevision:result.previewRevision, ...(familyUI?.canLeave && {leaveFamily:true})});
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (pending.current===controller) pending.current=null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const showCode = value.choice === 'friends' && ((personal && !flexible && !value.keepGroup) || value.code !== undefined);
  const codeFeedback = useFieldFeedback(showCode && !validCode.test(value.code ?? ''), !!value.code, loading);
  const errorId = useId();
  const familyStatusId = useId();
  const familyStatus = familyUI?.loading ? (
    <p id={familyStatusId} role="status">{labels.loading}</p>
  ) : familyUI?.unavailable ? (
    <p id={familyStatusId} role="alert" className="reg-callout reg-callout--warning">
      {t.familyUnavailable}{' '}
      <button type="button" className={action} onClick={familyUI.retry}>
        {labels.retry}
      </button>
    </p>
  ) : null;
  const codeError = !familyStatus && (error || codeFeedback.show);
  return (
    <fieldset disabled={familyUI?.locked} className="@container min-w-0 space-y-3">
      <legend className={inline?"sr-only":"pb-2 text-lg font-bold"}><BedDouble aria-hidden="true" size={19} className="me-2 inline text-primary" />{t.stay}</legend>
      {!familyUI?.locked && !familyUI?.loading && !familyUI?.unavailable && signupDeadline}
      {!showCode && familyStatus}
      {!codeOnly && <ChoiceTiles roomOptions required={false} value={(separateFamily && value.choice==='family' && !value.previewGroupId) || familyUI?.loading || (familyUI?.unavailable&&!familyUI.officeSelected) ? undefined : value.choice}
        items={(['office', 'family', 'friends'] as const).filter(id => !personal || canReturn || id !== 'family').map(id => ({id, label: t[id],disabled:(familyUI?.unavailable&&id!=='office') || (familyUI?.familyOnly&&id!=='family')}))}
        change={id => {
          const choice = id as Selection['choice'];
          update(familyInvitation && choice==='friends' ? {choice,code:invitation} :
            {choice, keepGroup: choice === 'friends' && !!currentGroup});
        }} />}
      {familyInvitation && !codeOnly && <button type="button" className="reg-btn-outline min-h-11"
        onClick={()=>update({choice:'friends',code:invitation})}>
        {familyUI.relatives.some(p=>p.required) ? labels.room.useInviteWithChildren : labels.room.useInvite}
      </button>}
      {familyUI?.familyOnly && !familyUI.inherited && <p className="text-sm text-muted">{labels.room.stayWithFamily}</p>}
      {value.leaveFamily && <p className="reg-callout reg-callout--warning">{labels.room.leave}</p>}
      {familyUI?.inherited && value.choice==='family' ? (
        <><p>{familyUI.canLeave ? labels.room.inherited : familyNotice(t, familyUI.host)}</p>
        <p className="text-sm text-muted">{labels.room.names}</p></>
      ) : (
        value.choice === 'family' &&
        familyUI &&
        !familyUI.loading &&
        !familyUI.unavailable && (
          <fieldset className="min-w-0 wrap-anywhere">
            <legend className="font-semibold">{t.familyList}</legend>
            {familyUI.relatives.map((member, i) => (
              <label key={member.subjectId} className="flex min-h-11 items-center gap-3">
                <Checkbox
                  className="size-5 shrink-0 accent-primary-solid"
                  checked={member.checked}
                  disabled={member.required || !member.available}
                  onChange={(e) => familyUI.toggle(member.subjectId, e.target.checked)}
                />
                {member.name || t.familyMember + ' ' + (i + 1)}
                {!member.available && ' · ' + t.unavailableMember}
              </label>
            ))}
            <p className="text-sm text-muted">{t.familyHint}</p>
            <p className="text-sm text-muted">{labels.room.names}</p>
          </fieldset>
        )
      )}
      {value.choice === 'friends' && (
        <div className="space-y-3 border-s-2 border-line ps-3 sm:ps-4">
          {flexibleFriends && <p className="text-sm text-muted">{t.friendsHint}</p>}
          {!codeOnly && friendOptions.length > 0 && <fieldset className="min-w-0">
            <legend className="sr-only">{t.friends}</legend>
            <ChoiceTiles roomOptions required={false} value={friendChoice} items={friendOptions}
              change={id => update({
                choice: 'friends',
                ...(id === 'keep' ? {keepGroup: true} : id === 'create' ? {create: true}
                  : id === 'switch' || id === 'haveCode' ? {code: ''} : {}),
              })} />
          </fieldset>}
          {flexibleFriends && value.create && <p className="text-sm text-muted">{confirmed ? t.createAfterApproval : t.createHint}</p>}
          {showCode && (
            <>
              <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-1">
                <label className="min-w-0">
                  {t.code}
                  <Input
                    autoComplete="off"
                    {...codeFeedback.props}
                    aria-invalid={codeError}
                    aria-describedby={familyStatus ? familyStatusId : codeError ? errorId : undefined}
                    autoCapitalize="characters"
                    spellCheck={false}
                    dir="ltr"
                    className="block h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 font-mono text-base"
                    value={value.code ?? ''}
                    onChange={(e) => update({choice: 'friends', code: e.target.value.trim().toUpperCase()})}
                  />
                </label>
                <button
                  type="button"
                  className={action + ' inline-flex items-center gap-1.5'}
                  disabled={familyUI?.loading || familyUI?.unavailable || loading || !!value.checked || !value.code}
                  onClick={() => void join()}
                >
                  {loading ? (
                    <>
                      <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                      {labels.loading}
                    </>
                  ) : (
                    t.join
                  )}
                </button>
              </div>
              {familyStatus}
              {codeError && <p id={errorId} role="alert" className="text-sm text-danger">{validCode.test(value.code ?? '') ? t.invalid : labels.validation.code}</p>}
              {preview && value.checked ? (
                <p role="status">{groupSummary(t, preview.people)} · <span>{previewStatus ?? (personal || confirmed ? t.requestHint : t.joinHint)}</span></p>
              ) : !familyStatus && !codeError && <p className="text-sm text-muted">{t.joinFirst}</p>}
            </>
          )}
        </div>
      )}
      {value.choice !== 'family' && names.length > 1 && (
        <p className="text-sm text-muted">{t.affected} · {names.join('、')}</p>
      )}
    </fieldset>
  );
}

export function StayRecord({
  locale,
  receipt,
  multiple,
  ownerName,
  household,
  blocked: restricted,
  stayChangeUntil,
  integrated=false,
  people=[],
  sharedPeople=[], sharedReady=true, sharedFailed=false, retryShared, familyGeneration, familyReading=false,
  personalPending = false,
  previousJoin,
  onStatus,
  refresh,
  ...props
}: Props & {
  locale: Locale;
  receipt: RegistrationWindowReceipt;
  multiple: boolean;
  ownerName?: string;
  household: Household;
  blocked: boolean;
  stayChangeUntil?: string;
  integrated?:boolean;
  familyGeneration?:object; familyReading?:boolean;
  sharedPeople?:RoomPerson[]; sharedReady?:boolean; sharedFailed?:boolean; retryShared?:()=>void;
  people?:(Person & Pick<RoomPerson,'name'|'kind'>)[];
  personalPending?: boolean;
  previousJoin?: StayJoin;
  onStatus: (s: RegistrationStayResult | undefined) => void;
  refresh: (joined?: StayJoin, wholeJoin?:true) => void;
}) {
  const {api, eventId, labels} = props;
  const {entryId} = receipt;
  const t = labels.party;
  const invitation = useContext(StayInvitationDraft);
  const [joining,selectJoining]=useState('');
  const [current, setCurrent] = useState<RegistrationStayResult>();
  const [exitRevision, chooseExit] = useState<string>();
  // Joining as the primary applicant with dependent children is a whole-entry change.
  // Never convert the invitation link itself into a decision to leave.
  const applicant=people.find(p=>p.position===1 && p.state==='active' && p.name && !p.requiresCare &&
    !p.agentVersion && !p.pendingStay && p.ticketChange!=='pending');
  const canUseFamilyInvite = invitation!==undefined && !previousJoin && !!applicant && mayLeaveFamily(current);
  const leavingByInvite = canUseFamilyInvite && !!exitRevision && exitRevision===current?.revision;
  const picking = invitation !== undefined && !leavingByInvite &&
    (canUseFamilyInvite || !!previousJoin || multiple || people.some(p => (p.position ?? 0) > 1));
  const candidates = people.filter(p => p.name && !(p.position===1 && current?.choice==='family') && canJoinStay(p, previousJoin));
  const target=candidates.length===1?candidates[0]:candidates.find(p=>p.subjectId+'/'+p.revision===joining);
  const selectionKey=target?target.subjectId+'/'+target.revision:'';
  const [previewFor,markPreview]=useState('');
  const [edit, setEdit] = useState(invitation !== undefined);
  const [roomRead,setRoomRead] = useState<{receipt: RegistrationWindowReceipt; familyGeneration?:object}>();
  const until = stayDeadlineOf(current) ?? stayChangeUntil;
  const closed = useStayDeadline(until);
  const blocked = restricted || closed;
  const familyBlocked = !!current?.familyLocked && (invitation!==undefined ?
    !canUseFamilyInvite : !mayLeaveFamily(current));
  const editing = edit && !!current && !current.locked && !familyBlocked && !current.pending && !blocked && !personalPending;
  const {
    stay: selection,
    changeStay: change,
    needsSelection,
    familyUI,
    reset,
  } = useStaySelection(
    api,
    eventId,
    editing && !picking,
    household,
    0,
    picking ? undefined : current,
  );
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<'invite' | 'revoke' | 'change'>();
  const request = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const uncertain = useRef<{selection: Selection; revision: string; subjectId?: string} | undefined>(undefined);
  const [attempt, retry] = useState(0);
  const deferRead = useEffectEvent(() => editing || !!request.current);
  const refreshReceipt = useEffectEvent(refresh);
  useEffect(() => () => request.current?.abort(), []);
  // Each successful directory refresh returns a new receipt, even if only the
  // stay changed on another device. A stale read must never overwrite a write.
  useEffect(() => {
    if (familyReading || deferRead()) return;
    const controller = new AbortController();
    reading.current = controller;
    const {signal} = controller;
    const check = uncertain.current;
    annualStep(signal, step => Promise.all([
      api.stay({eventId, entryId, stay: {action: 'status'}}, step),
      check?.subjectId ? api.query({}, step) : undefined,
    ])).then(([result, directory]) => {
        if (!signal.aborted) {
          if (check) {
            const member = directory?.rows.find(row => row.eventId === eventId && row.receipt?.entryId === entryId)
              ?.participants?.find(p => p.subjectId === check.subjectId && p.state === 'active');
            const revision = check.subjectId ? member?.revision : result.revision;
            const room = check.subjectId ? member?.pendingStay ?? member?.stay : result.pending ?? result;
            if (!validId(revision) || !room) throw Error();
            uncertain.current = undefined;
            const matched = revision !== check.revision && sameStay(check.selection, room);
            setStatus(revision === check.revision ? labels.saveNotSent : matched ? labels.originalEntry : t.reconnect);
            if (matched && !check.subjectId && check.selection.code) refreshReceipt(undefined,true);
            else refreshReceipt(matched && check.subjectId && check.selection.previewGroupId
              ? {entryId, subjectId: check.subjectId, groupId: check.selection.previewGroupId} : undefined);
          }
          setRoomRead({receipt,familyGeneration});
          setCurrent(result);
          onStatus(result);
          const issued = !!result.code || result.inviteUnavailable === true;
          setStatus((text) => text === labels.failed || (text === t.revoked && issued) ? '' : text);
        }
      })
      .catch(() => {
        if (!signal.aborted) {
          setCurrent(undefined);
          onStatus(undefined);
          setStatus(check ? labels.saveUnconfirmed : labels.failed);
        }
      });
    return () => controller.abort();
  }, [api, eventId, entryId, receipt, familyGeneration, familyReading, attempt, labels.failed, labels.saveNotSent, labels.saveUnconfirmed,
    labels.originalEntry, t.reconnect, t.revoked, onStatus]);
  const room: RoomInfo | undefined = picking ? target?.stay : current;
  const same = sameStay(selection, room);
  const changedInvite = previousJoin && selection.checked && previewFor === selectionKey &&
    selection.previewGroupId !== previousJoin.groupId;
  const previewStatus = changedInvite ? labels.stayInviteChanged : same && selection.checked
    ? room?.awaitingHost ? t.awaitingHost : room?.effective === false || receipt.state === 'pending' ? t.stayPending : t.alreadyJoined
    : undefined;
  const unchanged = changedInvite || same || (picking && (!target || previewFor !== selectionKey || !selection.checked));
  const needsCode = selection.code !== undefined && !selection.checked;
  async function submit(action: 'invite' | 'revoke' | 'change') {
    if (
      document.hidden ||
      !current ||
      request.current ||
      familyBlocked ||
      (selection.leaveFamily && (picking || (invitation!==undefined && !leavingByInvite))) ||
      (action==='change' && !picking && current.choice==='family' && selection.choice!=='family' &&
        (!selection.leaveFamily || !mayLeaveFamily(current))) ||
      current.locked ||
      blocked ||
      personalPending ||
      (action === 'change' && (unchanged || needsCode || needsSelection || familyUI.locked))
    )
      return;
    reading.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setBusyAction(action);
    setStatus('');
    try {
      if(picking && action==='change'){
        if(!target?.revision || selection.choice!=='friends' || !selection.code || !selection.checked || !selection.previewGroupId)throw Error();
        const {subjectId, revision} = target;
        await annualStep(controller.signal, step => api.person({
          eventId, entryId, person: {action:'stay', subjectId, revision, ...stayRequest(selection)},
        }, step));
        if (!controller.signal.aborted) {
          setEdit(false);
          setStatus(labels.originalEntry);
          refresh({entryId, subjectId, groupId: selection.previewGroupId});
        }
        return;
      }
      const {revision} = current;
      const stay =
        action === 'change' ? ({action, revision, ...stayRequest(selection)} as const) : {action, revision};
      const result = await annualStep(controller.signal, step => api.stay({eventId, entryId, stay}, step));
      if (!validId(result.revision) || result.revision === revision) throw Error();
      if (!controller.signal.aborted) {
        // Invitation writes leave the pending arrangement alone. Older responses
        // only return the pending choice and group, without its status hints.
        const keepHints =
          action !== 'change' && current.pending && result.pending &&
          current.pending.choice === result.pending.choice && current.pending.groupId === result.pending.groupId;
        const next = keepHints && result.pending
          ? {...result, pending: {...current.pending, ...result.pending}}
          : result;
        setCurrent(next);
        onStatus(next);
        setEdit(false);
        reset();
        setStatus(action === 'revoke' ? t.revoked : labels.originalEntry);
        if (action === 'change') refresh(undefined,selection.code ? true : undefined);
      }
    } catch {
      if (!controller.signal.aborted) {
        setCurrent(undefined);
        onStatus(undefined);
        if (action === 'change' && selection.choice === 'friends' && (selection.create || selection.checked)) {
          // A shared status cannot verify an individual join. Re-read the same adult on the same receipt.
          uncertain.current = picking && target?.revision
            ? {selection, revision: target.revision, subjectId: target.subjectId}
            : {selection, revision: current.revision};
          setEdit(false);
          markPreview('');
          chooseExit(undefined);
          change({choice: 'friends', code: selection.code});
          retry(n => n + 1);
        } else setStatus(labels.failed);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        setBusyAction(undefined);
      }
    }
  }
  function back() {
    chooseExit(undefined);
    if(picking)markPreview('');
    else reset();
    setEdit(false);
    // An edit can span multiple refreshes. Do not display the previous code
    // again until the server confirms it is still active.
    setCurrent(undefined);
    retry((n) => n + 1);
  }
  const {trigger:editorTrigger,back:closeEditor,start:startEditor,change:editorChange} = useEditor(editing,busy,t.discard,back);
  const restoreFocus = useRef(false);
  function leaveEditor() {
    restoreFocus.current = closeEditor();
  }
  useEffect(() => {
    if (!restoreFocus.current || editing || !current) return;
    restoreFocus.current = false;
    editorTrigger.current?.focus();
  }, [current, editing, editorTrigger]);
  function open(next?: Selection) {
    if (!startEditor()) return;
    reading.current?.abort();
    setStatus('');
    if(!picking)reset();
    if (next) change(next);
    setEdit(true);
  }
  if(integrated && invitation===undefined && current){
    if (roomRead?.receipt!==receipt || roomRead.familyGeneration!==familyGeneration)
      return <p role="status">{labels.loading}</p>;
    return <>
      {current.familyLocked && !mayLeaveFamily(current) && <label className="flex items-center gap-2">
        <Radio checked readOnly disabled aria-label={t.family}/>
        {familyNotice(t,current.familyHostName,current.locked)}
      </label>}
      {personalPending && current.code && !current.locked && !blocked &&
        <StayInvitation current={current} labels={labels} eventId={eventId}/>}
      {sharedFailed ? <p role="alert">{labels.failed} <button type="button" className={action} onClick={retryShared}>{labels.retry}</button></p> :
        !sharedReady ? <p role="status">{labels.loading}</p> :
        <RoomGroups primary={current} retry={()=>{refresh();retryShared?.()}} people={[...people.map(({name,kind,stay,subjectId,position}) => ({name,kind,stay,entryId,subjectId,position})),...sharedPeople]} labels={labels}/>}
    </>;
  }
  const invalid = current && 'invitationInvalid' in current && current.invitationInvalid === true;
  const deadline = current && (closed || (!blocked && !current.locked && !familyBlocked &&
    !familyUI.locked && !current.pending && !personalPending)) && (
    <SectionDeadline labels={labels} locale={locale} until={until} label={labels.stayCutoff} closedLabel={labels.stayClosed} />
  );
  return (
    <fieldset disabled={busy} onChangeCapture={editorChange} className="reg-card min-w-0 w-full space-y-3 p-4 sm:p-5">
      {(integrated || picking) && <h3 className="text-lg font-bold">{multiple && !picking ? t.sharedStay : t.stay}</h3>}
      {!current && !status && <p role="status">{labels.loading}</p>}
      {current && (
        <>
          {picking ? deadline : integrated ? (
            <>{deadline}<p>{t[current.choice]}</p></>
          ) : (
            <RegistrationField label={multiple ? t.sharedStay : t.stay} name={ownerName}
              action={t.edit} trigger={editorTrigger} expanded={editing}
              open={!familyBlocked && !familyUI.locked && !current.locked && !blocked &&
                !current.pending && !personalPending ? () => editing ? leaveEditor() : open() : undefined}>
              {deadline}
              {t[current.choice]}
            </RegistrationField>
          )}
          {!picking && current.groupId && <p className="text-sm text-muted">{groupSummary(t, current.people)}</p>}
          {!picking && current.awaitingHost && <p role="status">{invalid ? t.invitationInvalid : t.awaitingHost}</p>}
          {picking && personalPending && people.map(p => p.pendingStay && (
            <p key={p.subjectId} role="status">{p.position} · {p.name} · {waitLabel(labels,p.pendingStay)} · {t[p.pendingStay.choice]}</p>
          ))}
          {current.pending && (
            <p role="status">
              {waitLabel(labels,current.pending)} · {t[current.pending.choice]}
              {'invitationInvalid' in current.pending && current.pending.invitationInvalid === true && (
                <span className="block">{t.pendingInvalid}</span>
              )}
              {'create' in current.pending && current.pending.create === true && ' · ' + t.createAfterApproval}
            </p>
          )}
          {familyBlocked || familyUI.locked ? (
            <label className="flex min-h-11 items-center gap-3">
              <Radio checked readOnly disabled aria-label={t.family} />
              <span>{familyNotice(t, current.familyHostName ?? familyUI.host, current.locked)}</span>
            </label>
          ) : current.locked ? (
            <p>{t.locked}</p>
          ) : blocked ? null : editing ? (
            <>
              {!picking&&<p className="font-semibold">{[ownerName, multiple ? t.sharedStay : t.stay].filter(Boolean).join(' · ')}</p>}
              {picking && canUseFamilyInvite && <button type="button" className="reg-btn-outline min-h-11" onClick={()=>{
                markPreview('');
                chooseExit(current.revision);
                change({choice:'friends',code:invitation,leaveFamily:true});
              }}>{people.some(p=>p.requiresCare) ? labels.room.useInviteWithChildren : labels.room.useInvite}</button>}
              {picking&&target&&candidates.length===1&&<p className="font-semibold">{target.position} · {target.name}
                {target.position===1&&people.some(m=>m.requiresCare)&&' · '+t.childStay+' '+people.filter(m=>m.requiresCare).map(m=>m.name).join('、')}
              </p>}
              {picking && candidates.length!==1 && (!canUseFamilyInvite || candidates.length>0) && <fieldset className="space-y-1">
                <legend>{labels.room.choose}</legend>
                {candidates.map(p=><label key={p.subjectId} className="flex min-h-11 gap-2 items-center">
                  <Radio checked={target===p} onChange={()=>{selectJoining(p.subjectId+'/'+p.revision);markPreview('');change({choice:'friends',code:selection.code??invitation})}}/>
                  {p.position} · {p.name}
                  {p.position===1 && people.some(m=>m.requiresCare) && ' · '+t.childStay+' '+people.filter(m=>m.requiresCare).map(m=>m.name).join('、')}
                </label>)}
                {!candidates.length && <p>{t.locked}</p>}
              </fieldset>}
              {(!picking || target) && <StayFields key={selectionKey} personal={picking} codeOnly={picking || leavingByInvite} currentGroup={!picking && current.choice === 'friends' ? current.groupId : undefined}
                {...props}
                previewStatus={previewStatus}
                value={picking&&previewFor!==selectionKey?{...selection,checked:false}:selection}
                change={value=>{if(picking)markPreview(value.checked?selectionKey:'');change(value);}}
                names={[]}
                familyUI={familyUI}
                confirmed={receipt.state === 'confirmed'}
              />}
              {leavingByInvite && people.some(p=>p.requiresCare) && <p>{t.childStay} {people.filter(p=>p.requiresCare).map(p=>p.name).join('、')}</p>}
              {!picking && !leavingByInvite && multiple && selection.choice !== 'family' && (
                <div className="text-sm text-muted">
                  <p>{t.sharedChange}</p>
                  <ul>{household.map(({subjectId,name,required,stay})=>(
                    <li key={subjectId}>{name}
                      {stay && ' · ' + t[stay.choice]}
                      {required && ' · ' + t.childStay}
                    </li>
                  ))}</ul>
                </div>
              )}
              {room?.groupId && room.choice === 'friends' && !unchanged && !room.invitationInvalid && (
                <p className="text-sm text-muted">{t.moveWarning}</p>
              )}
              <div className="reg-action-pair">
                <button type="button" className="reg-btn-outline min-h-11 justify-center text-sm" onClick={leaveEditor}>
                  {t.back}
                </button>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-primary-solid px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                  disabled={unchanged || needsSelection || needsCode}
                  onClick={() => void submit('change')}
                >
                  {busy && busyAction === 'change' ? (
                    <>
                      <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                      {labels.submittingRequest}
                    </>
                  ) : (
                    t.requestStay
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              {(integrated||picking)&&invitation!==undefined&&(!picking||canUseFamilyInvite||candidates.length>0)&&!current.pending&&!personalPending&&status!==labels.originalEntry&&
                <button className={action} ref={editorTrigger} type="button" onClick={()=>open()}>{t.edit} · {t.stay}</button>}
              {!picking && !current.awaitingHost && current.choice === 'friends' && current.groupId && (
                <StayInvitation
                  key={current.revision + '/' + personalPending}
                  eventId={eventId}
                  current={current}
                  labels={labels}
                  busyAction={busy ? busyAction : undefined}
                  submit={personalPending ? undefined : submit}
                />
              )}
              {!picking && !current.pending && !personalPending && (
                <div className="flex flex-wrap gap-x-5">
                  {(!current.groupId || invalid) && (
                    <>
                      <button type="button" className={action} onClick={() => open({choice: 'friends', create: true})}>
                        {t.inviteRoommate}
                      </button>
                      <button type="button" className={action} onClick={() => open({choice: 'friends', code: ''})}>
                        {t.enterCode}
                      </button>
                    </>
                  )}

                </div>
              )}
            </>
          )}
        </>
      )}
      {status && (
        <p role="status" className={status === labels.failed ? 'reg-callout reg-callout--danger' :
          status === labels.saveUnconfirmed || status === labels.saveNotSent || status === t.reconnect ? 'reg-callout reg-callout--warning' : 'reg-callout reg-callout--primary font-semibold'}>
          {status}{' '}
          {!current && (
            <button
              className={action}
              onClick={() => {
                setStatus('');
                retry((n) => n + 1);
              }}
            >
              {labels.retry}
            </button>
          )}
        </p>
      )}
    </fieldset>
  );
}

export function sameStay(selection: Selection, current?: Pick<RegistrationStayResult, 'choice' | 'familySubjects' | 'groupId'> & Pick<RoomInfo, 'create' | 'invitationInvalid'>) {
  if (selection.choice !== current?.choice) return false;
  if (selection.choice === 'office') return true;
  if (selection.choice === 'family' && selection.previewGroupId) return selection.previewGroupId===current.groupId;
  if (selection.choice === 'family') return (
    (selection.familySubjects?.length ?? 0) === (current.familySubjects?.length ?? 0) &&
    (selection.familySubjects ?? []).every((id) => current.familySubjects?.includes(id))
  );
  // Only pending creations carry an explicit marker. An arbitrary new group may be a join.
  if (selection.create || selection.code !== undefined) {
    if (!validId(current.groupId) || current.invitationInvalid) return false;
    if (selection.create) return current.create === true;
    return !current.create && !!selection.checked && selection.previewGroupId === current.groupId;
  }
  return !current.groupId || !!selection.keepGroup;
}
