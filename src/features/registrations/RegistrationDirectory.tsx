'use client';

import {CancellationContext, noActivePeople, resultMessage, useCancellationChecks} from './cancellation';
import dynamic from 'next/dynamic';
import {useLayoutEffect, useCallback, useEffect, useState, useRef, useMemo} from 'react';
import {CalendarDays, PauseCircle, Loader2, MapPin} from 'lucide-react';
import {
  createRegistrationRefresh, registrationRefresh, createRegistrationWindowsClient,
  type RegistrationWindowMember,
} from '@hallelujahhomechurch/operations-client';
import {
  useAccountAuth,
  useAccountAuthorization,
  useAccountIdentity,
  useAccountSignIn,
} from '@/components/layout/AccountControl';
import {sameOrigin} from './memberClient';
import {RegistrationTasks} from './RegistrationTasks';
import {SettlementNotices} from './SettlementNotices';
import {EventArtwork} from './EventArtwork';
import type {getMessages} from '@/i18n/messages';
import type {Locale} from '@/i18n/locales';

import {DirectoryCheck, DirectoryQueue, RegistrationMasked} from './RegistrationControls';
import {EventRegistration, type InvitationGuard} from './EventRegistration';
import {annualForm, currentWindow, canApply, isAnnualWindow, receiptLabel} from './annual';
import {publicClient} from './client';
import {eventDates, formatDeadlineDate} from './deadlineDate';

// The annual service projection is withheld on a full pause. Intake-only
// pauses retain annualHousehold (even when false) and the edit deadlines.
function servicePaused(row?: RegistrationWindowMember) {
  return row?.phase === 'paused' && row.stayEnabled === true &&
    row.annualHousehold === undefined && !row.basicUntil;
}

const RegistrationHistory = dynamic(() => import('./RegistrationHistory'));

type Props = {locale: Locale; labels: ReturnType<typeof getMessages>['registrations']};
type Event = Pick<RegistrationWindowMember, 'title' | 'layout'> & {member?: RegistrationWindowMember};
const primary =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground';

export function RegistrationDirectory(props: Props) {
  const auth = useAccountAuth();
  const owner = useAccountIdentity();
  if (auth.status === 'unavailable')
    return (
      <main className="shell space-y-4 py-12">
        <h1 className="text-3xl font-bold">{props.labels.heading}</h1>
        <p role="alert">{props.labels.failed}</p>
        <button type="button" className={primary} onClick={() => window.location.reload()}>
          {props.labels.retry}
        </button>
      </main>
    );
  if (auth.status !== 'anonymous' && !owner)
    return (
      <p className="shell py-12" role="status">
        {props.labels.loading}
      </p>
    );
  return <Directory key={owner ?? 'guest'} {...props} owner={owner} />;
}

function Directory({locale, labels: t, owner}: Props & {owner: string | null}) {
  const member = !!owner;
  const [availability, setAvailability] = useState<'ready' | 'checking' | 'failed'>('ready');
  const generation = useRef(0);
  const [detailGeneration, discardDraft] = useState(0);
  const invitationGuard = useRef<InvitationGuard>(null);
  const [resume, setResume] = useState(0);
  const hiddenSince = useRef(0);
  const retryButton = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const lastInput = useRef<{field: HTMLElement; start?: number; end?: number} | null>(null);
  const awaitingShow = useRef(false);
  const [pageResume, setPageResume] = useState(0);
  const backgrounded = useRef(false);
  const [selected, select] = useState<string>();
  const signIn = useAccountSignIn();
  const authorization = useAccountAuthorization();
  const api = useMemo(
    () =>
      typeof window === 'undefined'
        ? undefined
        : createRegistrationWindowsClient({baseUrl: location.origin, ...authorization, fetcher: sameOrigin})
            .me,
    [authorization],
  );
  // A preview started before an interruption cannot turn into a later write.
  // A submission already sent still uses its original receipt lookup.
  const actions = useMemo(() => {
    if (!api) return;
    const check = () => {
      if (document.hidden || generation.current !== resume) throw Error();
    };
    return {
      ...api,
      async review(...args: Parameters<typeof api.review>) {
        check();
        const reviewed = await api.review(...args);
        check();
        return reviewed;
      },
      async submit(...args: Parameters<typeof api.submit>) {
        check();
        return api.submit(...args);
      },
    };
  }, [api, resume]);
  const [hasNotices, setHasNotices] = useState(false);
  const [mine, setMine] = useState(false);
  const [fromMine, setFromMine] = useState(false);
  const origin = useRef<string | undefined>(undefined);
  const detailEntry = useRef<string | undefined>(undefined);
  const listScroll = useRef(0);
  const listHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      if (hash !== detailEntry.current) detailEntry.current = undefined;
      const eventId = member && hash.startsWith('#event-') ? hash.slice(7).split('/')[0] : undefined;
      const editor = invitationGuard.current;
      // A same-tab invitation can change only the fragment. Reinitialize the
      // detail without putting its code in keys, history state or storage.
      if (eventId && !editor && hash.length > ('#event-' + eventId + '/').length) discardDraft((n) => n + 1);
      if (eventId && hash.length > ('#event-' + eventId + '/').length && editor) {
        if (!editor.release()) {
          window.history.replaceState(window.history.state, '', editor.returnHash);
          return;
        }
        discardDraft((n) => n + 1);
      }
      setMine(member && hash === '#mine');
      select(eventId);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [member]);
  function choose(value: boolean) {
    if (value && !member) {
      // AccountControl reads the current URL when sign-in starts. Preserve invitations.
      if (!location.hash) window.history.replaceState(window.history.state, '', '#mine');
      void signIn?.();
      return;
    }

    select(undefined);
    setMine(value);
    const url = new URL(window.location.href);
    url.hash = value ? 'mine' : '';
    window.history.replaceState(window.history.state, '', url);
  }
  const [events, setEvents] = useState<Event[]>();
  const [queue] = useState(createRegistrationRefresh);
  const [checkNumber, checked] = useState(0);
  const [{revision, periodic}, reload] = useState({revision:0, periodic:false});
  const [slowCheckRevision, setSlowCheckRevision] = useState(-1);
  const refreshDirectory = useCallback(() => {
    reload(prev => ({revision:prev.revision+1, periodic:false}));
  }, []);
  const {checks, begin, startRead} = useCancellationChecks(refreshDirectory);
  const masked = availability !== 'ready';
  useEffect(() => {
    if (availability !== 'checking') return;
    const timer = window.setTimeout(() => setSlowCheckRevision(revision), 250);
    return () => window.clearTimeout(timer);
  }, [availability, revision]);
  useEffect(() => {
    if (!masked) return;
    // Keep the same five-minute deadline through repeated failures/retries.
    const timeout = window.setTimeout(
      () => setEvents(undefined),
      Math.max(0, hiddenSince.current + 300000 - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [masked]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    const refresh = refreshDirectory;
    const suspend = (state: 'failed' | 'checking') => {
      generation.current++;
      hiddenSince.current ||= Date.now();
      setAvailability(state);
    };
    const hide = () => {
      if (signal.aborted) return;
      const field = document.activeElement;
      if (field instanceof HTMLElement && detail.current?.contains(field) &&
          field.matches('input:not([type=file]),textarea,select')) {
        lastInput.current = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
          ? {field, start: field.selectionStart ?? undefined, end: field.selectionEnd ?? undefined}
          : {field};
      }
      if (detail.current) detail.current.style.minHeight = detail.current.offsetHeight + 'px';
      controller.abort();
      queue.clear();
      backgrounded.current = true;
      suspend('checking');
    };
    // A single return can dispatch visibilitychange and pageshow in either order.
    let resumed = false;
    const visibility = () => {
      if (document.hidden) return hide();
      if (!signal.aborted || resumed) return;
      resumed = true;
      if (hiddenSince.current && Date.now() - hiddenSince.current >= 300000) setEvents(undefined);
      refresh();
    };
    // A late pageshow can arrive after the visibility read has already finished.
    const leave = () => { awaitingShow.current = true; hide(); };
    const show = () => {
      if (backgrounded.current) visibility();
      else if (!awaitingShow.current && !document.hidden && !detail.current) refresh();
      awaitingShow.current = false;
    };
    async function load(): Promise<Event[]> {
      if (member) {
        if (!api) throw Error();
        const {rows} = await api.query({}, signal);
        return rows.filter(currentWindow).map((row) => ({title: row.title, layout: row.layout, member: row}));
      }
      const {rows} = await publicClient()
        .list(signal)
        .catch((error) => {
          if (error?.status === 404) return {rows: []};
          throw error;
        });
      return rows
        .filter((r) => Math.min(Date.parse(r.endsAt), Date.parse(r.visibleUntil)) > Date.now())
        .map(({layout}) => ({
          title: layout.find((b) => b.kind === 'heading')?.text || t.heading,
          layout: layout.map((b) => ({Kind: b.kind, Text: b.text})),
        }));
    }
    const reconcile = startRead();
    if (document.hidden) hide();
    else load()
        .then((rows) => {
          if (signal.aborted) return;
          if (hiddenSince.current) {
            if (Date.now() - hiddenSince.current >= 300000) discardDraft((n) => n + 1);
            if (backgrounded.current) {
              setPageResume((n) => n + 1);
              backgrounded.current = false;
            }
            setResume(generation.current);
            hiddenSince.current = 0;
          }
          setAvailability('ready');
          reconcile(rows.flatMap(r => r.member ? [r.member] : []));
          setEvents(rows);
          // Account can change without rotating the Operations receipt.
          if (periodic) checked(n => n + 1);
          const deadlines = rows.flatMap((e) => (e.member ? [e.member.opensAt, e.member.closesAt] : []));
          const wait = Math.min(
            registrationRefresh.stableMs,
            ...deadlines.map((v) => Date.parse(v) - Date.now()).filter((v) => v > 0),
          );
          queue.schedule('directory', wait + 100, async () => {
            if (signal.aborted || document.hidden) return;
            reload(prev => ({revision:prev.revision+1, periodic:true}));
          });
        })
        .catch((error) => {
          if (signal.aborted) return;
          // Keep a mounted, inaccessible form only for transient failures.
          const status = error?.status;
          if (status && status < 500 && status !== 408 && status !== 429) setEvents(undefined);
          suspend('failed');
        });
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', leave);
    window.addEventListener('pageshow', show);
    return () => {
      controller.abort();
      queue.invalidate('directory');
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('pageshow', show);
    };
  }, [api, member, revision, periodic, t.heading, startRead, refreshDirectory, queue]);
  const rows = Array.isArray(events)
    ? events.filter((e) => !mine || e.member?.receipt || e.member?.delegations?.length)
    : [];
  const windows = mine && Array.isArray(events) ? events.flatMap(({member}) => member ? [member] : []) : [];
  const historyKey = JSON.stringify(windows.map((w) => [w.eventId, w.eventVersion, w.phase, w.receipt?.entryVersion]));
  const [historyPosition, setHistory] = useState<{key: string; page: number}>();
  const setHistoryPage = useCallback((page: number) => setHistory({key: historyKey, page}), [historyKey]);
  const active = selected && rows.find((e) => e.member?.eventId === selected)?.member;
  const paused = servicePaused(active || undefined);
  const pauseHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (paused && !masked && !document.hidden) pauseHeading.current?.focus();
  }, [paused, masked, selected]);
  useLayoutEffect(() => {
    if (!paused || !active) return;
    const hash = '#event-' + active.eventId;
    if (location.hash.startsWith(hash + '/')) history.replaceState(history.state, '', hash + '/stay');
  }, [paused, active, detailGeneration]);
  const showDetail = active && (paused || active.receipt || active.delegations?.length || canApply(active));
  useEffect(() => {
    if (masked || showDetail || !origin.current) return;
    const trigger = document.getElementById('register-' + origin.current);
    if (trigger && listScroll.current) window.scrollTo(0, listScroll.current);
    (trigger ?? listHeading.current)?.focus();
    origin.current = undefined;
  }, [masked, showDetail]);
  useEffect(() => {
    const container = detail.current;
    if (availability === 'failed') {
      if (container) container.style.minHeight = '';
      if (!document.hidden) retryButton.current?.focus();
    }
    if (!container) { lastInput.current = null; return; }
    if (masked) return;
    const saved = lastInput.current;
    const input = saved?.field;
    lastInput.current = null;
    if (!input) { container.style.minHeight = ''; return; }
    // A second grant check can still be masking the form or the selected participant.
    function release() {
      if (container) container.style.minHeight = '';
      observer.disconnect();
      window.clearTimeout(timeout);
    }
    function restore() {
      if (!input || !container?.contains(input) || document.hidden ||
          (document.activeElement !== document.body && document.activeElement !== input)) return release();
      if (input.closest('[hidden],[inert]') || input.matches(':disabled')) return;
      input.focus({preventScroll: true});
      if ((input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
          saved?.start !== undefined && saved.end !== undefined && input.selectionStart !== null)
        input.setSelectionRange(saved.start, saved.end);
      release();
    }
    const observer = new MutationObserver(restore);
    const timeout = window.setTimeout(release, 5000);
    observer.observe(container, {subtree:true, attributeFilter:['hidden','inert','disabled'], childList:true});
    restore();
    return () => { observer.disconnect(); window.clearTimeout(timeout); };
  }, [availability, masked, active, resume]);
  const recovery = availability === 'failed' ? (
    <p role="alert" className="shell py-6">
      {[...checks.values()].some(c => c.phase === 'checking' || c.phase === 'unknown') ? t.checkRecords : t.failed}{' '}
      <button
        ref={retryButton}
        className="min-h-11 font-semibold underline"
        onClick={() => {
          setAvailability('checking');
          refreshDirectory();
        }}
      >
        {t.retry}
      </button>
    </p>
  ) : masked ? <p role="status" className="shell py-6">{t.loading}</p> : null;
  const feedback = [...checks.values()].map(check => {
    const event = rows.find(e => e.member?.eventId === check.eventId);
    if (masked || (showDetail && selected !== check.eventId)) return null;
    return <p key={check.entryId} role="status" className="shell py-3" data-sentry-mask>
      {event?.title} · {check.subjectId ? t.onePerson : t.wholeEntry} · {resultMessage(check, t)}
      {check.phase === 'unknown' && <button className={primary} onClick={refreshDirectory}>{t.retry}</button>}
    </p>;
  });
  if (active && owner && api && showDetail) {
    if (paused) return (
      <div ref={detail} className="shell py-6" aria-busy={masked}>
        {recovery}
        <div hidden={masked} className="reg-card mx-auto max-w-xl space-y-4 p-5 sm:p-8">
          <p className="text-sm text-muted">{active.title}</p>
          <h1 ref={pauseHeading} tabIndex={-1} className="flex items-center gap-2 text-xl font-bold text-ink">
            <PauseCircle aria-hidden="true" />{t.servicePaused}
          </h1>
          <p role="status">{t.pauseDetail}</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primary + ' min-h-11'} onClick={refreshDirectory}>{t.retry}</button>
            <button type="button" className="min-h-11 px-3 underline" onClick={() => choose(false)}>{t.list}</button>
          </div>
        </div>
      </div>
    );
    const checkingAnnual = availability === 'checking' && isAnnualWindow(active);
    const showCheckingPill = checkingAnnual && slowCheckRevision === revision;
    return (
      <RegistrationMasked value={masked}>
        <div ref={detail}>
        {checkingAnnual && (
          showCheckingPill ? (
            <div className="shell pt-3">
              <p role="status" className="reg-pill reg-pill--primary w-fit">
                <Loader2 size={13} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                <span>{t.loading}</span>
              </p>
            </div>
          ) : (
            <span className="sr-only" role="status">{t.loading}</span>
          )
        )}
        {!checkingAnnual && recovery}
        {feedback}
        <div hidden={masked && !checkingAnnual} inert={masked} onSubmitCapture={masked ? (e) => {
          e.preventDefault();
          e.stopPropagation();
        } : undefined}>
          <CancellationContext value={{begin, checks}}>
          <DirectoryQueue value={queue}><DirectoryCheck value={checkNumber}>
          <EventRegistration
            key={[active.eventId, active.eventVersion, active.programRevision, active.surfaceRevision, detailGeneration].join('/')}
            invitationGuard={invitationGuard}
            locale={locale}
            resume={active.form && active.form.ID !== annualForm ? pageResume : resume}
            row={active}
            labels={t}
            api={actions!}
            refresh={refreshDirectory}
            back={() => {
              // Only pop an entry opened from this mounted list. A shared link can have an external referrer.
              if (detailEntry.current && location.hash === detailEntry.current) {
                detailEntry.current = undefined;
                window.history.back();
              } else choose(fromMine);
            }}
            fromMine={fromMine}
            records={() => {
              choose(true);
              refreshDirectory();
            }}
          />
          </DirectoryCheck></DirectoryQueue>
          </CancellationContext>
        </div>
        </div>
      </RegistrationMasked>
    );
  }
  if (recovery && member) return recovery;
  // The API stops accepting at closesAt. Show the final accepted second.
  const format = (value: string, closing = false) =>
    new Date(Date.parse(value) - (closing ? 1 : 0)).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: closing ? 'medium' : 'short',
      timeZone: 'Asia/Taipei',
      hourCycle: 'h23',
    });
  return (
    <main data-registration-page className="shell max-w-5xl space-y-6 py-8 sm:py-10 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 ref={listHeading} tabIndex={-1} className="text-2xl font-bold tracking-tight text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-3xl">{t.heading}</h1>
        <div className="reg-segmented">
          {[false, true].map((value) => (
            <button
              type="button"
              key={String(value)}
              aria-pressed={mine === value}
              className="reg-seg-btn"
              onClick={() => choose(value)}
            >
              {value ? t.mine : t.list}
            </button>
          ))}
        </div>
      </div>
      {feedback}
      {!member && (
        <div className="reg-inset flex flex-wrap items-center justify-between gap-3 p-4">
          <button className={primary} onClick={() => void signIn?.()}>
            {t.login}
          </button>
        </div>
      )}
      {/* Discard details on every window refresh. Requery only the list. */}
      {mine && member && api && !masked && !selected && (
        <SettlementNotices key={revision} api={api} locale={locale} labels={t} onListed={setHasNotices}/>
      )}
      {recovery ? recovery : !events ? (
        <p role="status">{t.loading}</p>
      ) : !rows.length ? (
        !mine && <p role="status" className="reg-callout reg-callout--info">{member ? t.empty : t.publicEmpty}</p>
      ) : (
        <ul className="@container space-y-4">
          {rows.map(({member: row, title, layout}, i) => {
            const receipt = row?.receipt;
            const delegated = !!row?.delegations?.length;
            const policyUnavailable = row && 'guestPolicyUnavailable' in row && row.guestPolicyUnavailable === true;
            const canRegister = row && canApply(row);
            const startsLater = row?.phase === 'scheduled' && !canRegister;
            const schedule = eventDates(locale,row) ?? layout.find((b) => b.Kind === 'schedule')?.Text;
            const location = layout.find((b) => b.Kind === 'location')?.Text;
            const receiptStatus = receipt
              ? row && noActivePeople(row)
                ? t.noActivePeople
                : t[receiptLabel(row, receipt.state)]
              : undefined;
            const pillTone = receipt?.state === 'confirmed' && !(row && noActivePeople(row))
              ? 'reg-pill--success'
              : receipt?.state === 'canceled' || (row && noActivePeople(row))
                ? 'reg-pill--muted'
                : 'reg-pill--primary';
            return (
              <li key={row?.eventId ?? i} className="reg-card">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3.5 p-4 @lg:flex @lg:items-center @lg:gap-5 @lg:p-6">
                  <div
                    aria-hidden="true"
                    className="hidden size-14 shrink-0 @[16rem]:grid place-items-center overflow-hidden rounded-2xl bg-primary-soft text-primary @lg:h-20 @lg:w-24"
                  >
                    <EventArtwork location={location} />
                  </div>
                  <div className="col-span-full min-w-0 flex-1 space-y-2 @[16rem]:col-span-1">
                    {receipt && (
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className={`reg-pill ${pillTone}`}>{receiptStatus}</strong>
                      </div>
                    )}
                    <h2 className="text-lg font-bold leading-snug text-ink sm:text-xl">{title}</h2>
                    {(schedule || location) && (
                      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                        {schedule && (
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarDays size={15} aria-hidden="true" className="shrink-0" />
                            {schedule}
                          </span>
                        )}
                        {location && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin size={15} aria-hidden="true" className="shrink-0" />
                            {location}
                          </span>
                        )}
                      </p>
                    )}
                    {servicePaused(row) && <p className="text-sm text-muted">{t.pauseDetail}</p>}
                    {row && !servicePaused(row) && !masked && (receipt || delegated) && (
                      <RegistrationTasks key={resume} row={row} auth={authorization} labels={t}/>
                    )}
                    {policyUnavailable && <p role="alert" className="reg-callout reg-callout--danger">{t.guestPolicyUnavailable}</p>}
                    {row && !servicePaused(row) && !receipt && !policyUnavailable && (
                      <p className="text-sm text-muted">
                        {canRegister ? (
                          <span className="reg-pill reg-pill--primary tabular-nums">
                            {t.deadline}{' '}
                            {isAnnualWindow(row)
                              ? formatDeadlineDate(locale, Date.parse(row.closesAt))
                              : format(row.closesAt, true)}
                          </span>
                        ) : startsLater ? (
                          <>
                            {t.opening} <span className="tabular-nums">{format(row.opensAt)}</span>
                          </>
                        ) : (
                          <span className="reg-pill reg-pill--muted">{t[row.phase]}</span>
                        )}
                      </p>
                    )}
                  </div>
                  {row && (servicePaused(row) || receipt || delegated || canRegister) && (
                    <button
                      type="button"
                      id={'register-' + row.eventId}
                      className={primary + ' col-span-full w-full cursor-pointer py-2 text-center transition-colors hover:bg-primary-solid-hover @lg:w-auto @lg:max-w-[40%] @lg:shrink-0'}
                      onClick={() => {
                        origin.current = row.eventId;
                        listScroll.current = window.scrollY;
                        setFromMine(mine);
                        detailEntry.current = '#event-' + row.eventId;
                        window.location.hash = detailEntry.current;
                        select(row.eventId);
                      }}
                    >
                      {servicePaused(row) ? t.servicePaused : receipt?.state === 'canceled' && !delegated ? t.viewRecord :
                        receipt || delegated ? t.manageShort : t.register}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {mine && member && Array.isArray(events) && (
        <RegistrationHistory
          locale={locale}
          key={historyKey}
          page={historyPosition?.key === historyKey ? historyPosition.page : 1}
          setPage={setHistoryPage}
          windows={windows}
          loading={t.loading}
          empty={rows.length || hasNotices ? undefined : t.noReceipts}
          refresh={refreshDirectory}
        />
      )}
    </main>
  );
}
