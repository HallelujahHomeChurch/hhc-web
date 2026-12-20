import {RegistrationField,useEditor} from './RegistrationField';
import {useEffect, useEffectEvent, useState, useRef, useId} from 'react';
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
import {StayInvitation} from './StayInvitation';

type Props = {eventId: string; api: ReturnType<typeof createRegistrationWindowsClient>['me']; labels: Labels};
type StayStatus = RegistrationStayResult;
export function familyNotice(t: Labels['party'], name?: string, locked = false) {
  const host = name?.trim();
  if (!host) return locked ? t.locked : t.familyLocked;
  return (locked ? t.familyHostLocked : t.familyHost).replaceAll('{name}', () => host);
}
export type Selection = RegistrationStay & {checked?: boolean; keepGroup?: boolean};
const action = 'min-h-11 font-semibold text-primary underline disabled:opacity-50';
const validCode = /^[A-Z2-7]{16}$/;

function groupSummary(t: Labels['party'], id: string, count: number) {
  const people = count ? t.approvedPeople.replace('{count}', String(count)) : t.noApproved;
  return t.groupRef + ' ' + id.slice(0, 8) + ' · ' + people;
}

export function initialStay(eventId: string): Selection {
  const prefix = '#event-' + eventId + '/';
  const code = location.hash.startsWith(prefix) && location.hash.slice(prefix.length);
  return code ? {choice: 'friends', code: code.slice(0, 17)} : {choice: 'office'};
}
export type Household = {subjectId: string; name: string; required: boolean; stay?: Pick<RegistrationStayResult, "choice" | "groupId">}[];
export function useStaySelection(
  api: Props['api'],
  eventId: string,
  enabled: boolean,
  household: Household,
  resume: number,
  current?: StayStatus,
) {
  const [manual, changeStay] = useState<Selection | undefined>(() => {
    const invite = initialStay(eventId);
    return invite.code ? invite : undefined;
  });
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [attempt, retry] = useState(0);
  const key = [eventId, resume, attempt, current?.revision].join('/');
  const [snapshot, setSnapshot] = useState<{key: string; result?: FamilyStaySuggestion}>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const result = await api.stay({eventId, stay: {action: 'family'}}, signal);
      if (
        typeof result.familyLocked !== 'boolean' ||
        typeof result.suggestFamily !== 'boolean' ||
        !Array.isArray(result.members) ||
        result.members.some((m) => !validId(m.subjectId) || typeof m.available !== 'boolean')
      )
        throw Error();
      if (!signal.aborted) setSnapshot({key, result});
    }
    load().catch(() => {
      if (!signal.aborted) setSnapshot({key});
    });
    return () => controller.abort();
  }, [enabled, api, eventId, key]);
  const family = enabled && snapshot?.key === key ? snapshot.result : undefined;
  const locked = !!(family?.familyLocked || current?.familyLocked);
  const selectedStay: Selection = locked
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
          (current?.choice === 'family' ? p.selected : undefined),
      })),
  ].map((p) => ({
    ...p,
    checked: p.available && (p.required || locked || (overrides[p.subjectId] ?? p.selected ?? true)),
  }));
  const stay: Selection =
    selectedStay.choice === 'family' && !locked
      ? {...selectedStay, familySubjects: relatives.filter((p) => p.checked).map((p) => p.subjectId)}
      : selectedStay;
  return {
    stay,
    changeStay,
    needsSelection: enabled && !family,
    reset: () => {
      changeStay(undefined);
      setOverrides({});
    },
    familyUI: {
      locked,
      host: family?.familyHostName ?? current?.familyHostName,
      relatives,
      toggle: (subject: string, checked: boolean) => setOverrides((old) => ({...old, [subject]: checked})),
      unavailable: enabled && snapshot?.key === key && !family,
      loading: enabled && snapshot?.key !== key,
      retry: () => retry((n) => n + 1),
    },
  };
}
export function stayRequest({choice, code, create, checked, familySubjects}: Selection): RegistrationStay {
  if (code !== undefined && (!checked || !validCode.test(code))) throw Error();
  return {
    choice,
    ...(code ? {code} : {}),
    ...(create ? {create} : {}),
    ...(choice === 'family' && familySubjects ? {familySubjects} : {}),
  };
}
export function StayFields({
  eventId,
  api,
  labels,
  value,
  change,
  names,
  familyUI,
  personal = false,
  confirmed = false,
}: {
  value: Selection;
  change: (v: Selection) => void;
  names: string[];
  familyUI?: ReturnType<typeof useStaySelection>['familyUI'];
  personal?: boolean;
  confirmed?: boolean;
} & Props) {
  const t = labels.party;
  const radioName = useId();
  const selected = value.create ? 'create' : value.code !== undefined ? 'haveCode' : value.keepGroup ? undefined : 'later';
  useEffect(() => {
    // Keep the fragment through sign-in. Once a member sees the invitation,
    // retain the code only in the draft until they explicitly preview it.
    if (
      (familyUI?.locked && initialStay(eventId).code) ||
      (value.code && initialStay(eventId).code === value.code)
    ) {
      history.replaceState(history.state, '', '#event-' + eventId);
    }
  }, [eventId, value.code, familyUI?.locked]);
  const [preview, setPreview] = useState<{groupId: string; people: number}>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const update = (next: Selection) => {
    pending.current?.abort();
    setPreview(undefined);
    setError(false);
    setLoading(false);
    change(next);
  };
  async function join() {
    const code = value.code;
    if (!code || !validCode.test(code)) {
      setError(true);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const result = await api.stay({eventId, stay: {action: 'preview', code}}, controller.signal);
      if (!validId(result.groupId) || !Number.isInteger(result.people) || result.people < 0) throw Error();
      if (controller.signal.aborted) return;
      setPreview(result);
      setError(false);
      change({choice: 'friends', code, checked: true});
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return (
    <fieldset disabled={familyUI?.locked} className="min-w-0 space-y-3">
      <legend className="pb-2 text-lg font-bold">{t.stay}</legend>
      {familyUI?.loading && <p role="status">{labels.loading}</p>}
      {familyUI?.unavailable && (
        <p role="alert">
          {t.familyUnavailable}{' '}
          <button type="button" className={action} onClick={familyUI.retry}>
            {labels.retry}
          </button>
        </p>
      )}
      <div className="grid min-w-0 gap-2 sm:grid-cols-3">
        {(['office', 'family', 'friends'] as const)
          .filter((choice) => !personal || choice !== 'family')
          .map((choice) => (
            <label
              key={choice}
              className="flex min-h-11 min-w-0 gap-2 items-center border border-line rounded-xl px-3 has-checked:border-primary has-checked:bg-primary-soft"
            >
              <input
                type="radio"
                name={radioName}
                checked={!familyUI?.loading && value.choice === choice}
                onChange={() => update({choice})}
              />
              {t[choice]}
            </label>
          ))}
      </div>
      {familyUI?.locked ? (
        <p>{familyNotice(t, familyUI.host)}</p>
      ) : (
        value.choice === 'family' &&
        familyUI &&
        !familyUI.loading &&
        !familyUI.unavailable && (
          <fieldset className="min-w-0 wrap-anywhere">
            <legend className="font-semibold">{t.familyList}</legend>
            {familyUI.relatives.map((member, i) => (
              <label key={member.subjectId} className="flex min-h-11 items-center gap-3">
                <input
                  className="size-5 shrink-0 accent-primary-solid"
                  type="checkbox"
                  checked={member.checked}
                  disabled={member.required || !member.available}
                  onChange={(e) => familyUI.toggle(member.subjectId, e.target.checked)}
                />
                {member.name || t.familyMember + ' ' + (i + 1)}
                {!member.available && ' · ' + t.unavailableMember}
              </label>
            ))}
            <p className="text-sm text-muted">{t.familyHint}</p>
          </fieldset>
        )
      )}
      {value.choice === 'friends' && (
        <div className="space-y-3 border-s-2 border-line ps-3 sm:ps-4">
          {!personal && (
            <>
              <p className="text-sm text-muted">{t.friendsHint}</p>
              <div className="flex flex-wrap gap-x-4">
                {(['create', 'haveCode', 'later'] as const).map((option) => (
                  <label key={option} className="flex min-h-11 min-w-0 items-center gap-2">
                    <input
                      type="radio"
                      className="shrink-0 accent-primary-solid"
                      name={radioName + '-friends'}
                      checked={option === selected}
                      onChange={() => update({
                        choice: 'friends',
                        ...(option === 'create' ? {create: true} : option === 'haveCode' ? {code: ''} : {}),
                      })}
                    />
                    {t[option]}
                  </label>
                ))}
              </div>
              {value.create && <p className="text-sm text-muted">{confirmed ? t.createAfterApproval : t.createHint}</p>}
            </>
          )}
          {(personal || value.code !== undefined) && (
            <>
              <div className="flex min-w-0 flex-wrap items-end gap-x-4 gap-y-1">
                <label className="min-w-0">
                  {t.code}
                  <input
                    autoComplete="off"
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
                  className={action}
                  disabled={familyUI?.loading || familyUI?.unavailable || loading || !!value.checked || !value.code}
                  onClick={() => void join()}
                >
                  {t.join}
                </button>
              </div>
              {error && <p role="alert">{t.invalid}</p>}
              {preview && value.checked ? (
                <p role="status">{groupSummary(t, preview.groupId, preview.people)} · {personal || confirmed ? t.requestHint : t.joinHint}</p>
              ) : <p className="text-sm text-muted">{t.joinFirst}</p>}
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
  receipt,
  multiple,
  ownerName,
  household,
  blocked: restricted,
  stayChangeUntil,
  personalPending = false,
  onStatus,
  refresh,
  ...props
}: Props & {
  receipt: RegistrationWindowReceipt;
  multiple: boolean;
  ownerName?: string;
  household: Household;
  blocked: boolean;
  stayChangeUntil?: string;
  personalPending?: boolean;
  onStatus: (s: StayStatus | undefined) => void;
  refresh: () => void;
}) {
  const {api, eventId, labels} = props;
  const {entryId} = receipt;
  const t = labels.party;
  const [edit, setEdit] = useState(() => !!initialStay(eventId).code);
  const [current, setCurrent] = useState<StayStatus>();
  const until = stayDeadlineOf(current) ?? stayChangeUntil;
  const closed = useStayDeadline(until);
  const blocked = restricted || closed;
  const editing = edit && !!current && !current.locked && !current.familyLocked && !current.pending && !blocked && !personalPending;
  const {
    stay: selection,
    changeStay: change,
    needsSelection,
    familyUI,
    reset,
  } = useStaySelection(
    api,
    eventId,
    editing,
    household,
    0,
    current,
  );
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const [attempt, retry] = useState(0);
  const deferRead = useEffectEvent(() => editing || !!request.current);
  useEffect(() => () => request.current?.abort(), []);
  // Each successful directory refresh returns a new receipt, even if only the
  // stay changed on another device. A stale read must never overwrite a write.
  useEffect(() => {
    if (deferRead()) return;
    const controller = new AbortController();
    reading.current = controller;
    const {signal} = controller;
    api
      .stay({eventId, entryId, stay: {action: 'status'}}, signal)
      .then((result: StayStatus) => {
        if (!signal.aborted) {
          setCurrent(result);
          onStatus(result);
          const issued = !!result.code || ('inviteUnavailable' in result && result.inviteUnavailable === true);
          setStatus((text) => text === labels.failed || (text === t.revoked && issued) ? '' : text);
        }
      })
      .catch(() => {
        if (!signal.aborted) {
          setCurrent(undefined);
          onStatus(undefined);
          setStatus(labels.failed);
        }
      });
    return () => controller.abort();
  }, [api, eventId, entryId, receipt, attempt, labels.failed, t.revoked, onStatus]);
  const unchanged =
    selection.choice === current?.choice &&
    (selection.choice === 'office' ||
      (selection.choice === 'family' &&
        (selection.familySubjects?.length ?? 0) === (current.familySubjects?.length ?? 0) &&
        (selection.familySubjects ?? []).every((id) => current.familySubjects?.includes(id))) ||
      (selection.choice === 'friends' && !selection.create && !selection.code && (!current.groupId || selection.keepGroup)));
  const needsCode = selection.code !== undefined && !selection.checked;
  async function submit(action: 'invite' | 'revoke' | 'change') {
    if (
      document.hidden ||
      !current ||
      request.current ||
      current.familyLocked ||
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
    setStatus('');
    try {
      const {revision} = current;
      const stay =
        action === 'change' ? ({action, revision, ...stayRequest(selection)} as const) : {action, revision};
      const result = await api.stay({eventId, entryId, stay}, controller.signal);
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
        if (action === 'change') refresh();
      }
    } catch {
      if (!controller.signal.aborted) {
        setCurrent(undefined);
        onStatus(undefined);
        setStatus(labels.failed);
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function back() {
    reset();
    setEdit(false);
    // An edit can span multiple refreshes. Do not display the previous code
    // again until the server confirms it is still active.
    setCurrent(undefined);
    retry((n) => n + 1);
  }
  const editor = useEditor(editing,busy,t.discard,back);
  const restoreFocus = useRef(false);
  function leaveEditor() {
    restoreFocus.current = editor.back();
  }
  useEffect(() => {
    if (!restoreFocus.current || editing || !current) return;
    restoreFocus.current = false;
    editor.trigger.current?.focus();
  }, [current, editing, editor.trigger]);
  function open(next?: Selection) {
    if (!editor.start()) return;
    reading.current?.abort();
    setStatus('');
    reset();
    if (next) change(next);
    setEdit(true);
  }
  const invalid = current && 'invitationInvalid' in current && current.invitationInvalid === true;
  return (
    <fieldset disabled={busy} onChangeCapture={editor.change} className="min-w-0 rounded-xl border border-line p-4 space-y-2">
      {!current && !status && <p role="status">{labels.loading}</p>}
      {until && <p role="status" className="text-sm text-muted">{closed ? labels.stayClosed : labels.stayCutoff.replace('{time}', new Date(until).toLocaleString('sv-SE', {timeZone: 'Asia/Taipei'}))}</p>}
      {current && (
        <>
          <RegistrationField label={multiple ? t.sharedStay : t.stay} name={ownerName}
            action={t.edit} trigger={editor.trigger} expanded={editing}
            open={!current.familyLocked && !familyUI.locked && !current.locked && !blocked &&
              !current.pending && !personalPending ? () => editing ? leaveEditor() : open() : undefined}>
            {t[current.choice]}
          </RegistrationField>
          {current.groupId && <p className="text-sm text-muted">{groupSummary(t, current.groupId, current.people)}</p>}
          {current.awaitingHost && <p role="status">{invalid ? t.invitationInvalid : t.awaitingHost}</p>}
          {current.pending && (
            <p role="status">
              {t.stayPending} · {t[current.pending.choice]}
              {'invitationInvalid' in current.pending && current.pending.invitationInvalid === true && (
                <span className="block">{t.pendingInvalid}</span>
              )}
              {'create' in current.pending && current.pending.create === true && ' · ' + t.createAfterApproval}
            </p>
          )}
          {current.familyLocked || familyUI.locked ? (
            <label className="flex min-h-11 items-center gap-3">
              <input type="radio" checked readOnly disabled aria-label={t.family} />
              <span>{familyNotice(t, current.familyHostName ?? familyUI.host, current.locked)}</span>
            </label>
          ) : current.locked ? (
            <p>{t.locked}</p>
          ) : blocked ? null : editing ? (
            <>
              <p className="font-semibold">{[ownerName, multiple ? t.sharedStay : t.stay].filter(Boolean).join(' · ')}</p>
              <StayFields
                {...props}
                value={selection}
                change={change}
                names={[]}
                familyUI={familyUI}
                confirmed={receipt.state === 'confirmed'}
              />
              {multiple && selection.choice !== 'family' && (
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
              {current.groupId && current.choice === 'friends' && !unchanged && !invalid && (
                <p className="text-sm text-muted">{t.moveWarning}</p>
              )}
              <div className="flex flex-wrap gap-x-5">
                <button type="button" className={action} onClick={leaveEditor}>
                  {t.back}
                </button>
                <button
                  type="button"
                  className={action}
                  disabled={unchanged || needsSelection || needsCode}
                  onClick={() => void submit('change')}
                >
                  {t.requestStay}
                </button>
              </div>
            </>
          ) : (
            <>
              {!current.awaitingHost && current.choice === 'friends' && current.groupId && (
                <StayInvitation
                  key={current.revision + '/' + personalPending}
                  eventId={eventId}
                  current={current}
                  labels={labels}
                  submit={personalPending ? undefined : submit}
                />
              )}
              {!current.pending && !personalPending && (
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
        <p role="status">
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

export function PersonalStay({
  name,
  original,
  value,
  change,
  submit,
  close,
  ...props
}: Props & {
  name: string;
  original: RegistrationStay['choice'];
  value: Selection;
  change: (selection: Selection) => void;
  submit: () => void;
  close: () => void;
}) {
  const t = props.labels.party;
  return (
    <div className="space-y-2">
      <p className="font-semibold">{name} · {t.individualStay}</p>
      <StayFields {...props} value={value} change={change} names={[name]} personal />
      <button
        type="button"
        className={action}
        disabled={value.choice === 'office' ? original === 'office' : !value.checked}
        onClick={submit}
      >
        {t.requestStay} · {name}
      </button>
      <button type="button" className={action + ' ml-3'} onClick={close}>
        {t.back}
      </button>
    </div>
  );
}
