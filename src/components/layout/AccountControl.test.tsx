import {accountSiteUrlForBrowser, adminSiteUrlForBrowser, bookingSiteUrlForBrowser} from '@/lib/account-origin';
import {Dialog} from '@hallelujahhomechurch/ui';
import {OrganizationsGate} from '@/features/organizations/OrganizationsGate';
import {messages as organizationMessages} from '@/features/organizations/messages';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {AccountSessionError, createNavigationPresentation} from '@hallelujahhomechurch/account-client';
import type {AccountSessionClient} from '@hallelujahhomechurch/account-client';
import {AccountControl, AccountControlProvider, AccountControlView, BulletinAccessGate, useBulletinAccess, useOrganizationsAccess, useTransferAccess, useAccountIdentity, webOAuthConfigForBrowser, webPassiveSsoAttemptKey} from './AccountControl';

vi.mock('next/navigation', () => ({useRouter: () => ({replace: vi.fn()})}));

const captureHandledError = vi.hoisted(() => vi.fn());
const offline = vi.hoisted(() => ({prepareOfflineAccount: vi.fn().mockResolvedValue(1), forgetOfflineAccount: vi.fn().mockResolvedValue(undefined), watchOfflineAccount: vi.fn(() => () => {})}));
const supportsOffline = vi.hoisted(() => vi.fn(() => false));
const watchBlocked = vi.hoisted(() => vi.fn((listener: (blocked: boolean) => void) => {listener(false); return () => {};}));
const pending = vi.hoisted(() => vi.fn().mockResolvedValue(false));
vi.mock('@/features/weekly-reader/offline-store', () => ({hasPendingReaderWrites: pending, watchReaderStorageBlocked: watchBlocked, supportsOfflineReader: supportsOffline}));
vi.mock('@/features/weekly-reader/offline-session', () => offline);
vi.mock('@/lib/observability', () => ({captureHandledError}));

const labels = {
  menu: 'Account menu', website: 'Website', booking: 'Resource booking', projectionSystem: 'Projection system', projectionWindowLabel: 'Open in a new window', projectionPopupBlocked: 'Popup blocked.', adminManagement: 'Admin console',
  manageAccount: 'Manage account', organizationManagement: 'Small group management', signIn: 'Sign in', signOut: 'Sign out', signOutBlocked: 'Close other tabs to continue signing out.', signOutError: 'Unable to sign out. Try again.', unsyncedWarning: 'Unsynced changes will be removed. Continue?'
};

const managedAccessSnapshot = {
  memberDetailsEligible: true,
  churchMembership: {membershipId: 'membership-1', church: {id: 'church-1', kind: 'church', name: 'Church'}},
  memberships: [], orgRoles: [], entitlements: [],
  responsibilities: [{responsibilityId: 'responsibility-1', orgUnit: {id: 'unit-1', kind: 'small_group', name: 'Group'}}],
  version: 'a'.repeat(64)
};

afterEach(() => {
  document.cookie = 'hhc_sso_hint=; Path=/; Max-Age=0';
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  captureHandledError.mockClear();
});

describe('AccountControl', () => {
  it('defers hidden startup and restores an unavailable session when online', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      const client = sessionClient([]);
      vi.mocked(client.getSession).mockRejectedValueOnce(new TypeError('offline'));
      render(<AccountControl client={client} labels={labels} />);
      expect(client.getSession).not.toHaveBeenCalled();
      visibility.mockReturnValue('visible');
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(client.getSession).toHaveBeenCalledOnce();
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(client.getSession).toHaveBeenCalledTimes(2);
    } finally { visibility.mockRestore(); }
  });

  it('retries a malformed session response once while the page remains visible', async () => {
    vi.useFakeTimers();
    try {
      const client = sessionClient([]);
      vi.mocked(client.getSession).mockRejectedValue(new AccountSessionError(200, 'INVALID_RESPONSE'));
      render(<AccountControl client={client} labels={labels} />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(client.getSession).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    ['www.alive.org.tw', 'https://account.alive.org.tw', 'https://booking.alive.org.tw/', 'https://admin.alive.org.tw/'],
    ['www-test.alive.org.tw', 'https://account-test.alive.org.tw', 'https://booking-test.alive.org.tw/', 'https://admin-test.alive.org.tw/']
  ])('uses the matching product tier from %s', (hostname, account, booking, admin) => {
    vi.stubGlobal('location', {...window.location, hostname});
    expect(accountSiteUrlForBrowser()).toBe(account);
    expect(bookingSiteUrlForBrowser()).toBe(booking);
    expect(adminSiteUrlForBrowser()).toBe(admin);
  });

  it('requires an explicit destination on a custom hostname and keeps the local test mappings', () => {
    expect(bookingSiteUrlForBrowser('www.alive.org.tw.invalid')).toBeNull();
    expect(adminSiteUrlForBrowser('www.alive.org.tw.invalid')).toBeNull();
    for (const local of ['127.0.0.1', 'localhost', '[::1]']) {
      expect(bookingSiteUrlForBrowser(local)).toBe('https://booking-test.alive.org.tw/');
      expect(adminSiteUrlForBrowser(local)).toBe('https://admin-test.alive.org.tw/');
    }
    vi.stubEnv('NEXT_PUBLIC_BOOKING_SITE_URL', 'http://booking.hhc.test:5173/');
    vi.stubEnv('NEXT_PUBLIC_ADMIN_SITE_URL', 'http://admin.hhc.test:5174');
    expect(bookingSiteUrlForBrowser('www.hhc.test')).toBe('http://booking.hhc.test:5173/');
    expect(adminSiteUrlForBrowser('www.hhc.test')).toBe('http://admin.hhc.test:5174/');
  });

  it('starts interactive OAuth directly for a guest and preserves the return path', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', {...window.location, pathname: '/ja/news', search: '?page=2', hash: '#latest', assign});
    render(<AccountControl client={anonymousClient()} labels={labels} />);
    const signIn = await screen.findByRole('button', {name: labels.signIn});
    expect(signIn).not.toHaveAttribute('aria-haspopup');
    await userEvent.click(signIn);
    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(new URL(assign.mock.calls[0][0]).searchParams.has('prompt')).toBe(false);
    expect(JSON.parse(sessionStorage.getItem('hhc:oauth:www-web') ?? '{}')).toMatchObject({returnTo: '/ja/news?page=2#latest'});
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('hides a scoped Admin entry immediately on refresh and on failed revalidation', async () => {
    const scopedAccess = {...managedAccessSnapshot, responsibilities: [], orgRoles: [{assignmentId: 'role-1', orgUnit: {id: 'unit-1', kind: 'church', name: 'Church'}, role: 'resource_manager'}]};
    const pendingAccess = Promise.withResolvers<Response>();
    const fetcher = vi.fn().mockImplementation(async () => Response.json(scopedAccess));
    vi.stubGlobal('fetch', fetcher);
    const client = sessionClient([]);
    const currentSession = await client.getSession();
    const pendingSession = Promise.withResolvers<typeof currentSession>();
    render(<AccountControl client={client} labels={labels} />);
    await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
    expect(await screen.findByRole('menuitem', {name: labels.adminManagement})).toHaveAttribute('href', 'https://admin-test.alive.org.tw/');
    fetcher.mockImplementation(() => pendingAccess.promise);
    vi.mocked(client.getSession).mockReturnValueOnce(pendingSession.promise);
    fireEvent(window, new Event('focus'));
    expect(screen.queryByRole('menuitem', {name: labels.adminManagement})).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledOnce();
    await act(async () => pendingSession.resolve(currentSession));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('menuitem', {name: labels.adminManagement})).not.toBeInTheDocument();
    await act(async () => pendingAccess.resolve(new Response(null, {status: 503})));
    expect(screen.queryByRole('menuitem', {name: labels.adminManagement})).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', {name: labels.signOut})).toBeInTheDocument();
  });

  it('ignores late scoped Admin qualification after the active account changes', async () => {
    const previousAccess = Promise.withResolvers<Response>();
    const fetcher = vi.fn().mockReturnValueOnce(previousAccess.promise).mockImplementation(async () => Response.json({
      ...managedAccessSnapshot, responsibilities: []
    }));
    vi.stubGlobal('fetch', fetcher);
    const client = sessionClient([]);
    render(<AccountControl client={client} labels={labels} />);
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    vi.mocked(client.getSession).mockResolvedValue({
      authenticated: true,
      user: {id: 'u2', email: 'new@example.test', display_name: 'New account', avatar_url: null},
      permissions: [],
      permission_availability: {status: 'available'}
    });
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    await act(async () => previousAccess.resolve(Response.json(managedAccessSnapshot)));
    await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
    expect(await screen.findByText('new@example.test')).toBeVisible();
    expect(screen.queryByRole('menuitem', {name: labels.adminManagement})).not.toBeInTheDocument();
  });

  it('drops transfer eligibility when membership is no longer confirmed', async () => {
    const fetcher = vi.fn(async () => Response.json({...managedAccessSnapshot, responsibilities:[]}));
    vi.stubGlobal('fetch', fetcher);
    function Access() { return <p>{useTransferAccess()}</p>; }
    render(<AccountControlProvider client={sessionClient([])} labels={labels}><Access /></AccountControlProvider>);
    await screen.findByText('allowed');
    fetcher.mockImplementation(async () => Response.json({...managedAccessSnapshot, churchMembership: undefined}));
    fireEvent(window, new Event('focus'));
    await screen.findByText('denied');
  });

  it('removes management from the avatar even for a delegated manager', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(managedAccessSnapshot)));
    render(<AccountControl client={sessionClient([])} labels={labels} accountSiteUrl="https://account.alive.org.tw" />);
    await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
    expect(await screen.findByRole('menuitem', {name: 'Manage account'})).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', {name: 'Small group management'})).not.toBeInTheDocument();
  });

  it.each(['revoked', 'failed', 'switched'] as const)('refreshes delegated route access when it is %s', async change => {
    const fetcher = vi.fn(async () => Response.json(managedAccessSnapshot));
    vi.stubGlobal('fetch', fetcher);
    const client = sessionClient([]);
    function Access() { const {status} = useOrganizationsAccess(); return <p data-testid="management-access">{useAccountIdentity()}:{status}</p>; }
    render(<AccountControlProvider client={client} labels={labels}><Access /></AccountControlProvider>);
    await waitFor(() => expect(screen.getByTestId('management-access')).toHaveTextContent('u1:allowed'));
    if (change === 'switched') vi.mocked(client.getSession).mockResolvedValue({authenticated: true, user: {id: 'u2', email: 'other@example.test', display_name: 'Other', avatar_url: null}, permissions: [], permission_availability: {status: 'available'}});
    if (change === 'failed') fetcher.mockRejectedValue(new Error('unavailable'));
    else fetcher.mockImplementation(async () => Response.json({...managedAccessSnapshot, responsibilities: []}));
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(screen.getByTestId('management-access')).toHaveTextContent(change === 'failed' ? 'u1:unavailable' : `${change === 'switched' ? 'u2' : 'u1'}:denied`));
  });

  it('retries failed delegated qualification without reloading the page', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => Response.json(managedAccessSnapshot));
    vi.stubGlobal('fetch', fetcher);
    function Access() {const {status, retry} = useOrganizationsAccess(); return <><p>{status}</p><button onClick={retry}>Retry access</button></>;}
    render(<AccountControlProvider client={sessionClient([])} labels={labels}><Access /></AccountControlProvider>);
    await screen.findByText('unavailable');
    await userEvent.click(screen.getByRole('button', {name: 'Retry access'}));
    await screen.findByText('allowed');
  });

  it.each(['session', 'permissions'] as const)('recovers %s transport on explicit delegated retry', async failure => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot)));
    const client = sessionClient([]);
    if (failure === 'session') vi.mocked(client.getSession).mockRejectedValueOnce(new Error('offline'));
    else vi.mocked(client.getSession).mockResolvedValueOnce({authenticated: true, user: {id: 'u1', email: 'user@example.test', display_name: 'User', avatar_url: null}, permissions: [], permission_availability: {status: 'unavailable', code: 'permission_unavailable'}});
    function Access() {const {status, retry} = useOrganizationsAccess(); return <><p>{status}</p><button onClick={retry}>Retry access</button></>;}
    render(<AccountControlProvider client={client} labels={labels}><Access /></AccountControlProvider>);
    await screen.findByText('unavailable');
    await userEvent.click(screen.getByRole('button', {name: 'Retry access'}));
    await screen.findByText('allowed');
  });

  it.each(['allowed', 'revoked', 'failed'] as const)('preserves a draft during same-owner refresh, then applies %s qualification', async result => {
    const fetcher = vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot));
    vi.stubGlobal('fetch', fetcher);
    render(<AccountControlProvider client={sessionClient([])} labels={labels}><OrganizationsGate locale="en" messages={organizationMessages["en"]}><Dialog isOpen onOpenChange={() => {}} title="Draft notification" closeLabel="Close"><label>Draft subject<input defaultValue="" /></label></Dialog></OrganizationsGate></AccountControlProvider>);
    const input = await screen.findByRole('textbox', {name: 'Draft subject'});
    await userEvent.type(input, 'Keep my unsent draft');
    let resolve!: (value: Response) => void;
    let reject!: (error: Error) => void;
    fetcher.mockImplementation(() => new Promise<Response>((done, fail) => {resolve = done; reject = fail}));
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByRole('textbox', {name: 'Draft subject'})).toHaveValue('Keep my unsent draft');
    if (result === 'failed') reject(new Error('offline'));
    else resolve(Response.json(result === 'allowed' ? managedAccessSnapshot : {...managedAccessSnapshot, responsibilities: []}));
    if (result === 'allowed') {
      await waitFor(() => expect(screen.getByRole('textbox', {name: 'Draft subject'})).toHaveValue('Keep my unsent draft'));
    } else await waitFor(() => expect(screen.queryByRole('textbox', {name: 'Draft subject'})).not.toBeInTheDocument());
  });

  it.each(['anonymous', 'other-account', 'permissions-unavailable'] as const)('requires fresh qualification after a %s session boundary', async boundary => {
    const fetcher = vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot));
    vi.stubGlobal('fetch', fetcher);
    const client = sessionClient([]);
    const original = await client.getSession();
    function Access() {return <p data-testid="qualification">{useAccountIdentity()}:{useOrganizationsAccess().status}</p>;}
    render(<AccountControlProvider client={client} labels={labels}><Access /></AccountControlProvider>);
    await waitFor(() => expect(screen.getByTestId('qualification')).toHaveTextContent('u1:allowed'));
    fetcher.mockImplementation(() => new Promise<Response>(() => {}));
    if (boundary === 'anonymous') vi.mocked(client.getSession).mockResolvedValue({authenticated:false});
    else vi.mocked(client.getSession).mockResolvedValue({...original, user:{...('user' in original ? original.user : {}), id:boundary === 'other-account' ? 'u2' : 'u1'}, permission_availability:boundary === 'permissions-unavailable' ? {status:'unavailable',code:'permission_unavailable'} : {status:'available'}} as never);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(screen.getByTestId('qualification')).toHaveTextContent(boundary === 'anonymous' ? ':denied' : boundary === 'other-account' ? 'u2:loading' : 'u1:unavailable'));
    vi.mocked(client.getSession).mockResolvedValue(original);
    fireEvent(window, new Event('focus'));
    await waitFor(() => expect(screen.getByTestId('qualification')).toHaveTextContent('u1:loading'));
  });

  it('keeps unsynced notes and the session when the user cancels logout', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true'); pending.mockResolvedValueOnce(true);
    const logoutAll = vi.fn(); const before = offline.forgetOfflineAccount.mock.calls.length;
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));
    render(<AccountControl client={sessionClient([], {status: 'available'}, logoutAll)} labels={labels}/>);
    await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Sign out'}));
    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(labels.unsyncedWarning));
    expect(logoutAll).not.toHaveBeenCalled(); expect(offline.forgetOfflineAccount).toHaveBeenCalledTimes(before);
    expect(screen.getByRole('button', {name: 'Account menu'})).toBeInTheDocument();
  });
  it('explains a blocked logout and resumes the same attempt after the other tab closes', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true');
    const storage = Promise.withResolvers<boolean>();
    pending.mockReturnValueOnce(storage.promise);
    watchBlocked.mockImplementationOnce(listener => {listener(true); return () => {};});
    const logoutAll = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot)));
    render(<AccountControl client={sessionClient([], {status: 'available'}, logoutAll)} labels={labels} />);
    const clickSignOut = async () => {
      await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
      await userEvent.click(screen.getByRole('menuitem', {name: labels.signOut}));
    };
    await clickSignOut();
    expect(await screen.findByText(labels.signOutBlocked)).toBeVisible();
    await clickSignOut();
    expect(logoutAll).not.toHaveBeenCalled();
    storage.resolve(false);
    await waitFor(() => expect(logoutAll).toHaveBeenCalledOnce());
    expect(await screen.findByRole('button', {name: labels.signIn})).toBeVisible();
    expect(screen.queryByText(labels.signOutBlocked)).not.toBeInTheDocument();
  });
  it('keeps a stale SSO hint from restarting authorization after explicit sign-out', async () => {
    document.cookie = 'hhc_sso_hint=1; Path=/';
    try {
      vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot)));
      const logoutAll = vi.fn().mockResolvedValue(undefined);
      render(<AccountControl client={sessionClient([], {status: 'available'}, logoutAll)} labels={labels} />);
      await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
      await userEvent.click(screen.getByRole('menuitem', {name: labels.signOut}));
      expect(await screen.findByRole('button', {name: labels.signIn})).toBeVisible();
      expect(logoutAll).toHaveBeenCalledOnce();
      expect(sessionStorage.getItem(webPassiveSsoAttemptKey)).toBeNull();
    } finally {
      document.cookie = 'hhc_sso_hint=; Path=/; Max-Age=0';
    }
  });
  it('keeps the authenticated menu while another tab has only cleared its offline reader', async () => {
    supportsOffline.mockClear();
    vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true');
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot)));
    render(<AccountControl client={sessionClient([])} labels={labels} />);
    await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
    expect(await screen.findByRole('menuitem', {name: labels.signOut})).toBeVisible();
    await waitFor(() => expect(supportsOffline).toHaveBeenCalled());
    const sender = new BroadcastChannel('hhc:weekly-reader-account');
    const observer = new BroadcastChannel('hhc:weekly-reader-account');
    try {
      await act(async () => {
        const delivered = new Promise<void>(resolve => {observer.onmessage = () => resolve();});
        sender.postMessage({accountId: null});
        await delivered;
      });
      expect(screen.getByRole('menuitem', {name: labels.signOut})).toBeVisible();
    } finally {
      sender.close();
      observer.close();
    }
  });
  it('removes local reader data before completing explicit logout', async () => {
    vi.stubEnv('NEXT_PUBLIC_WEEKLY_READER_ENABLED', 'true');
    const logoutAll = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));
    render(<AccountControl client={sessionClient([], {status: 'available'}, logoutAll)} labels={labels}/>);
    await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
    await userEvent.click(screen.getByRole('menuitem', {name: 'Sign out'}));
    await screen.findByRole('button', {name: labels.signIn});
    expect(offline.forgetOfflineAccount).toHaveBeenCalledWith('u1');
    expect(offline.forgetOfflineAccount.mock.invocationCallOrder.at(-1)).toBeLessThan(logoutAll.mock.invocationCallOrder[0]);
  });
  it.each(['*', 'iam:service-principals:read', 'cms:recordings:read'])('exposes Admin for the scoped staff permission %s', async (permission) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));
    render(<AccountControl client={sessionClient([permission])} labels={labels} />);
    await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
    expect(screen.getByRole('menuitem', {name: 'Admin console'})).toBeInTheDocument();
  });
  it.each(['dsr:read', 'dsr:manage'])('hides cached Admin access after validating retired %s', async permission => {
    const cached = createNavigationPresentation({key: 'hhc:navigation:www-web', allowedIds: ['admin', 'literature', 'member-videos']});
    cached.identify('u1'); cached.capture('u1')('account', ['admin']);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));
    render(<AccountControl client={sessionClient([permission])} labels={labels} />);
    await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
    expect(screen.getByRole('menuitem', {name: 'Sign out'})).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', {name: 'Admin console'})).not.toBeInTheDocument();
  });
  it('uses the Account authority for hosted OAuth', () => {
    vi.stubEnv('NEXT_PUBLIC_ACCOUNT_SITE_URL', 'https://account.alive.org.tw');

    expect(webOAuthConfigForBrowser()).toMatchObject({
      authorizeBaseUrl: 'https://account.alive.org.tw/api/account/v1',
      tokenBaseUrl: '/api/account/v1',
      clientId: 'www-web',
      scope: 'openid profile email'
    });
  });

  it('attempts silent SSO once when the shared hint exists', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', {href: 'https://www.alive.org.tw/zh-Hant', assign});
    document.cookie = 'hhc_sso_hint=1; Path=/';

    render(<AccountControl client={anonymousClient()} labels={labels} />);

    await waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(new URL(assign.mock.calls[0][0]).searchParams.get('prompt')).toBe('none');
    expect(sessionStorage.getItem(webPassiveSsoAttemptKey)).toBe('1');
  });

  it('clears the silent SSO suppression after the local session is restored', async () => {
    sessionStorage.setItem(webPassiveSsoAttemptKey, '1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));

    render(<AccountControl client={sessionClient([])} labels={labels} />);

    await screen.findByRole('button', {name: 'Account menu'});
    await waitFor(() => expect(sessionStorage.getItem(webPassiveSsoAttemptKey)).toBeNull());
  });

  it('keeps permissions: [] authenticated but does not expose Admin', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({memberships: [], orgRoles: [], qualifications: [], entitlements: [], version: 'a'.repeat(64)})));
    render(<AccountControl client={sessionClient([])} labels={labels} />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', {name: 'Account menu'}));
    expect(screen.queryByRole('menuitem', {name: /Projection system/})).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', {name: 'Admin console'})).not.toBeInTheDocument();
  });

  it('projects only entitled bulletin editions and never fetches them for an anonymous visitor', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      memberships: [], orgRoles: [], qualifications: [],
      entitlements: [{assignmentId: 'e1', entitlementCode: 'bulletin.general.en.access', validFrom: '2026-09-17T00:00:00Z'}],
      version: 'a'.repeat(64)
    }));
    vi.stubGlobal('fetch', fetcher);
    const member = render(<AccountControlProvider client={sessionClient([])} labels={labels}><BulletinAccessGate><span>Member content</span></BulletinAccessGate></AccountControlProvider>);

    expect(await screen.findByText('Member content')).toBeVisible();
    expect(fetcher).toHaveBeenCalledOnce();

    member.unmount();
    fetcher.mockClear();
    render(<AccountControlProvider client={anonymousClient()} labels={labels}><AccountControlView /><BulletinAccessGate><span>Anonymous content</span></BulletinAccessGate></AccountControlProvider>);
    await waitFor(() => expect(screen.getByRole('button', {name: labels.signIn})).toBeInTheDocument());
    expect(screen.queryByText('Anonymous content')).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('offers a generic sign-in state without revealing gated bulletin content', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    render(<AccountControlProvider client={anonymousClient()} labels={labels}><BulletinAccessGate messages={{title: 'Bulletins', loading: 'Checking access', signInRequired: 'Sign in to read', signIn: 'Sign in', unavailable: 'Unavailable'}}><span>Private issue title</span></BulletinAccessGate></AccountControlProvider>);
    expect(await screen.findByRole('button', {name: 'Sign in'})).toBeVisible();
    expect(screen.getByText('Sign in to read')).toBeVisible();
    expect(screen.queryByText('Private issue title')).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('projects General and Children bulletin entitlements independently', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
      memberships: [], orgRoles: [], qualifications: [],
      entitlements: [
        {assignmentId: 'e1', entitlementCode: 'bulletin.general.en.access', validFrom: '2026-09-17T00:00:00Z'},
        {assignmentId: 'e2', entitlementCode: 'bulletin.children.zh-Hant.access', validFrom: '2026-09-17T00:00:00Z'},
        {assignmentId: 'e3', entitlementCode: 'bulletin.children.zh-Hans.access', validFrom: '2026-09-17T00:00:00Z'}
      ],
      version: 'a'.repeat(64)
    })));

    function AccessProjection() { return <output>{JSON.stringify(useBulletinAccess().editions)}</output>; }
    render(<AccountControlProvider client={sessionClient([])} labels={labels}><AccessProjection /></AccountControlProvider>);

    expect(await screen.findByText('[{"series":"general","locale":"en"},{"series":"children","locale":"zh-Hant"}]')).toBeInTheDocument();
  });

  it('keeps an authenticated identity when permission transport is unavailable while failing bulletin discovery closed', async () => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);
    render(<AccountControlProvider client={sessionClient([], {status: 'unavailable', code: 'permission_unavailable'})} labels={labels}><AccountControlView /><BulletinAccessGate><span>Member content</span></BulletinAccessGate></AccountControlProvider>);

    expect(await screen.findByRole('button', {name: 'Account menu'})).toBeInTheDocument();
    expect(screen.queryByText('Member content')).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps the authenticated menu after a failed logout and returns to sign-in after retry', async () => {
    const logoutAll = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json(managedAccessSnapshot)));
    render(<AccountControl client={sessionClient([], {status: 'available'}, logoutAll)} labels={labels} />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', {name: labels.menu}));
    await user.click(screen.getByRole('menuitem', {name: labels.signOut}));
    expect(await screen.findByText(labels.signOutError)).toBeVisible();
    expect(screen.queryByRole('button', {name: labels.signIn})).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: labels.menu}));
    await user.click(screen.getByRole('menuitem', {name: labels.signOut}));
    expect(await screen.findByRole('button', {name: labels.signIn})).toBeInTheDocument();
    expect(logoutAll).toHaveBeenCalledTimes(2);
  });
});



function anonymousClient(): AccountSessionClient {
  return {
    getSession: vi.fn().mockResolvedValue({authenticated: false}),
    issueAccessToken: vi.fn(), refreshAccessToken: vi.fn(), logout: vi.fn(), logoutAll: vi.fn()
  };
}

function sessionClient(permissions: string[], permissionAvailability: {status: 'available'} | {status: 'unavailable'; code: 'permission_unavailable'} = {status: 'available'}, logoutAll = vi.fn().mockResolvedValue(undefined)): AccountSessionClient {
  return {
    getSession: vi.fn().mockResolvedValue({
      authenticated: true,
      user: {id: 'u1', email: 'ada@example.com', display_name: 'Ada', avatar_url: null},
      permissions,
      permission_availability: permissionAvailability
    }),
    issueAccessToken: vi.fn().mockResolvedValue({accessToken: 'token', expiresIn: 900}),
    refreshAccessToken: vi.fn().mockResolvedValue({accessToken: 'token-2', expiresIn: 900}),
    logout: vi.fn(),
    logoutAll
  };
}

it('orders Website, Account, Booking, Admin, and sign-out with verified global permission when Operations fails', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Operations offline')));
  const user = userEvent.setup();
  render(<AccountControlProvider client={sessionClient(['*'])} labels={labels} accountSiteUrl="https://account.alive.org.tw">
    <AccountControlView locale="ja" />
  </AccountControlProvider>);
  const trigger = await screen.findByRole('button', {name: labels.menu});
  await user.click(trigger);
  await waitFor(() => expect(captureHandledError).toHaveBeenCalled());
  const items = screen.getAllByRole('menuitem');
  expect(items.map(item => item.textContent)).toEqual(['Website', 'Manage account', 'Resource booking', 'Admin console', 'Sign out']);
  expect(items[0]).toHaveAttribute('href', '/ja');
  expect(items[1]).toHaveAttribute('href', 'https://account.alive.org.tw/profile');
  expect(items[2]).toHaveAttribute('href', 'https://booking-test.alive.org.tw/');
  expect(items[3]).toHaveAttribute('href', 'https://admin-test.alive.org.tw/');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

it('hides cached Admin access when current permissions are unavailable', async () => {
  const cached = createNavigationPresentation({key: 'hhc:navigation:www-web', allowedIds: ['admin', 'literature', 'member-videos']});
  cached.identify('u1'); cached.capture('u1')('account', ['admin']);
  render(<AccountControl client={sessionClient(['*'], {status: 'unavailable', code: 'permission_unavailable'})} labels={labels} />);
  await userEvent.click(await screen.findByRole('button', {name: 'Account menu'}));
  expect(screen.queryByRole('menuitem', {name: 'Admin console'})).not.toBeInTheDocument();
});

it.each([
  {responsibilities: [null], orgRoles: [], globalGrant: false},
  {responsibilities: [{responsibilityId: 'responsibility-1'}], orgRoles: [], globalGrant: false},
  {responsibilities: [], orgRoles: [{role: 'resource_manager'}], globalGrant: false},
  {responsibilities: [null], orgRoles: [], globalGrant: true}
])('ignores malformed Operations grants and keeps global grant $globalGrant', async ({responsibilities, orgRoles, globalGrant}) => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({
    ...managedAccessSnapshot, responsibilities, orgRoles
  })));
  function Access() { return <output>{`Bulletin access ${useBulletinAccess().status}`}</output>; }
  render(<AccountControlProvider client={sessionClient(globalGrant ? ['*'] : [])} labels={labels}>
    <AccountControlView />
    <Access />
  </AccountControlProvider>);
  await screen.findByText('Bulletin access available');
  await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
  if (globalGrant) expect(screen.getByRole('menuitem', {name: labels.adminManagement})).toBeVisible();
  else expect(screen.queryByRole('menuitem', {name: labels.adminManagement})).not.toBeInTheDocument();
});

it.each([
 ['small_group', true, 'allowed'],
 ['small_group', false, 'denied'],
 ['family', true, 'denied'],
 ['fellowship', true, 'denied'],
])('projects direct %s membership with church=%s as %s', async (kind, church, expected) => {
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({...managedAccessSnapshot,
  churchMembership: church ? managedAccessSnapshot.churchMembership : undefined,
  responsibilities:[], memberships:[{membershipId:'direct',orgUnit:{id:'unit',name:'Unit',kind}}],
 })))
 function Access() {return <output>{useOrganizationsAccess().status}</output>}
 render(<AccountControlProvider client={sessionClient([])} labels={labels}><Access /></AccountControlProvider>)
 expect(await screen.findByText(expected)).toBeInTheDocument()
})

it('uses a page-provided bulletin loading fallback without mounting private children or a nested main',()=>{
 const view=render(<main><BulletinAccessGate loadingFallback={<p>Bulletin skeleton</p>} messages={{title:'Bulletins',loading:'Checking',signInRequired:'Sign in',signIn:'Sign in',unavailable:'Unavailable'}}><p>Private issue</p></BulletinAccessGate></main>);
 expect(screen.getByText('Bulletin skeleton')).toBeInTheDocument();
 expect(screen.queryByText('Private issue')).not.toBeInTheDocument();
 expect(view.container.querySelectorAll('main')).toHaveLength(1);
});

it.each(['operations:secure-transfer:receive', 'operations:registrations:assigned', '*'])(
  'preserves the admin console entry for %s without granting new permissions',
  async permission => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({
      ...managedAccessSnapshot, responsibilities: [], orgRoles: []
    })));
    render(<AccountControl client={sessionClient([permission])} labels={labels} />);
    await userEvent.click(await screen.findByRole('button', {name: labels.menu}));
    expect(await screen.findByRole('menuitem', {name: labels.adminManagement})).toBeVisible();
  }
);
