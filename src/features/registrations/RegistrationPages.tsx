'use client';

import {useEffect, useState} from 'react';
import {SectionCard} from '@/components/ui/SectionCard';
import type {Locale} from '@/i18n/locales';
import type {getMessages} from '@/i18n/messages';
import {publicClient, type RegistrationPage} from './client';
import {GuestVerification} from './GuestVerification';
import {loadGuest, type GuestView} from './guest';
import {captureFragment, consumeFragment, pilotEnabled} from './pilot';

type Props = {
  locale: Locale;
  labels: ReturnType<typeof getMessages>['registrations'];
  home?: boolean;
};
type Listing = {until: number; layout: RegistrationPage['layout']; guest?: GuestView};
const recheckMs = 30_000;

function listing({endsAt, visibleUntil, layout}: RegistrationPage): Listing {
  return {until: Math.min(Date.parse(endsAt), Date.parse(visibleUntil)), layout};
}
type View = Listing[] | 'loading' | 'missing' | 'failed' | 'empty' | null;

export function RegistrationPages({locale, labels, home = false}: Props) {
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<View>(null);
  const [masked, setMasked] = useState(false);
  const guestLocale = !home && (locale === 'en' || locale === 'zh-Hant') ? locale : undefined;

  useEffect(() => {
    if (!pilotEnabled(process.env.NODE_ENV, process.env.NEXT_PUBLIC_REGISTRATION_PILOT, location.hostname)) return;
    let active = true;
    let started = false;
    let link: string | undefined;
    let request: AbortController | undefined;
    let expiry: number | undefined;
    let recheck: number | undefined;
    let directDeadline: number | undefined;

    function clear() {
      request?.abort();
      request = undefined;
      window.clearTimeout(recheck);
      window.clearTimeout(expiry);
    }

    function hide() {
      clear();
      setMasked(false);
      setView(null);
    }

    function navigate() {
      active = false;
      captureFragment();
      hide();
      setRevision(value => value + 1);
    }

    function show(rows: Listing[], signal: AbortSignal) {
      if (signal.aborted) return;
      setMasked(false);
      const now = Date.now();
      const visible = rows.filter(row => row.until > now);
      if (!visible.length) {
        window.clearTimeout(recheck);
        setView(link ? 'missing' : 'empty');
        return;
      }
      setView(visible);
      directDeadline = link ? visible[0].until : undefined;
      const firstEnd = Math.min(...visible.map(row => row.until));
      if (firstEnd - now <= recheckMs) {
        expiry = window.setTimeout(() => show(visible, signal), firstEnd - now);
      }
    }

    async function load() {
      if (!active || !started || document.hidden) return;
      clear();
      if (link === '') return setView('missing');
      request = new AbortController();
      const {signal} = request;
      if (directDeadline && directDeadline - Date.now() < recheckMs) {
        expiry = window.setTimeout(() => {
          if (!signal.aborted) {
            clear();
            setMasked(false);
            setView('missing');
          }
        }, Math.max(0, directDeadline - Date.now()));
      }
      // Keep a mounted draft during the scheduled read. A tab switch masks
      // it until both the page and the exact form version are checked again.
      setView(previous => link && Array.isArray(previous) ? previous : 'loading');
      function publish(rows: Listing[]) {
        if (signal.aborted) return;
        window.clearTimeout(expiry);
        recheck = window.setTimeout(load, recheckMs);
        show(rows, signal);
      }
      try {
        const client = publicClient();
        if (link) {
          const timeout = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
          const row = await client.page(link, timeout);
          if (signal.aborted || row.link !== link) return publish([]);
          const entry = listing(row);
          if (guestLocale && entry.until > Date.now()) {
            entry.guest = await loadGuest(link, timeout);
          }
          publish([entry]);
        } else {
          const result = home ? await client.home(signal) : await client.list(signal);
          publish(result.rows.map(listing));
        }
      } catch (error) {
        if (signal.aborted) return;
        window.clearTimeout(expiry);
        setMasked(false);
        setView(link && error && typeof error === 'object' && 'status' in error && error.status === 404 ? 'missing' : 'failed');
      }
    }

    // Defer consumption until React's development setup/cleanup probe is complete.
    queueMicrotask(() => {
      if (!active) return;
      link = home ? undefined : consumeFragment();
      started = true;
      void load();
    });

    function restore() {
      if (document.hidden) {
        clear();
        setMasked(true);
      } else if (!request) void load();
    }

    document.addEventListener('visibilitychange', restore);
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', hide);
    if (!home) window.addEventListener('hashchange', navigate);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', restore);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('hashchange', navigate);
      clear();
    };
  }, [home, revision, guestLocale]);

  // Guest verification may close before the public description is withdrawn.
  useEffect(() => {
    if (!Array.isArray(view)) return;
    const [row] = view;
    if (!row?.guest || typeof row.guest === 'string') return;
    const {endsAt, visibleUntil} = row.guest.application;
    const until = Math.min(Date.parse(endsAt), Date.parse(visibleUntil));
    if (until >= row.until || until - Date.now() > 2 * recheckMs) return;
    const timer = window.setTimeout(() => {
      setView(previous => previous === view ? [{...row, guest: 'unavailable'}] : previous);
    }, Math.max(0, until - Date.now()));
    return () => window.clearTimeout(timer);
  }, [view]);

  if (!view) return null;
  const Title = home ? 'h2' : 'h1';
  const Heading = home ? 'h3' : 'h2';
  const guest = Array.isArray(view) && guestLocale ? view[0]?.guest : undefined;
  return (
    <>
    {!masked && <section aria-label={home ? labels.featured : labels.title} className="shell my-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Title className="text-3xl font-bold text-ink">{home ? labels.featured : labels.title}</Title>
        <a href={home ? `/registrations/${locale}` : `/${locale}`} rel="noreferrer"
          className="inline-flex min-h-11 items-center rounded-full bg-primary-soft px-5 font-semibold text-[var(--hhc-brand-strong)] hover:bg-paper">
          {home ? labels.all : labels.back}
        </a>
      </div>
      <p className="text-muted">{labels.preview}</p>
      {Array.isArray(view) ? (
        <div className="grid gap-5 md:grid-cols-[repeat(auto-fit,minmax(20rem,1fr))]">
          {view.map(({layout}, index) => (
            <SectionCard key={index} as="article" className="min-w-0 space-y-4 p-5 whitespace-pre-wrap [overflow-wrap:anywhere] sm:p-7">
              {layout.map(({kind, text}, i) => {
                if (kind === 'heading') return <Heading key={i} className="text-2xl font-bold text-ink">{text}</Heading>;
                if (kind === 'paragraph') return <p key={i} className="leading-7">{text}</p>;
                if (kind === 'schedule' || kind === 'location') return (
                  <dl key={i} className="border-l-2 border-primary pl-4">
                    <dt className="font-semibold text-[var(--hhc-brand-strong)]">{labels[kind]}</dt>
                    <dd>{text}</dd>
                  </dl>
                );
                return null;
              })}
            </SectionCard>
          ))}
        </div>
      ) : <p role="status">{labels[view]}</p>}
    </section>}
    {guest && guestLocale && <GuestVerification
      key={typeof guest === 'string' ? guest : [revision, guest.application.eventId, guest.application.eventVersion,
        guest.application.programRevision, guest.application.surfaceRevision, guest.application.form.ID].join('/')}
      locale={guestLocale} guest={guest} masked={masked}/>}
    </>
  );
}
