'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {PageNavigation} from '@/components/ui/PageNavigation';
import {WeeklyFilters, type ArchiveControlsMessages, type ArchiveFilters} from './WeeklyArchiveControls';
import {WeeklyArchiveSkeleton, WeeklyLatestSkeleton} from './WeeklyLoading';
import {Tabs} from '@hallelujahhomechurch/ui';
import {Button} from '@/components/ui/Button';
import {DownloadButton} from '@/components/ui/DownloadButton';
import {createWeeklyBulletinApi, type WeeklyBulletinApi} from '@/features/weekly/api';
import {formatIssueNumber, resolveWeeklyCopy, weeklyPdfNotice} from '@/features/weekly/format';
import {readerUrl, resolveEdition} from '@/features/weekly/resolve-edition';
import {validIssueNumber, weeklyEntryTarget, targetQuery, type WeeklyEntryTarget} from '@/features/weekly/entry-target';
import {isWeeklyReaderEnabled} from '@/features/weekly-reader/enabled';
import {weeklyEditionLabels, type WeeklyIssue, type WeeklyIssuePage} from '@/features/weekly/types';
import type {Locale} from '@/i18n/locales';
import {useAccountIdentity, useBulletinAccess, useBulletinAuthorization} from '@/components/layout/AccountControl';
import {captureHandledError} from '@/lib/observability';
import type {BulletinSeries} from '@hallelujahhomechurch/preferences';

type WeeklyArchiveMessages = ArchiveControlsMessages & {
  eyebrow: string;
  archiveTitle: string;
  archiveIntro: string;
  latestLabel: string;
  general: string;
  children: string;
  allIssuesTitle: string;
  paginationNote: string;
  loading: string;
  downloading: string;
  downloadReady: string;
  downloadError: string;
  loadError: string;
  retry: string;
  empty: string;
  readOnline: string;
  downloadPdf: string;
  onlineUnavailable: string;
  pdfUnavailable: string;
  pdfFallback: string;
};

type WeeklyArchiveProps = {locale: Locale; messages: WeeklyArchiveMessages};
type EntryMode = 'online' | 'pdf';

function getPageValue(value: string | null) {
  return value && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : 1;
}

function getPageHref(locale: Locale, series: BulletinSeries, page: number, mode: EntryMode, target?: WeeklyEntryTarget | null, filters?: ArchiveFilters) {
  const params = target ? targetQuery(target) : new URLSearchParams({series});
  if (page > 1) params.set('page', String(page));
  if (mode === 'online') params.set('mode', mode);
  if (!target && filters?.year) params.set('year', String(filters.year));
  if (!target && filters?.issue) params.set('issue', String(filters.issue));
  return `/${locale}/literature-ministry?${params}`;
}

export function WeeklyArchive({locale, messages}: WeeklyArchiveProps) {
  const accountId = useAccountIdentity();
  const bulletinAccess = useBulletinAccess();
  const authorization = useBulletinAuthorization();
  const api = useMemo(() => createWeeklyBulletinApi(authorization), [authorization]);
  const editions = bulletinAccess.editions;
  const canRead = bulletinAccess.status === 'available' && editions.length > 0;
  const searchParams = useSearchParams();
  const target = useMemo(() => weeklyEntryTarget(searchParams), [searchParams]);
  const targeted = target !== undefined;
  const targetIssueNumber = target?.issueNumber;
  const targetLocale = target?.locale;
  const targetAvailable = target !== null && (!target || editions.some(edition => edition.series === target.series && edition.locale === target.locale));
  const router = useRouter();
  const readerEnabled = isWeeklyReaderEnabled();
  const mode: EntryMode = readerEnabled && searchParams.get('mode') === 'online' ? 'online' : 'pdf';
  const availableSeries = useMemo(() => (['general', 'children'] as const).filter((value) => editions.some((edition) => edition.series === value)), [editions]);
  const requestedSeries = searchParams.get('series');
  const series = target?.series ?? (availableSeries.includes(requestedSeries as BulletinSeries) ? requestedSeries as BulletinSeries : availableSeries[0]);
  const locales = useMemo(() => editions.filter((edition) => edition.series === series && (!targetLocale || edition.locale === targetLocale)).map((edition) => edition.locale), [editions, series, targetLocale]);
  const page = target ? 1 : getPageValue(searchParams.get('page'));
  const yearParam = searchParams.get('year');
  const issueParam = searchParams.get('issue');
  const year = !targeted && yearParam && /^[1-9]\d{3}$/.test(yearParam) ? Number(yearParam) : undefined;
  const issue = !targeted && issueParam && validIssueNumber(issueParam) ? Number(issueParam) : undefined;
  const filters = {year, issue};
  const [retryKey, setRetryKey] = useState(0);
  const latestKey = `${accountId}:${series}:${mode}:${locales.join(',')}:${retryKey}`;
  const archiveKey = `${latestKey}:${page}:${targeted}:${targetIssueNumber ?? issue ?? ''}:${year ?? ''}`;
  const [latestResult, setLatestResult] = useState<{
    key: string;
    state: 'ready' | 'error';
    issue: WeeklyIssue | null;
  } | null>(null);
  const [archiveResult, setArchiveResult] = useState<{
    key: string;
    state: 'ready' | 'error';
    archive: WeeklyIssuePage | null;
  } | null>(null);
  const latestState = latestResult?.key === latestKey ? latestResult.state : 'loading';
  const latestIssue = latestResult?.key === latestKey ? latestResult.issue : null;
  const archiveState = archiveResult?.key === archiveKey ? archiveResult.state : 'loading';
  const archive = archiveResult?.key === archiveKey ? archiveResult.archive : null;

  useEffect(() => {
    if (!canRead || !series || !targetAvailable || targeted) return;
    const controller = new AbortController();
    api.fetchLatest(series, locales, controller.signal, mode)
      .then((value) => {
        if (controller.signal.aborted) return;
        setLatestResult({key: latestKey, state: 'ready', issue: value});
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          captureHandledError(error, {operation: 'weekly.latest', tags: {locale, series}});
          setLatestResult(current=>current?.key===latestKey&&current.state==='ready'?current:{key:latestKey,state:'error',issue:null});
        }
      });
    return () => controller.abort();
  }, [api, canRead, latestKey, locale, locales, mode, series, targetAvailable, targeted]);

  useEffect(() => {
    if (!canRead || !series || !targetAvailable) return;
    const controller = new AbortController();
    const query = targeted
      ? {page, pageSize: 1, issueNumber: targetIssueNumber}
      : {page, pageSize: 12, issueNumber: issue, mode, year};
    api.fetchArchive(series, locales, query, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setArchiveResult({key: archiveKey, state: 'ready', archive: value});
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          captureHandledError(error, {operation: 'weekly.archive', tags: {locale, page, series}});
          setArchiveResult(current=>current?.key===archiveKey&&current.state==='ready'?current:{key:archiveKey,state:'error',archive:null});
        }
      });
    return () => controller.abort();
  }, [api, archiveKey, canRead, issue, locale, locales, mode, page, series, targetAvailable, targeted, targetIssueNumber, year]);

  const title = useRef<HTMLHeadingElement>(null);
  const navigation = useRef<'list' | 'history' | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const clickedPage = useRef<string | null>(null);
  const positions = useRef(new Map<string, {top: number; pager: string | null}>());
  const rememberList = (pager: string | null) => {
    positions.current.set(archiveKey, {top: window.scrollY, pager});
    navigation.current = 'list';
  };
  useEffect(() => {
    const onPopState = () => { navigation.current = 'history'; };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(() => {
    if (!series || targeted || archiveState === 'loading') return;
    if (archive && page > archive.totalPages) {
      router.replace(getPageHref(locale, series, archive.totalPages, mode, null, {year, issue}), {scroll: false});
      return;
    }
    const action = navigation.current;
    navigation.current = null;
    if (action === 'list') {
      title.current?.focus({preventScroll: true});
      title.current?.scrollIntoView?.({block: 'start'});
    } else if (action === 'history') {
      const saved = positions.current.get(archiveKey);
      if (!saved) return;
      window.scrollTo(0, saved.top);
      const root = list.current;
      if (!saved.pager || !root || (document.activeElement !== document.body && !root.contains(document.activeElement))) return;
      // The loading skeleton replaces the pager, so resolve the original control again.
      const control = saved.pager === messages.jumpToPage
        ? root.querySelector<HTMLButtonElement>('nav button[aria-haspopup="listbox"]')
        : Array.from(root.querySelectorAll<HTMLAnchorElement>('nav a')).find(link => link.getAttribute('aria-label') === saved.pager);
      control?.focus({preventScroll: true});
    }
  }, [archive, archiveKey, archiveState, issue, locale, messages.jumpToPage, mode, page, router, series, targeted, year]);

  if (!canRead || !series) return null;
  if (!targetAvailable) return <section className="shell py-6"><p role="status">{messages.empty}</p><Button href={`/${locale}/literature-ministry`} variant="outline">{messages.allIssuesTitle}</Button></section>;

  const navigate = (nextPage: number, nextFilters: ArchiveFilters, pager: string | null = null) => {
    if (nextPage === page && nextFilters.issue === issue && nextFilters.year === year) return;
    rememberList(pager);
    router.push(getPageHref(locale, series, nextPage, mode, null, nextFilters), {scroll: false});
  };
  const latestIssueLabel = formatIssueNumber(locale, latestIssue?.issueNumber);
  const latestCopy = latestIssue ? resolveEdition({uiLocale: locale, series, authorizedEditions: editions, publishedEditions: latestIssue.versions})?.version ?? resolveWeeklyCopy(latestIssue, locale) : null;

  const content = (entryMode: EntryMode) => (
    <div className="grid gap-6">
        {!target ? <aside className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-5 rounded-[14px] border border-panel-border bg-panel p-6 max-[860px]:grid-cols-1" aria-labelledby="latest-weekly-title">
          <div className="min-w-0">
          <h3 id="latest-weekly-title" className="text-sm font-semibold text-muted">{messages.latestLabel}</h3>
          {latestState === 'ready' && latestIssue?.versions.length ? (
            <>
              {latestIssueLabel ? <p className="mt-3 text-[21px] font-semibold text-[var(--hhc-brand-strong)]">{latestIssueLabel}</p> : null}
              {latestCopy ? <h3 lang={latestCopy.locale} className="mt-2 text-lg font-semibold leading-snug text-ink">{latestCopy.title}</h3> : null}
              {latestCopy?.subtitle ? <p lang={latestCopy.locale} className="mt-1 text-sm leading-relaxed text-muted">{latestCopy.subtitle}</p> : null}
            </>
          ) : latestState === 'error' ? (
            <div className="mt-4 grid justify-items-start gap-4">
              <h3 className="text-[18px] font-semibold text-ink">{messages.loadError}</h3>
              <button className="inline-flex min-h-11 items-center justify-center rounded-full border border-[var(--hhc-control-border)] bg-paper px-5 font-semibold text-[var(--hhc-control)] transition hover:border-primary hover:bg-primary hover:text-primary-foreground" type="button" onClick={() => setRetryKey((value) => value + 1)}>{messages.retry}</button>
            </div>
          ) : latestState === 'loading' ? <WeeklyLatestSkeleton label={messages.loading}/> : (
              <h3 className="mt-4 text-[18px] font-semibold text-muted" aria-live="polite">{latestState === 'ready' ? messages.empty : messages.loading}</h3>
          )}
          </div>
          {latestState === 'ready' && latestIssue?.versions.length ? <VersionLinks labels={messages} mode={entryMode} locale={locale} readOnlineLabel={messages.readOnline} issue={latestIssue} workflow={api} preparingLabel={messages.downloading} readyLabel={messages.downloadReady} errorLabel={messages.downloadError} /> : null}
        </aside> : null}

      <div ref={list} onClickCapture={event => {
        // Touch navigation does not always focus the activated link.
        clickedPage.current = event.target instanceof Element ? event.target.closest('nav a')?.getAttribute('aria-label') ?? null : null;
      }}>
        <div className="mb-5 flex items-end justify-between gap-4 max-[620px]:grid">
          <h3 ref={title} tabIndex={-1} className="text-2xl font-semibold text-ink">{target ? formatIssueNumber(locale, target.issueNumber) ?? messages.latestLabel : messages.allIssuesTitle}</h3>
          {target ? <Button href={getPageHref(locale, series, 1, entryMode)} variant="outline">{messages.allIssuesTitle}</Button> : <p className="text-sm font-semibold text-muted">{messages.paginationNote}</p>}
        </div>
        {!target ? <WeeklyFilters key={`${year}:${issue}`} filters={filters} years={archive?.availableYears} messages={messages} onApply={value => navigate(1, value)}/> : null}
        <div className="grid min-h-24 gap-3">
          {archiveState === 'ready' && archive?.items.length ? archive.items.map((issue) => {
            const issueLabel = formatIssueNumber(locale, issue.issueNumber);
            const copy = resolveEdition({uiLocale: locale, series, authorizedEditions: editions, publishedEditions: issue.versions})?.version ?? resolveWeeklyCopy(issue, locale);
            return issue.versions.length ? (
              <article key={issue.id} className="grid grid-cols-[125px_minmax(0,1fr)_auto] items-center gap-x-5 gap-y-4 rounded-[14px] border border-panel-border bg-panel px-5 py-4 shadow-[inset_0_1px_0_var(--hhc-inset-highlight)] max-[860px]:grid-cols-1">
                {issueLabel ? <p className="whitespace-nowrap text-[21px] font-semibold text-[var(--hhc-brand-strong)]">{issueLabel}</p> : null}
                <div className="min-w-0">
                  {copy ? <h4 lang={copy.locale} className="text-lg font-semibold leading-snug text-ink">{copy.title}</h4> : null}
                  {copy?.subtitle ? <p lang={copy.locale} className="mt-1 text-sm leading-relaxed text-muted">{copy.subtitle}</p> : null}
                </div>
                <VersionLinks labels={messages} mode={entryMode} locale={locale} readOnlineLabel={messages.readOnline} issue={issue} workflow={api} preparingLabel={messages.downloading} readyLabel={messages.downloadReady} errorLabel={messages.downloadError} />
              </article>
            ) : null;
          }) : archiveState === 'ready' ? <p role="status" className="text-muted">{year || issue ? messages.noResults : messages.empty}</p> : archiveState === 'error' ? <div><p role="alert" className="text-muted">{messages.loadError}</p><button type="button" className="mt-3 min-h-11 rounded-full border border-panel-border px-5" onClick={() => setRetryKey(value => value + 1)}>{messages.retry}</button></div> : <WeeklyArchiveSkeleton label={messages.loading}/>}
        </div>
        {!target && archive ? (
          <PageNavigation page={page} totalPages={archive.totalPages}
            labels={{navigation: messages.paginationLabel, previous: messages.previousPage, next: messages.nextPage,
              pageLabel: messages.pageLabel, jumpToPage: messages.jumpToPage}}
            href={number => getPageHref(locale, series, number, entryMode, null, filters)}
            onNavigate={() => rememberList(clickedPage.current)} onJump={number => navigate(number, filters, messages.jumpToPage)}/>
        ) : null}
      </div>
    </div>
  );

  return (
    <section className="shell grid gap-6" aria-labelledby="weekly-archive-title">
      <header>
        <h2 id="weekly-archive-title" className="text-[clamp(28px,4vw,40px)] font-semibold leading-tight text-ink">{messages.archiveTitle}</h2>
        <p className="mt-3 max-w-[620px] text-base leading-relaxed text-muted">{messages.archiveIntro}</p>
        {availableSeries.length > 1 ? <nav aria-label={messages.eyebrow} className="mt-5 inline-flex rounded-full border border-panel-border bg-panel p-1">{availableSeries.map((value) => <a key={value} aria-current={series === value ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${series === value ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-ink'}`} href={getPageHref(locale, value, 1, mode)}>{value === 'general' ? messages.general : messages.children}</a>)}</nav> : null}
      </header>
      {!readerEnabled && searchParams.get('mode') === 'online' ? <p role="status" className="text-muted">{messages.onlineUnavailable}</p> : null}
      <Tabs label={messages.archiveTitle} selectedKey={mode} onSelectionChange={(key) => router.replace(getPageHref(locale, series, 1, key === 'pdf' ? 'pdf' : 'online', target, filters), {scroll: false})} items={[
        {id: 'pdf', label: messages.downloadPdf, content: content('pdf')},
        ...(readerEnabled ? [{id: 'online', label: messages.readOnline, content: content('online')}] : [])
      ]}/>
    </section>
  );
}

function VersionLinks({labels, mode, locale, readOnlineLabel, issue, workflow, preparingLabel, readyLabel, errorLabel}: {labels: Pick<WeeklyArchiveMessages, 'downloadPdf' | 'onlineUnavailable' | 'pdfUnavailable' | 'pdfFallback'>; mode: EntryMode; locale: Locale; readOnlineLabel: string; issue: WeeklyIssue; workflow: WeeklyBulletinApi; preparingLabel: string; readyLabel: string; errorLabel: string}) {
  const {editions} = useBulletinAccess();
  const m = labels;
  const versions = issue.versions.filter(version => editions.some(edition => edition.series === version.series && edition.locale === version.locale)
    && (mode === 'pdf' ? version.pdfPublished !== false : Boolean(readerUrl(locale, version))));
  const selected = versions[0] ? resolveEdition({uiLocale: locale, series: versions[0].series, authorizedEditions: editions, publishedEditions: versions})?.version : undefined;
  const primary = selected ?? versions[0];
  const others = versions.filter(version => version !== primary);
  const actions = (version: WeeklyIssue['versions'][number]) => {
    const href = readerUrl(locale, version);
    const label = weeklyEditionLabels[version.locale];
    return mode === 'pdf'
      ? <DownloadButton key={`${version.series}/${version.locale}`} bulletin={version} notice={weeklyPdfNotice(version, locale)} workflow={workflow} className="whitespace-nowrap px-4 text-sm" label={label} ariaLabel={`${m.downloadPdf}: ${label}`} variant="outline" preparingLabel={preparingLabel} readyLabel={readyLabel} errorLabel={errorLabel}/>
      : href ? <Button key={`${version.series}/${version.locale}`} href={href} variant="outline" className="px-4 text-sm" ariaLabel={`${readOnlineLabel}: ${label}`}>{label}</Button> : null;
  };
  return (
    <div className="grid gap-2.5">
      <div className="flex flex-wrap items-start justify-end gap-2 max-[860px]:justify-start">
        {primary ? actions(primary) : null}
        {others.map(actions)}
        {!versions.length ? <p className="text-sm text-muted">{mode === 'online' ? m.onlineUnavailable : m.pdfUnavailable}</p> : null}
      </div>
      {issue.pdfFallback ? <p role="status" className="text-sm text-muted">{m.pdfFallback}</p> : null}
    </div>
  );
}
