'use client';

import dynamic from 'next/dynamic';
import {useCallback, useEffect, useState, useRef, useMemo} from 'react';
import {
  createRegistrationWindowsClient,
  type RegistrationWindowMember,
} from '@hallelujahhomechurch/operations-client';
import {
  useAccountAuth,
  useAccountAuthorization,
  useAccountIdentity,
  useAccountSignIn,
} from '@/components/layout/AccountControl';
import {sameOrigin} from './memberClient';
import {EventArtwork} from './EventArtwork';
import type {getMessages} from '@/i18n/messages';
import type {Locale} from '@/i18n/locales';

import {EventRegistration} from './EventRegistration';
import {currentWindow, canApply} from './annual';
import {publicClient} from './client';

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
  const [masked, setMasked] = useState(false);
  const [resume, setResume] = useState(0);
  const hiddenSince = useRef(0);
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
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const sync = () => {
      const hash = window.location.hash;
      setMine(member && hash === '#mine');
      select(member && hash.startsWith('#event-') ? hash.slice(7).split('/')[0] : undefined);
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [member]);
  function choose(value: boolean) {
    if (value && !member) {
      void signIn?.();
      return;
    }

    select(undefined);
    setMine(value);
    const url = new URL(window.location.href);
    url.hash = value ? 'mine' : '';
    window.history.replaceState(window.history.state, '', url);
  }
  const [events, setEvents] = useState<Event[] | 'failed'>();
  const [revision, reload] = useState(0);
  const refreshDirectory = useCallback(() => reload((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    let timer: number | undefined;
    const refresh = () => reload((n) => n + 1);
    const hide = () => {
      controller.abort();
      window.clearTimeout(timer);
      hiddenSince.current ||= Date.now();
      setMasked(true);
      // Do not keep a draft alive indefinitely in a background tab.
      timer = window.setTimeout(
        () => {
          setEvents(undefined);
        },
        5 * 60 * 1000,
      );
    };
    const visibility = () => {
      if (document.hidden) hide();
      else {
        if (hiddenSince.current && Date.now() - hiddenSince.current >= 300000) setEvents(undefined);
        refresh();
      }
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
    if (!document.hidden)
      load()
        .then((rows) => {
          if (signal.aborted) return;
          if (hiddenSince.current) {
            setResume((n) => n + 1);
            hiddenSince.current = 0;
          }
          setMasked(false);
          setEvents(rows);
          const deadlines = rows.flatMap((e) => (e.member ? [e.member.opensAt, e.member.closesAt] : []));
          const wait = Math.min(
            60000,
            ...deadlines.map((v) => Date.parse(v) - Date.now()).filter((v) => v > 0),
          );
          timer = window.setTimeout(refresh, wait + 100);
        })
        .catch(() => {
          if (!signal.aborted) setEvents('failed');
        });
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', refresh);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', refresh);
    };
  }, [api, member, revision, t.heading]);
  const rows = Array.isArray(events)
    ? events.filter((e) => !mine || e.member?.receipt || e.member?.delegations?.length)
    : [];
  const windows = mine && Array.isArray(events) ? events.flatMap(({member}) => member ? [member] : []) : [];
  const active = selected && rows.find((e) => e.member?.eventId === selected)?.member;
  if (active && owner && api && (active.receipt || active.delegations?.length || canApply(active))) {
    return (
      <div hidden={masked}>
        <EventRegistration
          key={active.eventId + active.eventVersion + active.programRevision + active.surfaceRevision}
          locale={locale}
          resume={resume}
          row={active}
          labels={t}
          api={api}
          refresh={refreshDirectory}
          back={() => choose(false)}
          records={() => {
            choose(true);
            reload((n) => n + 1);
          }}
        />
      </div>
    );
  }
  if (masked && events !== 'failed') return <p role="status">{t.loading}</p>;
  // The API stops accepting at closesAt. Show the final accepted second.
  const format = (value: string, closing = false) =>
    new Date(Date.parse(value) - (closing ? 1 : 0)).toLocaleString(locale, {
      dateStyle: 'medium',
      timeStyle: closing ? 'medium' : 'short',
      timeZone: 'Asia/Taipei',
      hourCycle: 'h23',
    });
  return (
    <main className="shell space-y-6 py-10">
      <h1 className="text-3xl font-bold text-ink">{t.heading}</h1>
      <div className="flex flex-wrap gap-2">
        {[false, true].map((value) => (
          <button
            type="button"
            key={String(value)}
            aria-pressed={mine === value}
            className="min-h-11 rounded-full px-5 font-semibold aria-pressed:bg-primary-soft aria-pressed:text-primary"
            onClick={() => choose(value)}
          >
            {value ? t.mine : t.list}
          </button>
        ))}
      </div>
      {!member && (
        <button className={primary} onClick={() => void signIn?.()}>
          {t.login}
        </button>
      )}
      {!events ? (
        <p role="status">{t.loading}</p>
      ) : events === 'failed' ? (
        <p role="alert">
          {t.failed}{' '}
          <button className="underline" onClick={() => reload((n) => n + 1)}>
            {t.retry}
          </button>
        </p>
      ) : !rows.length ? (
        member && !mine && <p role="status">{t.empty}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper">
          {rows.map(({member: row, title, layout}, i) => {
            const receipt = row?.receipt;
            const delegated = !!row?.delegations?.length;
            const canRegister = row && canApply(row);
            const startsLater = row?.phase === 'scheduled' && !canRegister;
            const schedule = layout.find((b) => b.Kind === 'schedule')?.Text;
            const location = layout.find((b) => b.Kind === 'location')?.Text;
            return (
              <li key={row?.eventId ?? i} className="flex items-center gap-3 px-3 py-5 sm:gap-5 sm:px-6">
                <div
                  aria-hidden="true"
                  className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-soft text-primary sm:h-18 sm:w-24"
                >
                  <EventArtwork location={location} />
                </div>
                <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                  <h2 className="text-base font-bold leading-snug text-ink sm:text-xl">{title}</h2>
                  {(schedule || location) && (
                    <p className="flex flex-wrap gap-x-3 text-sm text-muted">
                      {schedule && <span>{schedule}</span>}
                      {location && <span>{location}</span>}
                    </p>
                  )}
                  {row && !receipt && (
                    <p className="text-sm">
                      {canRegister ? (
                        <>
                          {t.deadline} {format(row.closesAt, true)}
                        </>
                      ) : startsLater ? (
                        <>
                          {t.opening} {format(row.opensAt)}
                        </>
                      ) : (
                        t[row.phase]
                      )}
                    </p>
                  )}
                  {receipt && (
                    <div className="text-sm">
                      <strong>{t[receipt.state]}</strong>
                      <details key={receipt.entryId}>
                        <summary className="cursor-pointer py-2 font-semibold underline">
                          {receipt.state === 'confirmed' ? t.receipt : t.progress}
                        </summary>
                        <p>
                          {t.number} · {receipt.entryId.slice(0, 8).toUpperCase()}
                        </p>
                        <p>
                          {t.submitted} ·{' '}
                          <time dateTime={receipt.submittedAt}>{format(receipt.submittedAt)}</time>
                        </p>
                      </details>
                    </div>
                  )}
                </div>
                {row && (receipt || delegated || canRegister) && (
                  <button
                    type="button"
                    className={primary + ' max-w-[35%] shrink-0 text-center [overflow-wrap:anywhere]'}
                    onClick={() => {
                      window.location.hash = 'event-' + row.eventId;
                      select(row.eventId);
                      document.querySelector('main')?.scrollIntoView?.({block: 'start'});
                    }}
                  >
                    {receipt || delegated ? t.manage : t.register}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {mine && member && Array.isArray(events) && (
        <RegistrationHistory
          locale={locale}
          key={JSON.stringify(windows.map((w) => [w.eventId, w.eventVersion, w.phase, w.receipt?.entryVersion]))}
          windows={windows}
          loading={t.loading}
          empty={rows.length ? undefined : t.noReceipts}
          refresh={refreshDirectory}
        />
      )}
    </main>
  );
}
