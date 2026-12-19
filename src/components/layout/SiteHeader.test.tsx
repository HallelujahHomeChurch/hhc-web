import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createNavigationPresentation, type AccountSessionClient} from '@hallelujahhomechurch/account-client';
import type {SiteLayout} from '@/features/site-layout/types';
import en from '@/i18n/locales/en.json';
import ja from '@/i18n/locales/ja.json';
import ko from '@/i18n/locales/ko.json';
import zhHans from '@/i18n/locales/zh-Hans.json';
import zhHant from '@/i18n/locales/zh-Hant.json';
import {AccountControlProvider, BulletinAccessGate, useAccountAuth} from './AccountControl';
import {SiteHeader} from './SiteHeader';
import {InitialLoadingBoundary} from './InitialLoadingBoundary';
import {OrganizationsGate} from '@/features/organizations/OrganizationsGate';
import {messages as organizationMessages} from '@/features/organizations/messages';

const searchRouter = vi.hoisted(() => ({push:vi.fn(), replace:vi.fn()}));
vi.mock('next/navigation',()=>({useRouter:()=>searchRouter}));

const statementStripState = vi.hoisted(() => ({active: false}));

vi.mock('@/components/statements/StatementStrip', () => ({
  StatementStrip: () => statementStripState.active ? <aside aria-label="Statement notice">Statement</aside> : null
}));

const anonymousSessionClient: AccountSessionClient = {
  getSession: async () => ({authenticated: false}),
  issueAccessToken: async () => ({accessToken: '', expiresIn: 0}),
  refreshAccessToken: async () => ({accessToken: '', expiresIn: 0}),
  logout: async () => undefined,
  logoutAll: async () => undefined
};

const accountLabels = zhHant.site.account;

const layout: SiteLayout = {
  locale: 'zh-Hant',
  siteName: '哈利路亞家教會',
  englishName: 'Hallelujah Home Church',
  copyrightHolder: '哈利路亞家教會',
  allRightsReserved: 'All rights reserved.',
  seoTitleSuffix: '哈利路亞家教會',
  seoDescriptionFallback: '在愛中建造家庭，在真理中成長',
  header: [
    {key: 'about', label: '關於我們', href: '/zh-Hant/about', visible: true},
    {key: 'news', label: '最新消息', href: '/zh-Hant/news', visible: true},
    {key: 'literature-ministry', label: '文字事工', href: '/zh-Hant/literature-ministry', visible: true}
  ],
  legal: [],
  links: {churchYoutube: 'https://youtube.com', churchFacebook: 'https://facebook.com', musicYoutube: 'https://youtube.com'},
  version: 6,
  publishedAt: '2026-08-28T18:13:22.234929Z'
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  statementStripState.active = false;
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('SiteHeader', () => {
  it('offers Booking on both guest navigations and a direct mobile sign-in', async () => {
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
      <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
    </NextIntlClientProvider>);
    const desktop = within(screen.getByRole('navigation', {name: '主要導覽'}));
    const mobile = within(screen.getByRole('navigation', {name: '選單'}));
    expect(await desktop.findByRole('link', {name: '預約'})).toHaveAttribute('href', 'https://booking-test.alive.org.tw/');
    expect(mobile.getByRole('link', {name: '預約'})).toHaveAttribute('href', 'https://booking-test.alive.org.tw/');
    expect(mobile.getByRole('button', {name: '登入'})).not.toHaveAttribute('aria-haspopup');
    expect(mobile.getByText('登入')).toBeVisible();
  });

  it.each(['zh-Hant', 'en', 'ja', 'ko'])('clears video search via the %s library brand', (locale) => {
    const messages = { 'zh-Hant': zhHant, en, ja, ko }[locale]!;
    render(<NextIntlClientProvider locale={locale} messages={messages}><SiteHeader layout={layout} locale={locale as 'en'} pathname={`/${locale}/member-videos`} searchQuery="主日" sessionClient={anonymousSessionClient} /></NextIntlClientProvider>);
    expect(screen.getAllByRole('link')[0]).toHaveAttribute('href', `/${locale}/member-videos`);
  });

  it.each([
    ['/zh-Hant/member-videos','/zh-Hant','首頁'],
    ['/zh-Hant/member-videos/','/zh-Hant','首頁'],
    ['/zh-Hant/member-videos/r1','/zh-Hant/member-videos','影音專區'],
    ['/video/aB_012-xyzQ','/zh-Hant/member-videos','影音專區'],
    ['/zh-Hant/member-videos-other','/zh-Hant','首頁'],
    ['/zh-Hant/news','/zh-Hant','首頁']
  ])('routes the brand from %s to %s',(pathname,href,label)=>{
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname={pathname} sessionClient={anonymousSessionClient}/></NextIntlClientProvider>);
    const brand=screen.getByRole('link',{name:/哈利路亞家教會/});
    expect(brand).toHaveAttribute('href',href);
    expect(brand).toHaveAttribute('aria-label',`${label} · 哈利路亞家教會`);
    expect(screen.queryByRole('link',{name:'首頁'})).not.toBeInTheDocument();
  });

  it.each(['/zh-Hant/member-videos','/video/aB_012-xyzQ'])('keeps video search available on %s before qualification resolves', async pathname => {
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname={pathname} sessionClient={{...anonymousSessionClient, getSession: () => new Promise(() => {})}} /></NextIntlClientProvider>);
    const search = screen.getByRole('button', {name: '搜尋影片'});
    fireEvent.click(search);
    const input = await screen.findByRole('searchbox', {name: '搜尋影片'});
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.change(input, {target: {value: '主日'}});
    fireEvent.click(screen.getByRole('button', {name: '關閉搜尋'}));
    expect(search).toHaveFocus();
    fireEvent.click(search);
    expect(input).toHaveValue('主日');
  });

  it('reserves center navigation only when the expanded field cannot fit beside it', async () => {
    let width = 1024;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const bounds = this.classList.contains('site-header-row') ? [0, width] : this.classList.contains('site-header-brand') ? [24, 240] : this.classList.contains('site-header-account') ? [width - 64, width - 24] : this.id === 'site-navigation' ? [width / 2 - 220, width / 2 + 220] : [0, 0];
      return {x: bounds[0], y: 0, left: bounds[0], right: bounds[1], top: 0, bottom: 76, width: bounds[1] - bounds[0], height: 76, toJSON: () => ({})};
    });
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/member-videos" sessionClient={anonymousSessionClient} /></NextIntlClientProvider>);
    const header = screen.getByRole('banner');
    await waitFor(() => expect(header).toHaveAttribute('data-search-replaces-nav', 'true'));
    fireEvent.click(screen.getByRole('button', {name: '搜尋影片'}));
    expect(header).toHaveAttribute('data-search-open', 'true');
    width = 1920;
    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(header).toHaveAttribute('data-search-replaces-nav', 'false'));
    fireEvent.click(screen.getByRole('button', {name: '關閉搜尋'}));
    expect(header).toHaveAttribute('data-search-open', 'false');
  });

  it('restores both navigation bars before session resolves without opening protected content, then removes revoked access', async () => {
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
    const cached = createNavigationPresentation({key: 'hhc:navigation:www-web', allowedIds: ['account', 'admin', 'literature-ministry', 'member-videos', 'organizations']});
    cached.identify('u1');
    cached.capture('u1')('account', ['account', 'admin']);
    cached.capture('u1')('operations', ['literature-ministry', 'member-videos', 'organizations']);
    let resolveSession!: (value: Awaited<ReturnType<AccountSessionClient['getSession']>>) => void;
    const client: AccountSessionClient = {...anonymousSessionClient, getSession: vi.fn(() => new Promise<Awaited<ReturnType<AccountSessionClient['getSession']>>>(resolve => {resolveSession = resolve;})), issueAccessToken: vi.fn(async () => ({accessToken: 'token', expiresIn: 900}))};
    let resolveAccess!: (value: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => {resolveAccess = resolve;}));
    vi.stubGlobal('fetch', fetcher);
    function Status() { return <output>{useAccountAuth().status}</output>; }
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
      <AccountControlProvider client={client} labels={accountLabels}>
        <InitialLoadingBoundary label="Restoring"><SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" /></InitialLoadingBoundary>
        <Status /><BulletinAccessGate><span>Private bulletin</span></BulletinAccessGate>
        <OrganizationsGate locale="zh-Hant" messages={organizationMessages["zh-Hant"]}><span>Private management</span></OrganizationsGate>
      </AccountControlProvider>
    </NextIntlClientProvider>);
    expect(screen.getAllByRole('link', {name: '文字事工'})).toHaveLength(2);
    expect(screen.getAllByRole('link', {name: '影音專區'})).toHaveLength(2);
    expect(screen.getAllByRole('link', {name: '小家'})).toHaveLength(2);
    expect(within(screen.getByRole('navigation', {name: '選單'})).getAllByRole('link').map(link => link.textContent)).toEqual(['文字事工', '影音專區', '小家', '活動報名']);
    expect(screen.queryByText('Restoring')).not.toBeInTheDocument();
    expect(screen.getByText('checking')).toBeInTheDocument();
    expect(screen.queryByText('Private bulletin')).not.toBeInTheDocument();
    expect(screen.queryByText('Private management')).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
    expect(client.issueAccessToken).not.toHaveBeenCalled();
    await act(async () => resolveSession({authenticated: true, user: {id: 'u1', email: 'member@example.test', display_name: 'Member', avatar_url: null}, permissions: [], permission_availability: {status: 'available'}}));
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(screen.getAllByRole('link', {name: '小家'})).toHaveLength(2);
    expect(screen.queryByText('Private management')).not.toBeInTheDocument();
    await act(async () => resolveAccess(Response.json({memberships: [], orgRoles: [], responsibilities: [], churchMembership: null, entitlements: [], version: 'revoked'})));
    await waitFor(() => expect(screen.queryByRole('link', {name: '文字事工'})).not.toBeInTheDocument());
    expect(screen.queryByRole('link', {name: '影音專區'})).not.toBeInTheDocument();
    expect(screen.queryByRole('link', {name: '小家'})).not.toBeInTheDocument();
    expect(screen.queryByText('Private bulletin')).not.toBeInTheDocument();
    expect(screen.queryByText('Private management')).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('hhc:navigation:www-web')!).sources.operations.ids).toEqual([]);
  });

  it('keeps the banner and active statement in one top chrome wrapper', () => {
    statementStripState.active = true;
    const {container} = render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    const topChrome = container.querySelector('.site-top-chrome');
    expect(topChrome).toContainElement(screen.getByRole('banner'));
    expect(topChrome).toContainElement(screen.getByRole('complementary', {name: 'Statement notice'}));
  });

  it('keeps the top chrome wrapper without reserving an empty statement strip', () => {
    const {container} = render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    const topChrome = container.querySelector('.site-top-chrome');
    expect(topChrome).toContainElement(screen.getByRole('banner'));
    expect(topChrome?.querySelector('aside')).toBeNull();
  });

  it('renders brand, navigation, and account entry point', async () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(screen.getByText('哈利路亞家教會')).toBeInTheDocument();
    const brandLink = screen.getByRole('link', {name: /哈利路亞家教會/});
    const desktopNavigation = screen.getByRole('navigation', {name: '主要導覽'});
    const aboutLink = within(desktopNavigation).getByRole('link', {name: '關於我們'});
    const newsLinks = screen.getAllByRole('link', {name: '最新消息'});

    expect(aboutLink).toHaveAttribute('href', '/zh-Hant/about');
    expect(newsLinks[0]).toHaveAttribute('href', '/zh-Hant/news');
    expect(within(desktopNavigation).queryByRole('link', {name: '文字事工'})).not.toBeInTheDocument();
    expect(aboutLink).toHaveAttribute('aria-current', 'page');
    expect(aboutLink).toHaveAttribute('data-active', 'true');
    const accountEntry = await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    expect(accountEntry).toBeInTheDocument();
    expect(accountEntry.closest('.site-header-account')).toHaveClass('site-header-account');
    expect(screen.getByRole('banner').firstElementChild).toHaveClass('max-[768px]:px-4');
    expect(brandLink).toHaveAttribute('aria-label', '首頁 · 哈利路亞家教會');
    expect(aboutLink.className).toContain('font-semibold');
    expect(aboutLink.className).not.toContain('font-extrabold');
    expect(aboutLink.className).toContain('hover:text-primary');
    expect(aboutLink.className).toContain('hover:after:scale-x-100');
    expect(aboutLink.className).toContain('after:inset-x-0');
    expect(aboutLink.className).toContain('after:bottom-0');
    expect(aboutLink.className).toContain('data-[active=true]:after:scale-x-100');
  });

  it('keeps three public destinations and the account last for anonymous visitors', async () => {
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
    const getSession = vi.fn().mockResolvedValue({authenticated: false});

    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={{...anonymousSessionClient, getSession}} />
      </NextIntlClientProvider>
    );

    expect(await within(screen.getByRole('banner')).findByRole('button', {name: '登入'})).toBeInTheDocument();
    const mobileNavigation = screen.getByRole('navigation', {name: '選單'});
    expect(mobileNavigation).toHaveClass('site-mobile-tab-bar');
    expect(within(mobileNavigation).getAllByRole('link').map((link) => link.textContent)).toEqual([
      '最新消息',
      '關於我們',
      '預約', '活動報名'
    ]);
    expect(screen.queryByRole('button', {name: '開啟選單'})).not.toBeInTheDocument();
    expect(getSession).toHaveBeenCalledOnce();
  });

  it.each([true, false])('gates enabled video navigation on the independent viewing entitlement: %s', async (allowed) => {
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({
      memberships: [], orgRoles: [], qualifications: [], version: 'a'.repeat(64),
      entitlements: allowed ? [{assignmentId: 'e1', entitlementCode: 'video.meeting-recordings.access', validFrom: '2026-09-17T00:00:00Z'}] : []
    })));
    const client: AccountSessionClient = {...anonymousSessionClient,
      getSession: async () => ({authenticated: true, user: {id: 'u1', email: 'member@example.com', display_name: '會員', avatar_url: null}, permissions: [], permission_availability: {status: 'available'}}),
      issueAccessToken: async () => ({accessToken: 'test-token', expiresIn: 300})
    };
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
      <AccountControlProvider client={client} labels={accountLabels}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" />
      </AccountControlProvider>
    </NextIntlClientProvider>);
    await screen.findByRole('button', {name: '帳號選單'});
    if (allowed) await waitFor(() => expect(screen.getAllByRole('link', {name: '影音專區'})).toHaveLength(2));
    else expect(screen.queryByRole('link', {name: '影音專區'})).not.toBeInTheDocument();
  });

  it('replaces public mobile destinations with entitled content while keeping account last', async () => {
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({memberships: [], orgRoles: [], qualifications: [], version: 'a'.repeat(64), entitlements: [
      {assignmentId: 'e1', entitlementCode: 'video.meeting-recordings.access', validFrom: '2026-09-17T00:00:00Z'},
      {assignmentId: 'e2', entitlementCode: 'bulletin.general.zh-Hant.access', validFrom: '2026-09-17T00:00:00Z'}
    ]})));
    const client: AccountSessionClient = {...anonymousSessionClient, getSession: async () => ({authenticated: true, user: {id: 'u1', email: 'member@example.test', display_name: 'Member', avatar_url: null}, permissions: [], permission_availability: {status: 'available'}}), issueAccessToken: async () => ({accessToken: 'test-token', expiresIn: 900})};
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={client} /></NextIntlClientProvider>);
    const mobile = screen.getByRole('navigation', {name: '選單'});
    await within(mobile).findByRole('button', {name: '我的'});
    await waitFor(() => expect(within(mobile).getAllByRole('link').map(link => link.textContent)).toEqual(['文字事工', '影音專區', '活動報名']));
    expect(within(mobile).queryByRole('link', {name: '最新消息'})).not.toBeInTheDocument();
    expect(within(mobile).queryByRole('link', {name: '關於我們'})).not.toBeInTheDocument();
    expect(mobile.lastElementChild).toContainElement(within(mobile).getByRole('button', {name: '我的'}));
    expect(mobile).toHaveStyle({gridTemplateColumns: 'repeat(4, minmax(0, 1fr))'});
    expect(within(screen.getByRole('navigation', {name: '主要導覽'})).getByRole('link', {name: '最新消息'})).toBeInTheDocument();
  });

  it('hides the member video link in desktop and mobile navigation by default', () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(within(screen.getByRole('navigation', {name: '主要導覽'})).queryByRole('link', {name: '影音專區'})).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation', {name: '選單'})).queryByRole('link', {name: '影音專區'})).not.toBeInTheDocument();
  });

  it('does not enable the member video link for a false build setting', () => {
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'false');
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(screen.queryByRole('link', {name: '影音專區'})).not.toBeInTheDocument();
  });

  it('keeps the account item visible when a route replaces the header', async () => {
    const getSession = vi.fn()
      .mockResolvedValueOnce({authenticated: false})
      .mockImplementation(() => new Promise(() => undefined));
    const routeSessionClient = {...anonymousSessionClient, getSession};
    const {rerender} = render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <AccountControlProvider client={anonymousSessionClient} labels={accountLabels}>
          <SiteHeader key="home" layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={routeSessionClient} />
        </AccountControlProvider>
      </NextIntlClientProvider>
    );

    await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    rerender(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <AccountControlProvider client={anonymousSessionClient} labels={accountLabels}>
          <SiteHeader key="about" layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={routeSessionClient} />
        </AccountControlProvider>
      </NextIntlClientProvider>
    );

    expect(within(screen.getByRole('banner')).getByRole('button', {name: '登入'})).toBeInTheDocument();
  });

  it('does not select a bottom destination on the locale root', async () => {
    const {rerender} = render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    const mobileNavigation = screen.getByRole('navigation', {name: '選單'});
    expect(within(mobileNavigation).getByRole('button', {name: '登入'})).not.toHaveAttribute('aria-haspopup');
    expect(within(mobileNavigation).queryByRole('link', {name: '首頁'})).not.toBeInTheDocument();

    rerender(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(within(mobileNavigation).queryByRole('link', {name: '首頁'})).not.toBeInTheDocument();
    expect(within(mobileNavigation).getByRole('link', {name: '關於我們'})).toHaveAttribute('aria-current', 'page');
  });

  it('navigates immediately and selects mobile tabs from the current route without a moving indicator', async () => {
    const frame = vi.spyOn(window, 'requestAnimationFrame');
    const view = (pathname: string) => <NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname={pathname} sessionClient={anonymousSessionClient}/></NextIntlClientProvider>;
    const {container, rerender} = render(view('/zh-Hant/news'));
    await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    const navigation = within(screen.getByRole('navigation', {name: '選單'}));
    const news = navigation.getByRole('link', {name: '最新消息'});
    const about = navigation.getByRole('link', {name: '關於我們'});
    expect(news).toHaveAttribute('data-active', 'true');
    expect(container.querySelector('[data-mobile-nav-indicator]')).toBeNull();
    let prevented = false;
    about.addEventListener('click', event => {prevented = event.defaultPrevented; event.preventDefault();});
    frame.mockClear();
    fireEvent.click(about);
    expect(prevented).toBe(false);
    expect(frame).not.toHaveBeenCalled();
    rerender(view('/zh-Hant/about'));
    expect(about).toHaveAttribute('data-active', 'true');
    expect(news).not.toHaveAttribute('data-active');
  });

  it('lets long localized branding shrink before the fixed account slot at mobile zoom widths', async () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    const brandLink = screen.getByRole('link', {name: /哈利路亞家教會/});
    expect(brandLink).toHaveClass('max-[768px]:min-w-0', 'max-[768px]:flex-1');
    expect(screen.getByText('哈利路亞家教會')).toHaveClass('truncate');
    expect((await within(screen.getByRole('banner')).findByRole('button', {name: '登入'})).closest('.site-header-account')).toHaveClass('shrink-0');
  });

  it('marks the mobile navigation only for an installed iPhone PWA', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(display-mode: standalone)'
    }) as MediaQueryList));

    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('banner')).toHaveAttribute('data-iphone-standalone', 'true');
      expect(screen.getByRole('navigation', {name: '選單'})).toHaveAttribute('data-iphone-standalone', 'true');
    });
  });

  it.each([false, true])('keeps the website bar reachable while the top hides (installed iPhone %s)', standalone => {
    if (standalone) {
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone');
      vi.stubGlobal('matchMedia', (query: string) => ({matches: query === '(display-mode: standalone)'}));
    }
    let scrollY = 0;
    let animationFrame: FrameRequestCallback | undefined;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      animationFrame = callback;
      return 1;
    });

    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/about" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    const header = screen.getByRole('banner');
    const topChrome = header.parentElement;
    const mobileNavigation = screen.getByRole('navigation', {name: '選單'});

    expect(topChrome).toHaveClass('site-top-chrome');

    scrollY = 40;
    act(() => {
      fireEvent.scroll(window);
      animationFrame?.(0);
    });
    expect(topChrome).toHaveAttribute('data-mobile-hidden', 'true');
    expect(header).not.toHaveAttribute('data-mobile-hidden');
    expect(mobileNavigation).toHaveAttribute('data-mobile-hidden', String(standalone));

    scrollY = 12;
    act(() => {
      fireEvent.scroll(window);
      animationFrame?.(0);
    });
    expect(topChrome).toHaveAttribute('data-mobile-hidden', 'false');
    expect(mobileNavigation).toHaveAttribute('data-mobile-hidden', 'false');
  });

  it('does not repeat the English brand subtitle', () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <SiteHeader layout={{...layout, locale: 'en', siteName: 'Hallelujah Home Church'}} locale="en" pathname="/en" sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(screen.getAllByText('Hallelujah Home Church')).toHaveLength(1);
  });

  it.each([
    ['ja', ja, 'メインナビゲーション'],
    ['ko', ko, '주요 메뉴']
  ] as const)('localizes the primary navigation name for %s', async (locale, messages, navigationName) => {
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <SiteHeader layout={{...layout, locale}} locale={locale} pathname={`/${locale}`} sessionClient={anonymousSessionClient} />
      </NextIntlClientProvider>
    );

    expect(screen.getByRole('navigation', {name: navigationName})).toBeInTheDocument();
    expect(await within(screen.getByRole('banner')).findByRole('button', {name: messages.site.account.signIn})).toBeInTheDocument();
  });

  it('renders projected branding and visible navigation while retaining i18n navigation labels', async () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader
          layout={{
            ...layout,
            siteName: 'CMS 教會名稱',
            englishName: 'CMS English Name',
            header: [
              {key: 'about', label: 'CMS 關於', href: '/zh-Hant/about', visible: true},
              {key: 'news', label: 'CMS 隱藏消息', href: '/zh-Hant/news', visible: false},
              {key: 'literature-ministry', label: 'CMS 文字', href: '/zh-Hant/literature-ministry', visible: true}
            ]
          }}
          locale="zh-Hant"
          pathname="/zh-Hant/about"
          sessionClient={anonymousSessionClient}
        />
      </NextIntlClientProvider>
    );

    expect(screen.getByRole('link', {name: /CMS 教會名稱/})).toHaveAttribute('href', '/zh-Hant');
    expect(screen.getAllByRole('link', {name: 'CMS 關於'})[0]).toHaveAttribute('href', '/zh-Hant/about');
    expect(screen.queryByRole('link', {name: 'CMS 隱藏消息'})).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', {name: '主要導覽'})).toBeInTheDocument();
    expect(screen.getByRole('navigation', {name: '選單'})).toBeInTheDocument();
    expect(await within(screen.getByRole('banner')).findByRole('button', {name: '登入'})).toBeInTheDocument();
  });

  it('sizes the mobile navigation from the visible projected items', async () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader
          layout={{...layout, header: layout.header.map((item) => ({...item, visible: item.key !== 'news'}))}}
          locale="zh-Hant"
          pathname="/zh-Hant/about"
          sessionClient={anonymousSessionClient}
        />
      </NextIntlClientProvider>
    );

    await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    expect(screen.getByRole('navigation', {name: '選單'})).toHaveStyle({
      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))'
    });
  });

  it('keeps the account last when all projected items are hidden', async () => {
    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader
          layout={{...layout, header: layout.header.map((item) => ({...item, visible: false}))}}
          locale="zh-Hant"
          pathname="/zh-Hant"
          sessionClient={anonymousSessionClient}
        />
      </NextIntlClientProvider>
    );

    await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
    const mobileNavigation = screen.getByRole('navigation', {name: '選單'});
    expect(within(mobileNavigation).getAllByRole('link').map(link => link.textContent)).toEqual(['預約', '活動報名']);
    expect(within(mobileNavigation).getByRole('button', {name: '登入'})).not.toHaveAttribute('aria-haspopup');
    expect(within(mobileNavigation).queryByRole('link', {name: '首頁'})).not.toBeInTheDocument();
    expect(mobileNavigation).toHaveStyle({gridTemplateColumns: 'repeat(3, minmax(0, 1fr))'});
  });

  it('keeps direct guest sign-in in the compact legal header', async () => {
    render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
      <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/privacy-policy" sessionClient={anonymousSessionClient} showNavigation={false} />
    </NextIntlClientProvider>);
    expect(await screen.findByRole('button', {name: '登入'})).not.toHaveAttribute('aria-haspopup');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', {name: '預約'})).not.toBeInTheDocument();
  });

  it('keeps account access and branding while navigation is disabled', async () => {
    const authenticatedClient: AccountSessionClient = {
      ...anonymousSessionClient,
      getSession: async () => ({
        authenticated: true,
        user: {id: 'u1', email: 'member@example.com', display_name: '會員', avatar_url: null},
        permissions: [],
        permission_availability: {status: 'available'}
      })
    };

    render(
      <NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
        <SiteHeader
          layout={layout}
          locale="zh-Hant"
          pathname="/zh-Hant/privacy-policy"
          sessionClient={authenticatedClient}
          showNavigation={false}
        />
      </NextIntlClientProvider>
    );

    expect(screen.queryByRole('navigation', {name: '主要導覽'})).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', {name: '選單'})).not.toBeInTheDocument();
    expect(screen.getByRole('link', {name: /哈利路亞家教會/})).toHaveAttribute('href', '/zh-Hant');
    expect(await screen.findByRole('button', {name: '帳號選單'})).toBeInTheDocument();
  });
});

it.each(['/zh-Hant','/zh-Hant/news','/zh-Hant/member-videos-other','/video/short','/video/aB_012-xyzQ/extra'])('omits the unavailable search on other routes: %s',pathname=>{
 render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname={pathname} sessionClient={anonymousSessionClient}/></NextIntlClientProvider>);
 expect(screen.queryByRole('button',{name:'搜尋（尚未開放）'})).not.toBeInTheDocument();
});


it.each([true, false])('places delegated management before My, with no management avatar item: %s', async allowed => {
  vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    memberships: [], orgRoles: [], qualifications: [], version: 'a'.repeat(64),
    churchMembership: allowed ? {membershipId: 'm', church: {id: 'church', kind: 'church', name: 'Church', status: 'active'}} : null,
    responsibilities: allowed ? [{responsibilityId: 'r', orgUnit: {id: 'church', kind: 'church', name: 'Church', status: 'active'}}] : [],
    entitlements: [{assignmentId: 'e', entitlementCode: 'video.meeting-recordings.access', validFrom: '2026-09-17T00:00:00Z'}]
  })));
  const client: AccountSessionClient = {...anonymousSessionClient,
    getSession: async () => ({authenticated: true, user: {id: 'u1', email: 'member@example.test', display_name: 'Member', avatar_url: null}, permissions: [], permission_availability: {status: 'available'}}),
    issueAccessToken: async () => ({accessToken: 'test-token', expiresIn: 900})
  };
  render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}><SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/organizations" sessionClient={client} /></NextIntlClientProvider>);
  const mobile = screen.getByRole('navigation', {name: '選單'});
  await within(mobile).findByRole('button', {name: '我的'});
  await waitFor(() => expect(within(mobile).getAllByRole('link').map(link => link.textContent)).toEqual(allowed ? ['最新消息', '影音專區', '小家', '活動報名'] : ['最新消息', '影音專區', '活動報名']));
  if (allowed) {
    expect(within(mobile).getByRole('link', {name: '小家'})).toHaveAttribute('href', '/zh-Hant/organizations');
    expect(mobile.children[mobile.children.length - 3]).toHaveTextContent('小家')
    expect(mobile.children[mobile.children.length - 2]).toHaveAttribute('href', '/zh-Hant/registrations');
    expect(within(screen.getByRole('navigation', {name: '主要導覽'})).getByRole('link', {name: '小家'})).toHaveAttribute('aria-current', 'page');
  }
  fireEvent.click(screen.getByRole('button', {name: '帳號選單'}));
  expect(await screen.findByRole('menu')).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', {name: '小家'})).not.toBeInTheDocument();
});

it('skips to active content without replacing the registrations tab or focusing a retained library', () => {
  window.history.replaceState(null, '', '/zh-Hant/registrations#mine');
  const length = window.history.length;
  const view = render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
    <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/registrations" sessionClient={anonymousSessionClient}/>
    <div inert aria-hidden="true"><main>Old results</main></div>
    <main>My registrations</main>
  </NextIntlClientProvider>);
  const skip = screen.getByRole('button', {name: '跳至主要內容'});
  // WebKit's default keyboard mode skips native buttons without explicit tabindex.
  expect(skip).toHaveAttribute('tabindex', '0');
  fireEvent.click(skip);
  expect(screen.getByText('My registrations')).toHaveFocus();
  expect(location.hash).toBe('#mine');
  expect(history.length).toBe(length);
  view.unmount();
  window.history.replaceState(null, '', '/');
});

it('provides a stable skip target while there is no main yet', () => {
  render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
    <SiteHeader layout={layout} locale="zh-Hant" pathname="/zh-Hant/registrations" sessionClient={anonymousSessionClient}/>
    <p role="status">Loading</p>
  </NextIntlClientProvider>);
  fireEvent.click(screen.getByRole('button', {name: '跳至主要內容'}));
  expect(screen.getByRole('navigation', {name:'選單'}).nextElementSibling).toHaveFocus();
});

it('uses the confirmed anonymous share-page exit instead of a members-only search', async () => {
  render(<NextIntlClientProvider locale="zh-Hant" messages={zhHant}>
    <SiteHeader layout={layout} locale="zh-Hant" pathname="/video/aB_012-xyzQ" sessionClient={anonymousSessionClient}/>
  </NextIntlClientProvider>);
  await within(screen.getByRole('banner')).findByRole('button', {name: '登入'});
  expect(screen.queryByRole('button', {name: '搜尋影片'})).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:/哈利路亞家教會/})).toHaveAttribute('href','/zh-Hant');
});

const translations = {'zh-Hant': zhHant, 'zh-Hans': zhHans, en, ja, ko};
for (const locale of Object.keys(translations) as Array<keyof typeof translations>) {
  it.each(['G','M0','M1','M2','M3','M4','M5','M6','M7'])('orders both '+locale+' navigations for %s', async identity => {
    localStorage.clear();
    vi.stubEnv('NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'true');
    const guest = identity === 'G';
    const bits = guest ? 0 : Number(identity.slice(1));
    const literature = Boolean(bits & 1), video = Boolean(bits & 2), group = Boolean(bits & 4);
    const entitlements = [
      ...(literature ? ['bulletin.general.zh-Hant.access'] : []),
      ...(video ? ['video.meeting-recordings.access'] : [])
    ].map((entitlementCode,index) => ({assignmentId: String(index), entitlementCode, validFrom:'2026-09-17T00:00:00Z'}));
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      memberships: [], orgRoles: [], qualifications: [], version: 'a'.repeat(64), entitlements,
      churchMembership: group ? {membershipId: 'm', church:{id:'church',kind:'church',name:'Church',status:'active'}} : null,
      responsibilities: group ? [{responsibilityId:'r',orgUnit:{id:'church',kind:'church',name:'Church',status:'active'}}] : []
    })));
    const client: AccountSessionClient = guest ? anonymousSessionClient : {...anonymousSessionClient,
      getSession: async () => ({authenticated:true,user:{id:identity,email:'example@example.test',display_name:'Member',avatar_url:null},permissions:[],permission_availability:{status:'available'}}),
      issueAccessToken: async () => ({accessToken:'test-token',expiresIn:900})
    };
    const messages = translations[locale];
    const {nav,account} = messages.site;
    const header = layout.header.map((item,i) => ({...item, href:'/'+locale+'/'+item.key,label:[nav.about,nav.news,nav.literatureMinistry][i]}));
    const pathname = '/'+locale+'/registrations';
    const {container} = render(<NextIntlClientProvider locale={locale} messages={messages}>
      <SiteHeader layout={{...layout,locale,header}} locale={locale} pathname={pathname} sessionClient={client}/>
    </NextIntlClientProvider>);
    const desktop = container.querySelector('#site-navigation')!;
    const mobile = container.querySelector('.site-mobile-tab-bar')!;
    const names = (bar: Element) => Array.from(bar.querySelectorAll('a'), link => link.textContent);
    await waitFor(() => expect(names(mobile)).toEqual([
      literature ? nav.literatureMinistry : nav.news, video ? nav.memberVideos : nav.about,
      ...(group ? [nav.organizations] : []), ...(guest ? [account.booking] : []), nav.registrations
    ]));
    await waitFor(() => expect(mobile.lastElementChild).toHaveTextContent(guest ? account.signIn : nav.my));
    expect(names(desktop)).toEqual([nav.about,nav.news,...(literature ? [nav.literatureMinistry] : []),
      ...(video ? [nav.memberVideos] : []),...(group ? [nav.organizations] : []),nav.registrations,...(guest ? [account.booking] : [])]);
    for (const bar of [desktop,mobile]) {
      expect(bar.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
      expect(bar.querySelector('[aria-current="page"]')).toHaveAttribute('href', pathname);
    }
    expect(mobile.children).toHaveLength(group || guest ? 5 : 4);
    expect(mobile.lastElementChild?.querySelector('button')).toHaveAccessibleName(guest ? account.signIn : nav.my);
    expect(container.querySelector('.site-header-account button')).toHaveAccessibleName(guest ? account.signIn : account.menu);
  });
}

it('reserves only the current bar border box, including wrapping and the safe area', async () => {
  const {siteBarRef} = await import('./useSiteBar');
  const updates: Array<() => void> = [];
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(update: () => void) { updates.push(update); }
    observe() {}
    disconnect = disconnect;
  });
  const height = () => document.documentElement.style.getPropertyValue('--site-bar-height');
  function mount(px: number) {
    const bar = document.createElement('nav');
    const measure = vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, px));
    return {measure, remove: siteBarRef(bar)!};
  }
  const first = mount(63);
  expect(height()).toBe('63px');
  first.measure.mockReturnValue(new DOMRect(0, 0, 320, 92.5));
  updates[0]();
  expect(height()).toBe('92.5px');
  const second = mount(77);
  first.remove();
  updates[0]();
  expect(height()).toBe('77px');
  second.measure.mockReturnValue(new DOMRect());
  updates[1]();
  expect(height()).toBe('');
  second.remove();
  expect(disconnect).toHaveBeenCalledTimes(2);
});
