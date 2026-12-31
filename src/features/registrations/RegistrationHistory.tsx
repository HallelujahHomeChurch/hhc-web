import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Button, Card} from '@hallelujahhomechurch/ui';
import {Loader2} from 'lucide-react';
import {QRCodeSVG} from 'qrcode.react';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import type {Locale} from '@/i18n/locales';
import {useAccountAuthorization} from '@/components/layout/AccountControl';
import {memberClient} from './memberClient';
import {annualForm, validId} from './annual';
import {registrationMessages, companionMessages} from './historyLabels';
import {RegistrationCompanionPanel} from './RegistrationCompanionPanel';
import {
  participantLabels,
  validCompanions,
  validPreferences,
  windowKind,
  type PreferenceChange,
  type CompanionAction,
  type Entry,
  type MyRegistrationPage,
  type RegistrationCompanions,
  type RegistrationPreferences,
} from './historyChecks';

type Selection = {entry: Entry; subject: string; preferences: RegistrationPreferences};
type CompanionSelection = {entry: Entry; subject: string; group: RegistrationCompanions};
type Action =
  | {entry: Entry; subject: string; companion: CompanionAction; revision?: string}
  | {entry: Entry; subject: string; setting: {action: 'query'} | PreferenceChange; revision?: string}
  | {entry: Entry; subject: string}
  | {entry: Entry; cancel: true};
type Problem = 'invitation' | 'denied' | 'failed' | 'stale' | 'uncertain';
const pageSize = 5;

function problem(error: unknown, writing: boolean): Problem {
  const status = (error as {status?: number} | null)?.status;
  if (status === 401 || status === 403) return 'denied';
  if (status === 409 || status === 412 || status === 410) return 'stale';
  return writing ? 'uncertain' : 'failed';
}

type Props = {
  locale: Locale;
  windows: RegistrationWindowMember[];
  page: number;
  setPage: (page: number) => void;
  loading: string;
  empty?: string;
  refresh: () => void;
};

export default function RegistrationHistory({locale, windows, page, setPage, loading, empty, refresh}: Props) {
  const auth = useAccountAuthorization();
  const operationsApi = useMemo(() => memberClient(auth), [auth]);
  const t = registrationMessages[locale];
  const [data, setData] = useState<MyRegistrationPage>();
  const [asOf, setAsOf] = useState(0);
  useEffect(() => {
    if (!data) return;
    const expires = Math.min(...data.rows.map((row) => Date.parse(row.endsAt)).filter((end) => end > asOf));
    if (!Number.isFinite(expires)) return;
    const timer = window.setTimeout(() => setAsOf(Date.now()), Math.min(2 ** 31 - 1, expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [data, asOf]);
  const [error, setError] = useState<Problem>();
  const [confirm, setConfirm] = useState<Entry>();
  const [pass, setPass] = useState<{subject: string; entry: Entry; code: string}>();
  const [selection, select] = useState<Selection>();
  const [companions, setCompanions] = useState<CompanionSelection>();
  const c = companionMessages[locale];
  useEffect(() => {
    const expiry = companions?.group.expiresAt;
    if (!expiry) return;
    const timer = window.setTimeout(() => setCompanions(undefined), Date.parse(expiry) - Date.now());
    return () => window.clearTimeout(timer);
  }, [companions]);
  const [busy, setBusy] = useState(false);
  const qr = useRef<SVGSVGElement>(null);
  useEffect(() => {
    // Keep the full code clear of the fixed mobile navigation.
    if (pass) {
      qr.current?.focus({preventScroll: true});
      qr.current?.scrollIntoView?.({block: 'center'});
    }
  }, [pass]);

  useEffect(() => {
    if (!pass) return;
    const remaining = Date.parse(pass.entry.endsAt) - Date.now();
    const timer = window.setTimeout(() => setPass(undefined), Math.min(remaining, 5 * 60 * 1000));
    return () => window.clearTimeout(timer);
  }, [pass]);

  const active = useRef<AbortController | null>(null);

  const clear = useCallback(() => {
    active.current?.abort();
    active.current = null;
    select(undefined);
    setCompanions(undefined);
    setData(undefined);
    setError(undefined);
    setPass(undefined);
    setConfirm(undefined);
    setBusy(false);
  }, []);

  const request = useCallback(
    async (action?: Action) => {
      if (active.current || (action && !participantLabels(action.entry))) return;
      if (!action) clear();
      const controller = new AbortController();
      active.current = controller;
      const {signal} = controller;
      const writing =
        !!action &&
        !('setting' in action && action.setting.action === 'query') &&
        !('companion' in action && action.companion.action === 'query');
      const timer = window.setTimeout(() => {
        clear();
        setError(writing ? 'uncertain' : 'failed');
      }, 20000);
      signal.addEventListener('abort', () => window.clearTimeout(timer), {once: true});
      setBusy(true);
      try {
        if (action) {
          const {entry} = action;
          const {eventId, eventVersion, entryId, entryVersion} = entry;
          setPass(undefined);
          select(undefined);
          setConfirm(undefined);
          setCompanions(undefined);
          if ('companion' in action) {
            const {subject, companion, revision} = action;
            const group = await operationsApi.myRegistrationCompanions(
              eventId,
              {
                eventVersion,
                entryId,
                subjectId: subject,
                ...companion,
                ...(revision && {revision}),
              },
              signal,
            );
            if (signal.aborted) return;
            if (!validCompanions(group, companion, revision, entry.endsAt)) throw new Error();
            setCompanions({subject, entry, group});
            return;
          }
          if ('setting' in action) {
            const {subject, setting, revision} = action;
            const preferences = await operationsApi.myRegistrationPreferences(
              eventId,
              {
                eventVersion,
                entryId,
                subjectId: subject,
                ...setting,
                ...(revision && {revision}),
              },
              signal,
            );
            if (signal.aborted) return;
            if (!validPreferences(preferences, setting, revision)) throw Error();
            select({subject, entry, preferences});
            return;
          }
          if ('subject' in action) {
            const {subject} = action;
            const {code} = await operationsApi.issueMyRegistrationPass(
              eventId,
              {eventVersion, entryId, subjectId: subject},
              signal,
            );
            if (!validId(code) || Date.parse(entry.endsAt) <= Date.now()) throw new Error();
            if (!signal.aborted) setPass({subject, entry, code});
            return;
          }
          const result = await operationsApi.requestMyRegistrationCancellation(
            eventId,
            entryId,
            {
              eventVersion,
              entryVersion,
              operationId: crypto.randomUUID(),
            },
            signal,
          );
          if (signal.aborted) return;
          if (
            result.entryId !== entryId ||
            result.state !== 'cancel_pending' ||
            !validId(result.entryVersion) ||
            result.entryVersion === entryVersion ||
            typeof result.full !== 'boolean' ||
            typeof result.late !== 'boolean'
          )
            throw new Error();
          setConfirm(undefined);
          setData(undefined);
          refresh();
        }
        const result = await operationsApi.queryMyRegistrations({page, pageSize}, signal);
        if (signal.aborted) return;
        if (
          !Array.isArray(result.rows) ||
          result.rows.length > pageSize ||
          !Number.isSafeInteger(result.total) ||
          result.total < result.rows.length ||
          typeof result.intakeEnabled !== 'boolean' ||
          result.rows.some(
            (row) =>
              ('mode' in row && row.mode !== 'live') ||
              !['pending', 'confirmed', 'cancel_pending'].includes(row.state) ||
              !Number.isFinite(Date.parse(row.endsAt)) ||
              !Array.isArray(row.subjects) ||
              !row.subjects.length ||
              ![row.eventId, row.entryId, row.eventVersion, row.entryVersion].every(validId) ||
              row.subjects.length > 100 ||
              !row.subjects.every(validId),
          )
        )
          throw new Error();
        result.rows.forEach(windowKind);
        if (page > 1 && result.rows.length === 0) setPage(1);
        else {
          setAsOf(Date.now());
          setData(result);
        }
      } catch (cause) {
        if (signal.aborted) return;
        clear();
        const issue = problem(cause, writing);
        setError(
          issue === 'stale' && action && 'companion' in action && action.companion.action === 'join'
            ? 'invitation'
            : issue,
        );
      } finally {
        window.clearTimeout(timer);
        if (!signal.aborted) {
          active.current = null;
          setBusy(false);
        }
      }
    },
    [clear, operationsApi, page, refresh, setPage],
  );

  useEffect(() => {
    let suspended = true;
    const hide = () => { suspended = true; clear(); };
    const resume = () => {
      if (document.hidden) return hide();
      if (!suspended) return;
      suspended = false;
      void request();
    };
    resume();
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
      clear();
    };
  }, [clear, request]);

  const ordinary = data?.rows.filter((entry) => {
    const candidate = windows.find((w) => w.eventId === entry.eventId);
    return (
      windowKind(entry) !== 'annual' &&
      candidate?.phase !== 'paused' &&
      candidate?.form?.ID !== annualForm &&
      !candidate?.stayEnabled &&
      !(candidate && 'annualConsent' in candidate && candidate.annualConsent)
    );
  });
  const pageable = !!data && (page > 1 || page * pageSize < data.total);
  if (data && !ordinary?.length && !pageable) return empty ? <p role="status">{empty}</p> : null;
  return (
    <section className="space-y-4" data-sentry-block data-sentry-mask>
      <h2 className="text-xl font-bold">{t.title}</h2>
      {error && <p role="alert" className="reg-callout reg-callout--danger">{error === 'invitation' ? c.invalid : t[error]}</p>}
      {!data && !error && <p role="status">{loading}</p>}
      {pageable && !ordinary?.length && <p role="status" className="reg-callout reg-callout--info">{t.emptyPage}</p>}
      {ordinary?.map((entry) => {
        const current = windows.find((w) => w.eventId === entry.eventId);
        const scheduled = windowKind(entry) === 'general' || !!current;
        const preferences = data?.preferencesEnabled === true && !scheduled;
        const labels = participantLabels(entry);
        const eventCode = entry.eventId.slice(0, 8).toUpperCase();
        const entryCode = entry.entryId.slice(0, 8).toUpperCase();
        const selected = selection?.entry === entry ? selection : undefined;
        const prefs = selected?.preferences;
        const change = (setting: PreferenceChange) => {
          if (selected) void request({entry, subject: selected.subject, setting, revision: prefs?.revision});
        };
        const linked = companions?.entry === entry ? companions : undefined;
        const activePass = pass?.entry === entry ? pass : undefined;
        const passTitle =
          labels && activePass ? t.pass + ' · ' + labels[entry.subjects.indexOf(activePass.subject)] : '';
        const canCheckIn =
          entry.state !== 'pending' && Date.parse(entry.endsAt) > asOf;
        return (
          <Card
            key={entry.entryId}
            className="reg-card min-w-0 p-4 sm:p-5 [overflow-wrap:anywhere]"
          >
            <Card.Header>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Card.Title>{current?.title ?? t.event + ' · ' + eventCode}</Card.Title>
                <p
                  role="status"
                  className={
                    'reg-pill ' +
                    (entry.state === 'confirmed'
                      ? 'reg-pill--success'
                      : entry.state === 'cancel_pending'
                        ? 'reg-pill--warning'
                        : 'reg-pill--primary')
                  }
                >
                  {t[entry.state]}
                </p>
              </div>
            </Card.Header>
            <Card.Content className="grid gap-3">
              <p className="reg-code-badge w-fit">
                {t.entry} · {entryCode}
              </p>
              <p className="text-sm text-muted">
                {t.ends} ·{' '}
                <time dateTime={entry.endsAt}>
                  {new Date(entry.endsAt).toLocaleString(locale, {dateStyle: 'medium', timeStyle: 'short'})}
                </time>
              </p>
              {labels &&
                entry.state !== 'pending' &&
                Array.isArray(entry.groups) &&
                entry.groups.map((group) => {
                  const label = labels[entry.subjects.indexOf(group.subjectId)];
                  if (!label) return null;
                  return (
                    <div key={JSON.stringify([label, group.category, group.name, group.details])}>
                      <strong>
                        {label} · {group.category} · {group.name}
                      </strong>
                      {group.details && <p>{group.details}</p>}
                    </div>
                  );
                })}
              {!labels ? (
                <p role="alert" className="reg-callout reg-callout--danger">{t.noLabels}</p>
              ) : confirm === entry ? (
                <div className="grid gap-3">
                  <div role="alert" className="reg-callout reg-callout--warning space-y-1">
                    <p className="font-semibold">{t.confirm}</p>
                    <p>
                      {t.event} · {eventCode}
                    </p>
                    <p>
                      {t.entry} · {entryCode}
                    </p>
                    <p>
                      {t.participants} · {labels.length}
                    </p>
                    <ul className="list-disc ps-5">
                      {labels.map((label) => (
                        <li key={label}>{label}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="grid grid-cols-2 gap-3 border-t border-line pt-3 sm:ms-auto sm:max-w-64">
                    <Button isDisabled={busy} onPress={() => setConfirm(undefined)} variant="outline">
                      {t.back}
                    </Button>
                    <Button variant="danger" isDisabled={busy} onPress={() => void request({entry, cancel: true})}>
                      {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
                      {t.send}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {canCheckIn ? (
                    labels.map((label, i) => (
                      <Button
                        key={label}
                        isDisabled={busy}
                        onPress={() => {
                          setConfirm(undefined);
                          void request({entry, subject: entry.subjects[i]});
                        }}
                      >
                        {t.pass} · {label}
                      </Button>
                    ))
                  ) : (
                    <ul>
                      {labels.map((label) => (
                        <li key={label}>{label}</li>
                      ))}
                    </ul>
                  )}
                  {entry.state === 'confirmed' && current?.receipt?.entryId !== entry.entryId && (
                    <Button
                      variant="secondary"
                      isDisabled={busy}
                      onPress={() => {
                        select(undefined);
                        setPass(undefined);
                        setCompanions(undefined);
                        setConfirm(entry);
                      }}
                    >
                      {t.cancel}
                    </Button>
                  )}
                </div>
              )}
              {labels &&
                (preferences || scheduled) &&
                canCheckIn &&
                confirm !== entry &&
                (linked ? (
                  <RegistrationCompanionPanel
                    familyOnly={scheduled}
                    locale={locale}
                    label={labels[entry.subjects.indexOf(linked.subject)]}
                    group={linked.group}
                    onClose={() => setCompanions(undefined)}
                    onChange={(companion) =>
                      void request({
                        entry,
                        subject: linked.subject,
                        companion,
                        revision: companion.action === 'query' ? undefined : linked.group.revision,
                      })
                    }
                  />
                ) : selected && prefs ? (
                  <div className="grid gap-3">
                    <strong>
                      {t.settings} · {labels[entry.subjects.indexOf(selected.subject)]}
                    </strong>
                    {prefs.travel && (
                      <>
                        <p>
                          {t.current} · {t[prefs.ticket ?? 'none']}
                        </p>
                        {prefs.pending ? (
                          <>
                            <p role="status">
                              {t.pending} · {t[prefs.pending]}
                            </p>
                            <Button
                              variant="secondary"
                              isDisabled={busy}
                              onPress={() => change({action: 'withdraw'})}
                            >
                              {t.withdraw}
                            </Button>
                          </>
                        ) : (
                          <div className="flex flex-wrap gap-3">
                            {prefs.ticket !== 'group' && (
                              <Button
                                isDisabled={busy}
                                onPress={() => change({action: 'ticket', ticket: 'group'})}
                              >
                                {t.requestGroup}
                              </Button>
                            )}
                            {prefs.ticket !== 'self' && (
                              <Button
                                isDisabled={busy}
                                onPress={() => change({action: 'ticket', ticket: 'self'})}
                              >
                                {t.requestSelf}
                              </Button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                    <p>{t.hint}</p>
                    {prefs.latestReminder && (
                      <p role="status">
                        {t.latest} ·{' '}
                        <time dateTime={prefs.latestReminder}>
                          {new Date(prefs.latestReminder).toLocaleString(locale, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </time>
                      </p>
                    )}
                    {prefs.reminders && (prefs.email || prefs.emailAvailable) && (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => change({action: 'reminders', allow: true, email: !prefs.email})}
                      >
                        {prefs.email ? t.stopEmail : t.allowEmail}
                      </Button>
                    )}
                    <Button
                      isDisabled={busy}
                      onPress={() => change({action: 'reminders', allow: !prefs.reminders})}
                    >
                      {prefs.reminders ? t.stop : t.allow}
                    </Button>
                    <Button variant="secondary" isDisabled={busy} onPress={() => select(undefined)}>
                      {t.back}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {preferences &&
                      labels.map((label, i) => (
                        <Button
                          key={label}
                          isDisabled={busy}
                          variant="secondary"
                          onPress={() =>
                            void request({entry, subject: entry.subjects[i], setting: {action: 'query'}})
                          }
                        >
                          {t.settings} · {label}
                        </Button>
                      ))}
                    {labels.map((label, i) => (
                      <Button
                        key={label}
                        isDisabled={busy}
                        variant="secondary"
                        onPress={() =>
                          void request({entry, subject: entry.subjects[i], companion: {action: 'query'}})
                        }
                      >
                        {c.title} · {label}
                      </Button>
                    ))}
                  </div>
                ))}
              {canCheckIn && labels && activePass && (
                <div className="grid gap-3">
                  <QRCodeSVG
                    aria-label={passTitle}
                    className="mx-auto h-auto max-w-full bg-white"
                    level="M"
                    ref={qr}
                    tabIndex={-1}
                    marginSize={4}
                    size={224}
                    value={activePass.code}
                  />
                  <p role="status">
                    {passTitle} <code className="block wrap-anywhere">{activePass.code}</code>
                  </p>
                  <Button onPress={() => setPass(undefined)} variant="secondary">
                    {t.hide}
                  </Button>
                </div>
              )}
            </Card.Content>
          </Card>
        );
      })}
      {(data || error) && (
        <div className="flex flex-wrap gap-3">
          {data && page > 1 && (
            <Button
              isDisabled={busy}
              onPress={() => {
                clear();
                setPage(page - 1);
              }}
            >
              {t.prev}
            </Button>
          )}
          <Button isDisabled={busy} variant="secondary" onPress={() => void request()}>
            {t.reload}
          </Button>
          {data && page * pageSize < data.total && (
            <Button
              isDisabled={busy}
              onPress={() => {
                clear();
                setPage(page + 1);
              }}
            >
              {t.next}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
