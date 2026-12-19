'use client';

import {useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties} from 'react';
import {siteBarRef, useAccountBreakpoint} from './useSiteBar';
import {useScrollChrome} from './useScrollChrome';
import Link from 'next/link';
import {NavigationPendingIndicator} from '@/components/ui/NavigationPendingIndicator';
import Image from 'next/image';
import {BookOpenText, CalendarDays, ClipboardList, Newspaper, PlaySquare, UsersRound} from 'lucide-react';
import {useTranslations} from 'next-intl';
import {VideoSearchField} from '@/features/member-videos/VideoSearchField';
import {videoPublicIdPattern} from '@/features/member-videos/share';
import {OrganizationsSearch, useOrganizationsSearch} from '@/features/organizations/OrganizationsSearch';
import type {AccountSessionClient} from '@hallelujahhomechurch/account-client';
import type {SiteLayout} from '@/features/site-layout/types';
import type {Locale} from '@/i18n/locales';
import {isIPhoneDevice, isStandaloneWebApp} from '@/lib/pwa-capabilities';
import {bookingSiteUrlForBrowser} from '@/lib/account-origin';
import {StatementStrip} from '@/components/statements/StatementStrip';
import {AccountControlScope, AccountControlView, useNavigationPresentation, useAccountAuth, useAccountIdentity, useVideoAccess} from './AccountControl';

export type SiteHeaderProps = {
  layout: SiteLayout;
  locale: Locale;
  pathname: string;
  sessionClient?: AccountSessionClient;
  showNavigation?: boolean;
  searchQuery?: string;
};

const subscribeToStandaloneMode = () => () => undefined;
const getIPhoneStandaloneSnapshot = () => isIPhoneDevice() && isStandaloneWebApp();
const getServerStandaloneSnapshot = () => false;

const icons = {
  about: UsersRound,
  news: Newspaper,
  'literature-ministry': BookOpenText,
  'member-videos': PlaySquare
};

export function SiteHeader(props: SiteHeaderProps) {
  const t = useTranslations('site');
  const accountLabels = t.raw('account');
  return <AccountControlScope client={props.sessionClient} labels={accountLabels}><SiteHeaderContent {...props} /></AccountControlScope>;
}

function SiteHeaderContent({layout, locale, pathname, showNavigation = true, searchQuery = ''}: SiteHeaderProps) {
  const t = useTranslations('site');
  const homeHref = `/${locale}`;
  const navigation = useNavigationPresentation();
  const canManageOrganizations = navigation.sources.operations?.ids.includes('organizations') === true;
  const owner = useAccountIdentity();
  const {status} = useAccountAuth();
  const isGuest = status === 'anonymous';
  const videoAccess = useVideoAccess();
  const organizationsSearch = useOrganizationsSearch();
  const bookingUrl = isGuest ? bookingSiteUrlForBrowser() : null;
  const mobileAccountLabel = t({checking: 'account.checking', unavailable: 'account.retry', anonymous: 'account.signIn', authenticated: 'nav.my'}[status]);
  const canReadBulletin = navigation.sources.operations?.ids.includes('literature-ministry') === true;
  const canWatchVideo = navigation.sources.operations?.ids.includes('member-videos') === true;
  const registration = {key: 'registrations', label: t('nav.registrations'), href: `/${locale}/registrations`, icon: ClipboardList};
  const navItems = [
    ...layout.header.filter(({key, visible}) => visible && (key !== 'literature-ministry' || canReadBulletin)).map((item) => ({...item, icon: icons[item.key]})),
    ...(process.env.NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED === 'true' && canWatchVideo ? [{key: 'member-videos', label: t('nav.memberVideos'), href: `/${locale}/member-videos`, visible: true, icon: PlaySquare}] : []),
    ...(canManageOrganizations ? [{key: 'organizations', label: t('nav.organizations'), href: `/${locale}/organizations`, visible: true, icon: UsersRound}] : [])
  ];
  const mobileNavItems = [
    navItems.find(item => item.key === 'literature-ministry') ?? navItems.find(item => item.key === 'news'),
    navItems.find(item => item.key === 'member-videos') ?? navItems.find(item => item.key === 'about'),
    navItems.find(item => item.key === 'organizations')
  ].filter((item): item is typeof navItems[number] => Boolean(item));
  const accountColumn = mobileNavItems.length + (bookingUrl ? 3 : 2);
  const videoRoot = `/${locale}/member-videos`;
  const shortVideoPage = pathname.startsWith('/video/') && videoPublicIdPattern.test(pathname.slice('/video/'.length));
  const unavailableShare = shortVideoPage && (isGuest || videoAccess === 'denied');
  const videoWatchPage = (shortVideoPage && !unavailableShare) || (pathname.startsWith(`${videoRoot}/`) && pathname !== `${videoRoot}/`) || ((pathname === videoRoot || pathname === `${videoRoot}/`) && Boolean(searchQuery.trim()));
  const videoSearchEnabled = (shortVideoPage && !unavailableShare) || pathname === videoRoot || pathname.startsWith(`${videoRoot}/`);
  const memberSearchEnabled = organizationsSearch?.available && pathname.startsWith(`/${locale}/organizations/`);
  const searchKey = videoSearchEnabled || memberSearchEnabled ? `${owner}:${pathname}:${searchQuery}` : null;
  const [searchState, setSearchState] = useState({key: searchKey, open: false});
  if (searchState.key !== searchKey) setSearchState({key: searchKey, open: false});
  const searchOpen = searchState.open && searchState.key === searchKey;
  const rowRef = useRef<HTMLDivElement>(null);
  const brandRef = useRef<HTMLAnchorElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const mobileAccountRef = useRef<HTMLDivElement>(null);
  const menuKey = useAccountBreakpoint(accountRef, mobileAccountRef);
  const contentStart = useRef<HTMLSpanElement>(null);
  function skipNavigation() {
    const start = contentStart.current;
    if (!start) return;
    const main = Array.from((start.closest('[data-locale]') ?? document).querySelectorAll('main'))
      .find(node => !node.closest('[hidden], [inert], [aria-hidden="true"]') && node.checkVisibility?.() !== false);
    const target = main ?? start;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({preventScroll: true});
    target.scrollIntoView?.({block:'start'});
  }
  const [searchLayout, setSearchLayout] = useState({replaceNav: false, start: 0, end: 0});
  useLayoutEffect(() => {
    const row = rowRef.current, brand = brandRef.current, nav = navRef.current, account = accountRef.current;
    if (!row || !brand || !account) return;
    let active = true;
    const measure = () => {
      if (!active) return;
      const bounds = row.getBoundingClientRect(), brandBounds = brand.getBoundingClientRect(), accountBounds = account.getBoundingClientRect();
      const next = {replaceNav: Boolean(nav && nav.getBoundingClientRect().right + 16 > accountBounds.left - 16 - 340), start: brandBounds.right - bounds.left + 16, end: bounds.right - accountBounds.left + 16};
      setSearchLayout(previous => previous.replaceNav === next.replaceNav && previous.start === next.start && previous.end === next.end ? previous : next);
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const element of [row, brand, nav, account]) if (element) observer?.observe(element);
    queueMicrotask(measure);
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    return () => {active = false; observer?.disconnect(); window.removeEventListener('resize', measure);};
  }, [locale, navItems.length, bookingUrl, registration.label]);

  const bookingLabel = t('account.booking');
  const desktopNavLinkClassName = 'relative inline-flex items-center px-4 font-semibold tracking-[0.02em] after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:scale-x-0 after:bg-primary hover:text-primary hover:after:scale-x-100';
  const isActive = (href: string) => pathname === href || (href !== homeHref && pathname.startsWith(`${href}/`));
  const chromeRef=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const chrome=chromeRef.current;if(!chrome)return;
    const measure=()=>{
      const height=chrome.getBoundingClientRect().height,viewportHeight=window.visualViewport?.height??window.innerHeight;
      document.documentElement.style.setProperty('--site-top-chrome-height',`${height}px`);
      document.documentElement.style.setProperty('--site-watch-position',viewportHeight-height-window.innerWidth*9/16>=160?'sticky':'static');
    };
    window.addEventListener('resize',measure);window.visualViewport?.addEventListener('resize',measure);
    measure();const observer=typeof ResizeObserver==='function'?new ResizeObserver(measure):null;observer?.observe(chrome);
    return()=>{observer?.disconnect();window.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('resize',measure);document.documentElement.style.removeProperty('--site-top-chrome-height');document.documentElement.style.removeProperty('--site-watch-position');};
  },[]);
  const {visible: mobileChromeVisible} = useScrollChrome({resetKey: pathname, blocked: searchOpen, watchPlayback: videoWatchPage});
  const iphoneStandalone = useSyncExternalStore(
    subscribeToStandaloneMode,
    getIPhoneStandaloneSnapshot,
    getServerStandaloneSnapshot
  );
  return (
    <>
      {showNavigation && <button type="button" tabIndex={0} className="site-skip" onClick={skipNavigation}>{t('nav.skip')}</button>}
      <div ref={chromeRef} className="site-top-chrome sticky top-0 z-10" data-mobile-hidden={!mobileChromeVisible}>
        <header data-search-open={searchOpen} data-search-replaces-nav={searchLayout.replaceNav} className="site-header border-b border-line/70 backdrop-blur-xl" data-iphone-standalone={iphoneStandalone || undefined}>
          <div ref={rowRef} style={{'--site-search-start': `${searchLayout.start}px`, '--site-search-end': `${searchLayout.end}px`} as CSSProperties} className="site-header-row relative flex min-h-[76px] w-full items-center gap-6 px-6 max-[768px]:min-h-[68px] max-[768px]:px-4">
            <Link ref={brandRef} href={videoWatchPage ? videoRoot : homeHref} aria-label={`${t(videoWatchPage ? 'nav.memberVideos' : 'nav.home')} · ${layout.siteName}`} className="site-header-brand relative inline-flex min-h-11 min-w-max items-center gap-2.5 max-[768px]:min-w-0 max-[768px]:flex-1">
              <span className="grid size-10 shrink-0 place-items-center max-[768px]:size-9" aria-hidden="true">
                <Image src="/assets/brand/logo.png" alt="" width={40} height={40} className="h-full w-full object-contain" />
              </span>
              <span className="site-header-wordmark grid min-w-0 gap-0.5 leading-none">
                <strong className="truncate text-[19px] font-medium tracking-[0.02em] text-[var(--hhc-brand-ui)] max-[768px]:text-[17px]">{layout.siteName}</strong>
                {locale !== 'en' ? (
                  <small className="text-[9px] font-extrabold uppercase tracking-[0.02em] text-[var(--hhc-brand-muted)] max-[768px]:text-[8px]">
                    {layout.englishName}
                  </small>
                ) : null}
              </span>
              <NavigationPendingIndicator/>
            </Link>
            {showNavigation ? <nav
              ref={navRef}
              id="site-navigation"
              className="absolute left-1/2 top-0 flex h-full w-max whitespace-nowrap -translate-x-1/2 items-stretch max-[768px]:hidden"
              aria-label={t('nav.primary')}
            >
                {navItems.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive(item.href) ? 'page' : undefined}
                    data-active={isActive(item.href) ? 'true' : undefined}
                    className={`${desktopNavLinkClassName} data-[active=true]:text-primary data-[active=true]:after:scale-x-100`}
                  >
                    {item.label}
                    {item.href.startsWith('/')&&!item.href.startsWith('//')?<NavigationPendingIndicator/>:null}
                  </Link>
                ))}
                <Link href={registration.href} aria-current={isActive(registration.href) ? 'page' : undefined} data-active={isActive(registration.href) || undefined} className={desktopNavLinkClassName + ' data-[active=true]:text-primary data-[active=true]:after:scale-x-100'}>
                  {registration.label}<NavigationPendingIndicator/>
                </Link>
                {bookingUrl ? <a href={bookingUrl} className={desktopNavLinkClassName}>{bookingLabel}</a> : null}
            </nav> : null}
            <div className="site-header-controls ml-auto flex shrink-0 items-center gap-4">
              {(memberSearchEnabled || videoSearchEnabled) && <div className="site-header-search">
                {memberSearchEnabled
                  ? <OrganizationsSearch key={searchKey} onExpandedChange={open => setSearchState({key: searchKey, open})}/>
                  : <VideoSearchField key={searchKey} locale={locale} query={searchQuery} isLibrary={pathname === videoRoot}
                      label={t('search.video.label')} submitLabel={t('search.submit')} clearLabel={t('search.clear')}
                      closeLabel={t('search.close')} placeholder={t('search.video.placeholder')}
                      onExpandedChange={open => setSearchState({key: searchKey, open})}/>}
              </div>}
              <div ref={accountRef} className="site-header-account shrink-0" data-mobile-retained={!showNavigation}><AccountControlView key={menuKey} locale={locale} /></div>
            </div>
          </div>
        </header>
        <StatementStrip />
      </div>
      {showNavigation ? <nav ref={siteBarRef} className="site-mobile-tab-bar" style={{gridTemplateColumns: `repeat(${accountColumn}, minmax(0, 1fr))`}} aria-label={t('nav.menu')} data-mobile-hidden={iphoneStandalone && !mobileChromeVisible} data-iphone-standalone={iphoneStandalone || undefined}>
        {mobileNavItems.map((item, index) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link className="relative" key={item.href} href={item.href} aria-current={active ? 'page' : undefined} data-active={active || undefined} style={{gridColumn: index + 1, gridRow: 1}}>
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
              {item.href.startsWith('/')&&!item.href.startsWith('//')?<NavigationPendingIndicator/>:null}
            </Link>
          );
        })}
        {bookingUrl ? <a href={bookingUrl} style={{gridColumn: accountColumn - 2, gridRow: 1}}>
          <CalendarDays aria-hidden="true" />
          <span>{bookingLabel}</span>
        </a> : null}
        <Link href={registration.href} aria-current={isActive(registration.href) ? 'page' : undefined} data-active={isActive(registration.href) || undefined} style={{gridColumn: accountColumn - 1, gridRow: 1}}>
          <ClipboardList aria-hidden="true" />
          <span>{registration.label}</span>
          <NavigationPendingIndicator/>
        </Link>
        <div ref={mobileAccountRef} className="site-mobile-account" data-label={mobileAccountLabel} style={{gridColumn: accountColumn, gridRow: 1}}>
          <AccountControlView key={menuKey} locale={locale} menuLabel={mobileAccountLabel} />
          <span aria-hidden="true">{mobileAccountLabel}</span>
        </div>
      </nav> : null}
      {showNavigation && <span ref={contentStart} className="site-content-start" tabIndex={-1}/>}
    </>
  );
}
