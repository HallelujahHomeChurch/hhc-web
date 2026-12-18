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
type Listing = Pick<RegistrationPage, 'endsAt' | 'layout'>;
type View = Listing[] | 'loading' | 'missing' | 'failed' | 'empty' | null;

export function RegistrationPages({locale, labels, home = false}: Props) {
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<View>(null);

  useEffect(() => {
    if (!pilotEnabled(process.env.NODE_ENV, process.env.NEXT_PUBLIC_REGISTRATION_PILOT, location.hostname)) return;
    const controller = new AbortController();
    const {signal} = controller;
    let expiry: number | undefined;

    function clear() {
      controller.abort();
      window.clearTimeout(expiry);
    }

    function hide() {
      clear();
      setView(null);
    }

    function navigate() {
      captureFragment();
      hide();
      setRevision(value => value + 1);
    }

    function show(rows: Listing[], direct: boolean) {
      if (signal.aborted) return;
      const now = Date.now();
      const visible = rows.filter(row => Date.parse(row.endsAt) > now);
      if (!visible.length) {
        setView(direct ? 'missing' : 'empty');
        return;
      }
      setView(visible);
      const firstEnd = Math.min(...visible.map(row => Date.parse(row.endsAt)));
      expiry = window.setTimeout(() => show(visible, direct), Math.min(firstEnd - now, 2_147_483_647));
    }

    async function load() {
      if (signal.aborted) return;
      const link = home ? undefined : consumeFragment();
      if (link === '') return setView('missing');
      setView('loading');
      try {
        const client = publicClient();
        if (link) {
          const row = await client.page(link, signal);
          show(row.link === link ? [{endsAt: row.endsAt, layout: row.layout}] : [], true);
        } else {
          const result = home ? await client.home(signal) : await client.list(signal);
          show(result.rows.map(({endsAt, layout}) => ({endsAt, layout})), false);
        }
      } catch (error) {
        if (!signal.aborted) setView(link && error && typeof error === 'object' && 'status' in error && error.status === 404 ? 'missing' : 'failed');
      }
    }

    // Defer consumption until React's development setup/cleanup probe is complete.
    queueMicrotask(load);
    window.addEventListener('pagehide', hide);
    if (!home) window.addEventListener('hashchange', navigate);
    return () => {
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
