import {useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode, type RefObject} from 'react';
import {ReaderIconButton as IconButton} from './ReaderIconButton';
import {useRouter} from 'next/navigation';
import {Home, X} from 'lucide-react';
import {addTab, closeTab, readTabs, writeTabs, tabHref, tabKey, type ReaderTab} from '@/features/weekly-reader/workspace';
import type {Locale} from '@/i18n/locales';
import type {ReaderMessages} from './ReaderToolbar';

export function ReaderTabs({documentNavigation, accountId, locale, current, title, messages: m, beforeNavigate, beforeLeave, search, headerRef}: {documentNavigation?: boolean; accountId: string; locale: Locale; current: ReaderTab; title?: string; messages: ReaderMessages; beforeNavigate?: () => Promise<boolean>; beforeLeave?: () => Promise<boolean>; search?: ReactNode; headerRef?: RefObject<HTMLElement | null>}) {
  const router = useRouter();
  const [routing,startNavigation] = useTransition();
  const [tabs, setTabs] = useState<ReaderTab[]>([current]);
  const [busyBinding, setBusyBinding] = useState<string | null>(null);
  const navigationGeneration = useRef(0);
  const tabList = useRef<HTMLElement>(null);
  const pendingReveal = useRef(true);
  const key = tabKey(current);
  const binding = `${accountId}:${key}`, busy = routing || busyBinding === binding;
  useEffect(() => () => {navigationGeneration.current++;}, [accountId, key]);
  const {issueNumber, series, contentLocale} = current;
  useEffect(() => {
    const next = addTab(readTabs(accountId), {issueNumber, series, contentLocale, title});
    writeTabs(accountId, next);
    const frame = requestAnimationFrame(() => {pendingReveal.current = true; setTabs(next);});
    return () => cancelAnimationFrame(frame);
  }, [accountId, issueNumber, series, contentLocale, title]);
  useLayoutEffect(() => {
    const nav = tabList.current;
    const revealActive = () => {
      const active = nav?.querySelector<HTMLElement>('.reader-tab[data-active]');
      if (!nav || !active) return;
      const bounds = nav.getBoundingClientRect(), tab = active.getBoundingClientRect();
      if (!bounds.width) return;
      // Scroll only the tab strip; scrollIntoView can move the reading viewport too.
      if (tab.left < bounds.left || tab.width > bounds.width) nav.scrollLeft += tab.left - bounds.left;
      else if (tab.right > bounds.right) nav.scrollLeft += tab.right - bounds.right;
    };
    if (pendingReveal.current) {revealActive(); pendingReveal.current = false;}
    window.addEventListener('resize', revealActive);
    return () => window.removeEventListener('resize', revealActive);
  }, [tabs, key]);
  const offlineList = `/${locale}/literature-ministry/offline`;
  const home = documentNavigation ? offlineList : `/${locale}/literature-ministry?mode=online`;
  const homeLabel = documentNavigation ? m.offlineContent : m.home;
  async function navigate(href: string, next?: ReaderTab[]) {
    if (busy) return;
    const generation = navigationGeneration.current;
    setBusyBinding(binding);
    try {
      const guard = href === home ? beforeLeave ?? beforeNavigate : beforeNavigate;
      if (guard && !await guard()) return;
      if (generation !== navigationGeneration.current) return;
      if (next) {writeTabs(accountId, next); setTabs(next);}
      if (documentNavigation || !navigator.onLine) window.location.assign(href === home ? offlineList : href);
      else startNavigation(() => router.push(href));
    } finally {if (generation === navigationGeneration.current) setBusyBinding(null);}
  }
  return <header ref={headerRef} className="reader-tabbar">
    <IconButton variant="ghost" icon={<Home size={21} aria-hidden="true"/>} aria-label={homeLabel} title={homeLabel} data-reader-exit isDisabled={busy} onPress={() => void navigate(home)}/>
    <nav ref={tabList} className="reader-tabs" aria-label={m.openBulletins}>
      {tabs.map(tab => {
        const id = tabKey(tab), active = id === key;
        const label = `${tab.issueNumber} · ${tab.series === 'children' ? m.childrenEdition : m.generalEdition} · ${tab.contentLocale}`;
        return <div key={id} className="reader-tab" data-active={active || undefined}>
          <a href={tabHref(locale, tab)} aria-current={active ? 'page' : undefined} title={active && title ? title : tab.title ?? m.loading} onClick={event => {event.preventDefault(); if (!active) void navigate(tabHref(locale, tab));}}>
            {active && title ? <h1 lang={tab.contentLocale}>{title}</h1> : tab.title ?? m.loading}
          </a>
          <IconButton variant="ghost" icon={<X size={16} aria-hidden="true"/>} aria-label={`${m.closeTab} ${label}`} title={m.closeTab} data-reader-exit={active && tabs.length === 1 || undefined} isDisabled={busy} onPress={() => {
            const result = closeTab(tabs, key, id);
            if (active) void navigate(result.active ? tabHref(locale, result.active) : home, result.tabs);
            else {writeTabs(accountId, result.tabs); setTabs(result.tabs);}
          }}/>
        </div>;
      })}
    </nav>
    {search}
  </header>;
}
