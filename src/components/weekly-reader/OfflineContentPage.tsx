'use client';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AlertDialog} from '@hallelujahhomechurch/ui';
import {useAccountIdentity} from '@/components/layout/AccountControl';
import {isWeeklyReaderEnabled} from '@/features/weekly-reader/enabled';
import {getOfflineIdentity, readOfflineRemovalSnapshot, listOfflineSaves, readOfflineSave, watchOfflineEdition, removeOfflineSave, supportsOfflineReader, type OfflineRemovalSnapshot, type OfflineSaveSummary} from '@/features/weekly-reader/offline-store';
import {watchOfflineAccount} from '@/features/weekly-reader/offline-session';
import type {Locale} from '@/i18n/locales';
import {localeLabels} from '@/i18n/locales';
import type {ReaderMessages} from './ReaderToolbar';
import type {OfflineAccess} from '@/features/weekly-reader/offline-access';
import {offlineListCopy} from './offlineListCopy';
import './reader.css';

export type BulletinSeriesLabels = {general: string; children: string};

export function OfflineContentPage({locale, messages: m, seriesLabels}: {locale: Locale; messages: ReaderMessages; seriesLabels: BulletinSeriesLabels}) {
  const accountId = useAccountIdentity();
  return <OfflineContentList key={accountId ?? ''} accountId={accountId} locale={locale} messages={m} seriesLabels={seriesLabels}/>;
}

function OfflineContentList({accountId, locale, messages: m, seriesLabels}: {accountId: string | null; locale: Locale; messages: ReaderMessages; seriesLabels: BulletinSeriesLabels}) {
  type Row = {save: OfflineSaveSummary; status: OfflineAccess};
  type Listing = 'loading' | 'unsupported' | 'owner' | 'error' | Row[];
  const copy = offlineListCopy[locale];
  const enabled = isWeeklyReaderEnabled();
  const [listing, setListing] = useState<Listing>('loading');
  const [removeFailed, setRemoveFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [decision, setDecision] = useState<{save: OfflineSaveSummary; snapshot: OfflineRemovalSnapshot; index: number} | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false), generation = useRef(0), mounted = useRef(false);
  const list = useRef<HTMLElement>(null);
  const focusIndex = useRef<number | null>(null);
  useLayoutEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const request = generation.current;
    const stops: (() => void)[] = [];
    const current = () => active && request === generation.current;
    const reload = () => {if (current()) setRefresh(value => value + 1);};
    async function load(): Promise<Listing> {
      if (!supportsOfflineReader()) return 'unsupported';
      stops.push(watchOfflineAccount(() => {
        if (!current()) return;
        generation.current++;
        pending.current = false;
        focusIndex.current = null;
        setDecision(null);
        setBusy(false);
        setRemoveFailed(false);
        setListing('loading');
        setRefresh(value => value + 1);
      }));
      const owner = await getOfflineIdentity();
      if (!owner.accountId || accountId && owner.accountId !== accountId) return 'owner';
      const saved = await listOfflineSaves(owner.accountId);
      if (!current() || saved.some(save => save.selector.accountId !== owner.accountId)) return 'owner';
      for (const save of saved) stops.push(watchOfflineEdition(save.selector, reload));
      const rows = await Promise.all(saved.map(async (save): Promise<Row> => ({
        save, status: (await readOfflineSave(save.selector))?.status ?? 'unavailable'
      })));
      const latest = await getOfflineIdentity();
      if (owner.accountId !== latest.accountId || owner.epoch !== latest.epoch) return 'owner';
      return rows;
    }
    void load().then(result => {if (current()) setListing(result);}, () => {if (current()) setListing('error');});
    const restored = (event: PageTransitionEvent) => {if (event.persisted) reload();};
    window.addEventListener('pageshow', restored);
    return () => {active = false; stops.forEach(stop => stop()); window.removeEventListener('pageshow', restored);};
  }, [accountId, enabled, refresh]);

  useEffect(() => {
    if (decision || busy || listing === 'loading' || focusIndex.current === null) return;
    const frame = requestAnimationFrame(() => {
      const buttons = list.current?.querySelectorAll<HTMLButtonElement>('li button');
      const adjacent = buttons?.[Math.min(focusIndex.current ?? 0, buttons.length - 1)];
      const fallback = list.current?.querySelector<HTMLElement>('[data-list-result]');
      (adjacent ?? fallback)?.focus();
      focusIndex.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [listing, busy, decision]);

  function recheck(index: number, failed: boolean) {
    focusIndex.current = index;
    setRemoveFailed(failed);
    setListing('loading');
    setRefresh(value => value + 1);
  }
  async function remove(save: OfflineSaveSummary, index: number) {
    if (pending.current || decision) return;
    const request = generation.current;
    pending.current = true; setBusy(true); setRemoveFailed(false);
    try {
      const snapshot = await readOfflineRemovalSnapshot(save.selector);
      if (!mounted.current || request !== generation.current) return;
      if (snapshot.accountId !== save.selector.accountId || snapshot.documentId !== save.documentId || snapshot.revision !== save.revision) throw new Error('offline_replica_changed');
      setDecision({save, snapshot, index});
    } catch {if (mounted.current && request === generation.current) recheck(index, true);}
    finally {if (mounted.current && request === generation.current) {pending.current = false; setBusy(false);}}
  }
  async function confirmRemoval() {
    if (!decision || pending.current) return;
    const request = generation.current;
    pending.current = true; setBusy(true);
    try {
      await removeOfflineSave(decision.save.selector, decision.snapshot);
      if (mounted.current && request === generation.current) recheck(decision.index, false);
    } catch {if (mounted.current && request === generation.current) recheck(decision.index, true);}
    finally {if (mounted.current && request === generation.current) {setDecision(null); pending.current = false; setBusy(false);}}
  }
  const label = ({selector}: OfflineSaveSummary) => `${selector.issueNumber} · ${seriesLabels[selector.series]} · ${localeLabels[selector.contentLocale]}`;
  return <main className="weekly-reader reader-offline-page" ref={list}>
    <AlertDialog isOpen={!!decision} title={decision ? `${m.removeOffline} · ${label(decision.save)}` : m.removeOffline}
      description={<span ref={node => {const overlay = node?.closest<HTMLElement>('.hhc-modal-overlay'); if (overlay) overlay.dataset.readerExit = '';}}>{decision?.snapshot.pending ? m.unsyncedWarning : m.offlineRemoveConfirm}</span>}
      cancelLabel={m.noteCancel} closeLabel={m.close} confirmLabel={m.removeOffline} confirmVariant="danger" onConfirm={confirmRemoval}
      onOpenChange={open => {
        if (!open && !pending.current && decision) {
          const current = Array.isArray(listing) ? listing.findIndex(row => row.save.documentId === decision.save.documentId) : -1;
          focusIndex.current = current < 0 ? decision.index : current;
          setDecision(null);
        }
      }}/>
    <a className="reader-back" href={`/${locale}/literature-ministry`}>{m.back}</a>
    <h1>{m.offlineContent}</h1>
    {removeFailed && listing !== 'error' ? <p role="alert">{copy.removal}</p> : null}
    {!enabled ? <p role="status">{copy.disabled}</p> :
      listing === 'error' ? <section role="alert"><p>{m.offlineInitError}</p><button data-list-result type="button" onClick={() => recheck(0, false)}>{m.retry}</button></section> :
      typeof listing === 'string' ? <p role="status" data-list-result tabIndex={-1}>{listing === 'loading' ? m.loading : copy[listing]}</p> :
      !listing.length ? <p role="status" data-list-result tabIndex={-1}>{m.offlineEmpty}</p> :
      <ul className="reader-offline-list">{listing.map(({save, status}, index) => <li key={`${save.documentId}:${save.revision}`}>
        <a href={`/${locale}/literature-ministry/${save.selector.issueNumber}/read/${save.selector.series}/${save.selector.contentLocale}`}>{label(save)}</a>
        <p>{m.offlineRevision} {save.revision} · {m.offlineSize} {new Intl.NumberFormat(locale, {maximumFractionDigits: 1}).format(save.size / 1024)} KB</p>
        <p>{m.offlineExpiry} {new Intl.DateTimeFormat(locale, {dateStyle: 'short', timeStyle: 'short'}).format(new Date(save.offlineValidUntil))}</p>
        {status !== 'available' ? <p>{status === 'expired' ? copy.expired : m.offlineLocked}</p> : null}
        <button type="button" aria-label={`${m.removeOffline} · ${label(save)}`} disabled={busy || !!decision} onClick={() => void remove(save, index)}>{m.removeOffline}</button>
      </li>)}</ul>}
  </main>;
}
