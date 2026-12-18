'use client';

import {useEffect, useState} from 'react';
import {SectionCard} from '@/components/ui/SectionCard';
import type {Locale} from '@/i18n/locales';
import type {getMessages} from '@/i18n/messages';
import {publicClient, type RegistrationPage} from './client';
import {captureFragment, consumeFragment, pilotEnabled} from './pilot';

type Props = {
  locale: Locale;
  labels: ReturnType<typeof getMessages>['registrations'];
  home?: boolean;
};
type Listing = {until: number; layout: RegistrationPage['layout']};
const recheckMs = 30_000;

function listing({endsAt, visibleUntil, layout}: RegistrationPage): Listing {
  return {until: Math.min(Date.parse(endsAt), Date.parse(visibleUntil)), layout};
}
type View = Listing[] | 'loading' | 'missing' | 'failed' | 'empty' | null;

export function RegistrationPages({locale, labels, home = false}: Props) {
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<View>(null);

  useEffect(() => {
    if (!pilotEnabled(process.env.NODE_ENV, process.env.NEXT_PUBLIC_REGISTRATION_PILOT, location.hostname)) return;
    let active = true;
    let started = false;
    let link: string | undefined;
    let request: AbortController | undefined;
    let expiry: number | undefined;
    let recheck: number | undefined;

    function clear() {
      request?.abort();
      request = undefined;
      window.clearTimeout(recheck);
      window.clearTimeout(expiry);
    }

    function hide() {
      clear();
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
      const now = Date.now();
      const visible = rows.filter(row => row.until > now);
      if (!visible.length) {
        window.clearTimeout(recheck);
        setView(link ? 'missing' : 'empty');
        return;
      }
      setView(visible);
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
      setView('loading');
      function publish(rows: Listing[]) {
        if (signal.aborted) return;
        recheck = window.setTimeout(load, recheckMs);
        show(rows, signal);
      }
      try {
        const client = publicClient();
        if (link) {
          const row = await client.page(link, signal);
          publish(row.link === link ? [listing(row)] : []);
        } else {
          const result = home ? await client.home(signal) : await client.list(signal);
          publish(result.rows.map(listing));
        }
      } catch (error) {
        if (!signal.aborted) setView(link && error && typeof error === 'object' && 'status' in error && error.status === 404 ? 'missing' : 'failed');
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
      if (document.hidden) hide();
      else if (!request) void load();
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
  }, [home, revision]);

  if (!view) return null;
  const Title = home ? 'h2' : 'h1';
  const Heading = home ? 'h3' : 'h2';
  return (
    <section aria-label={home ? labels.featured : labels.title} className="shell my-8 space-y-5">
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
    </section>
  );
}
