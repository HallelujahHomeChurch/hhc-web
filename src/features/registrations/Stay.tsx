import {useEffect, useState, useRef, useId} from 'react';
import type {
  createRegistrationWindowsClient,
  RegistrationStay,
  RegistrationStayResult,
  FamilyStaySuggestion,
} from '@hallelujahhomechurch/operations-client';
import type {Labels} from './PassportFields';
import {validId} from './annual';

type Props = {eventId: string; api: ReturnType<typeof createRegistrationWindowsClient>['me']; labels: Labels};
type StayStatus = RegistrationStayResult;
export function familyNotice(t: Labels['party'], name?: string, locked = false) {
  const host = name?.trim();
  if (!host) return locked ? t.locked : t.familyLocked;
  return (locked ? t.familyHostLocked : t.familyHost).replaceAll('{name}', () => host);
}
export type Selection = RegistrationStay & {checked?: boolean};
const action = 'min-h-11 font-semibold text-primary underline disabled:opacity-50';
const validCode = /^[A-Z2-7]{16}$/;

export function initialStay(eventId: string): Selection {
  const prefix = '#event-' + eventId + '/';
  const code = location.hash.startsWith(prefix) && location.hash.slice(prefix.length);
  return code ? {choice: 'friends', code: code.slice(0, 17)} : {choice: 'office'};
}
export type Household = {subjectId: string; name: string; required: boolean}[];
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
    : (manual ?? {choice: current?.choice ?? (family?.suggestFamily ? 'family' : 'office')});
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
  if (code && (!checked || !validCode.test(code))) throw Error();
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
}: {
  value: Selection;
  change: (v: Selection) => void;
  names: string[];
  familyUI?: ReturnType<typeof useStaySelection>['familyUI'];
  personal?: boolean;
} & Props) {
  const t = labels.party;
  const radioName = useId();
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
      <div className="grid gap-2 sm:grid-cols-3">
        {(['office', 'family', 'friends'] as const)
          .filter((choice) => !personal || choice !== 'family')
          .map((choice) => (
            <label
              key={choice}
              className="flex min-h-11 gap-2 items-center border border-line rounded-xl px-3 has-checked:border-primary has-checked:bg-primary-soft"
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
        <>
          <div className="grid min-w-0 gap-2 sm:flex sm:items-end sm:gap-3">
            <label className="min-w-0">
              {t.code}
              <input
                autoComplete="off"
                autoCapitalize="characters"
                className="block h-11 min-w-0 w-full rounded-xl border border-line px-3"
                maxLength={16}
                value={value.code ?? ''}
                onChange={(e) => update({choice: 'friends', code: e.target.value.trim().toUpperCase()})}
              />
            </label>
            <button
              type="button"
              className={action}
              disabled={familyUI?.loading || familyUI?.unavailable || loading || !!value.checked}
              onClick={() => void join()}
            >
              {t.join}
            </button>
          </div>
          {error && <p role="alert">{t.invalid}</p>}
          {preview && value.checked && (
            <p role="status">
              {t.group} · {preview.groupId.slice(0, 8)} · {preview.people} {t.count}
            </p>
          )}
          {personal ? (
            <p className="text-sm text-muted">{t.joinFirst}</p>
          ) : (
            <div className="flex flex-wrap gap-4">
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!value.create}
                  onChange={(e) => update({choice: 'friends', ...(e.target.checked ? {create: true} : {})})}
                />
                {t.create}
              </label>
              {(value.code || value.create || error) && (
                <button className={action} type="button" onClick={() => update({choice: 'friends'})}>
                  {t.later}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {value.choice !== 'family' && names.length > 1 && (
        <p className="text-sm text-muted">{names.join('、')}</p>
      )}
    </fieldset>
  );
}

export function StayRecord({
  entryId,
  names,
  household,
  blocked,
  onStatus,
  refresh,
  invite,
  invited,
  ...props
}: Props & {
  entryId: string;
  names: string[];
  household: Household;
  blocked: boolean;
  onStatus: (s: StayStatus | undefined) => void;
  refresh: () => void;
  invite: boolean;
  invited: (v: boolean) => void;
}) {
  const {api, eventId, labels} = props;
  const t = labels.party;
  const [issue] = useState(invite);
  const [edit, setEdit] = useState(() => !!initialStay(eventId).code);
  const [current, setCurrent] = useState<StayStatus>();
  const {
    stay: selection,
    changeStay: change,
    needsSelection,
    familyUI,
    reset,
  } = useStaySelection(
    api,
    eventId,
    !!(edit && current && !current.familyLocked && !current.locked && !blocked),
    household,
    0,
    current,
  );
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    api
      .stay({eventId, entryId, stay: {action: 'status'}}, signal)
      .then(async (result: StayStatus) => {
        if (
          !signal.aborted &&
          issue &&
          !attempt &&
          !result.awaitingHost &&
          !result.familyLocked &&
          result.choice === 'friends' &&
          result.groupId &&
          !result.locked
        ) {
          invited(false);
          result = await api.stay(
            {eventId, entryId, stay: {action: 'invite', revision: result.revision}},
            signal,
          );
        }
        if (!signal.aborted) {
          setCurrent(result);
          onStatus(result);
        }
      })
      .catch(() => {
        if (!signal.aborted) {
          onStatus(undefined);
          setStatus(labels.failed);
        }
      });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [api, eventId, entryId, attempt, labels.failed, issue, invited, onStatus]);
  const unchanged =
    selection.choice === current?.choice &&
    (selection.choice === 'office' ||
      (selection.choice === 'family' &&
        (selection.familySubjects?.length ?? 0) === (current.familySubjects?.length ?? 0) &&
        (selection.familySubjects ?? []).every((id) => current.familySubjects?.includes(id))) ||
      (selection.choice === 'friends' && !selection.create && !selection.code && !current.groupId));
  async function submit(action: 'invite' | 'revoke' | 'change') {
    if (
      !current ||
      request.current ||
      current.familyLocked ||
      current.locked ||
      blocked ||
      (action === 'change' && (unchanged || needsSelection || familyUI.locked))
    )
      return;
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
        setCurrent(result);
        onStatus(result);
        setEdit(false);
        reset();
        setStatus(labels.originalEntry);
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
  async function copy() {
    try {
      const url = new URL(location.pathname, location.origin);
      url.hash = 'event-' + eventId + '/' + current?.code;
      await navigator.clipboard.writeText(url.href);
      setStatus(t.copied);
    } catch {
      setStatus(labels.failed);
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 rounded-xl border border-line p-4 space-y-2">
      {current && (
        <>
          <h3 className="font-semibold">
            {t.group} · {t[current.choice]}{' '}
            {current.groupId && '· ' + current.groupId.slice(0, 8) + ' · ' + current.people + ' ' + t.count}
          </h3>
          {current.awaitingHost && <p role="status">{t.awaitingHost}</p>}
          {current.pending && (
            <p>
              {labels.pending} · {t[current.pending.choice]}
            </p>
          )}
          {current.familyLocked || familyUI.locked ? (
            <label className="flex min-h-11 items-center gap-3">
              <input type="radio" checked readOnly disabled aria-label={t.family} />
              <span>{familyNotice(t, current.familyHostName ?? familyUI.host, current.locked)}</span>
            </label>
          ) : current.locked ? (
            <p>{t.locked}</p>
          ) : blocked ? null : (
            <>
              {!current.awaitingHost && current.choice === 'friends' && current.groupId && (
                <div className="flex flex-wrap items-center gap-x-4">
                  {current.code && (
                    <>
                      <code>{current.code}</code>
                      <button type="button" className={action} onClick={() => void copy()}>
                        {t.copy}
                      </button>
                    </>
                  )}
                  <button type="button" className={action} onClick={() => void submit('invite')}>
                    {t.invite}
                  </button>
                  <button type="button" className={action} onClick={() => void submit('revoke')}>
                    {t.revoke}
                  </button>
                </div>
              )}
              {!current.pending &&
                (edit ? (
                  <>
                    <StayFields
                      {...props}
                      value={selection}
                      change={change}
                      names={names}
                      familyUI={familyUI}
                    />
                    <button
                      type="button"
                      className={action}
                      disabled={unchanged || needsSelection || (!!selection.code && !selection.checked)}
                      onClick={() => void submit('change')}
                    >
                      {t.update}
                    </button>
                  </>
                ) : (
                  <button className={action} type="button" onClick={() => setEdit(true)}>
                    {t.wholeStay}
                  </button>
                ))}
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
