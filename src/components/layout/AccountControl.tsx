'use client';
import {labels as transferLabels} from '@/features/secure-transfer/labels';
import {retryInterruptedRead} from '@/lib/retry-interrupted-read';
import {onRecovery} from '@/lib/site-worker';

import {PrivateCoverProvider} from '@/lib/use-private-cover';
import {privateCoverCache} from '@/lib/private-cover-cache';

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {UserRound} from 'lucide-react';
import {
  createBrowserAccountAuthRuntime,
  createNavigationPresentation,
  emptyNavigationPresentation,
  type NavigationPresentation,
  type AccountAuthState,
  type AccountSessionClient,
  type BrowserOAuthConfig
} from '@hallelujahhomechurch/account-client';
import {canAccessAdmin} from '@hallelujahhomechurch/account-client/admin-access';
import {createOperationsClient, resolveAdminAccess} from '@hallelujahhomechurch/operations-client';
import {bulletinEditions, type BulletinEdition} from '@hallelujahhomechurch/preferences';
import {IconButton, ProductAccountMenu, Toast} from '@hallelujahhomechurch/ui';
import {captureHandledError} from '@/lib/observability';
import {recordAccountAuthEvent} from '@/lib/account-observability';
import {getSharedAccountSessionClient} from '@/lib/browser-bootstrap';
import {accountAuthorizeBaseUrlForBrowser, accountSessionBaseUrlForBrowser, accountSiteUrlForBrowser, adminSiteUrlForBrowser, bookingSiteUrlForBrowser} from '@/lib/account-origin';
import {defaultLocale, type Locale} from '@/i18n/locales';
import {isWeeklyReaderEnabled} from '@/features/weekly-reader/enabled';

export const accountStateEventName = 'hhc:account-state';
export const webPassiveSsoAttemptKey = 'hhc_web_passive_sso_attempted';

type AccountControlLabels = {
  menu: string;
  website: string;
  booking: string;
  projectionSystem: string;
  projectionWindowLabel: string;
  projectionPopupBlocked: string;
  adminManagement: string;
  manageAccount: string;
  organizationManagement: string;
  signIn: string;
  signOut: string;
  signOutError: string;
  signOutBlocked: string;
  unsyncedWarning: string;
};

type BulletinAccess =
  | {status: 'loading'; editions: readonly BulletinEdition[]}
  | {status: 'available'; editions: readonly BulletinEdition[]}
  | {status: 'unavailable'; editions: readonly BulletinEdition[]};

export type OrganizationsAccess = 'loading' | 'allowed' | 'denied' | 'unavailable';

type VideoAccess = 'loading' | 'available' | 'denied' | 'unavailable';

type AccountControlProps = {
  accountSiteUrl?: string;
  client?: AccountSessionClient;
  labels: AccountControlLabels;
  oauth?: BrowserOAuthConfig;
};

type AccountControlContextValue = {
  accountSiteUrl: string;
  auth: AccountAuthState;
  navigation: NavigationPresentation;
  canOpenAdmin: boolean;
  transferAccess: OrganizationsAccess;
  organizationsAccess: OrganizationsAccess;
  retryOperationsAccess: () => void;
  bulletinAccess: BulletinAccess;
  videoAccess: VideoAccess;
  beginAuthorization: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  refreshAfterUnauthorized: (rejectedToken: string) => Promise<string | null>;
  labels: AccountControlLabels;
  signOut: () => Promise<boolean>;
};

const AccountControlContext = createContext<AccountControlContextValue | null>(null);
const noBulletinAccess: BulletinAccess = {status: 'available', editions: []};
const unavailableBulletinAuthorization = {
  getAccessToken: async () => null,
  refreshAfterUnauthorized: async () => null
};
const entitlementByEdition = new Map(bulletinEditions.map(({series, locale}) => [`${series}/${locale}`, `bulletin.${series}.${locale}.access`]));

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function useAccountIdentity() {
  const account = useContext(AccountControlContext);
  return account?.auth.status === 'authenticated' ? account.auth.session.user.id : null;
}

export function useTransferAccess() {
  return useContext(AccountControlContext)?.transferAccess ?? 'loading';
}

export function useAccountSignIn() {
  return useContext(AccountControlContext)?.beginAuthorization;
}

export function useAccountAuth(): AccountAuthState {
  return useContext(AccountControlContext)?.auth ?? {status: 'checking'};
}

export function useBulletinAccess() {
  return useContext(AccountControlContext)?.bulletinAccess ?? noBulletinAccess;
}

export function useVideoAccess(): VideoAccess {
  return useContext(AccountControlContext)?.videoAccess ?? 'loading';
}

export function useCanReadBulletin() {
  return useBulletinAccess().editions.length > 0;
}

export function useNavigationPresentation() {
  return useContext(AccountControlContext)?.navigation ?? {...emptyNavigationPresentation, ready: true};
}

export function useAccountAuthorization() {
  const account = useContext(AccountControlContext);
  return useMemo(() => ({
    getAccessToken: account?.getAccessToken ?? unavailableBulletinAuthorization.getAccessToken,
    refreshAfterUnauthorized: account?.refreshAfterUnauthorized ?? unavailableBulletinAuthorization.refreshAfterUnauthorized
  }), [account?.getAccessToken, account?.refreshAfterUnauthorized]);
}

export const useBulletinAuthorization = useAccountAuthorization;

export function useOrganizationsAccess() {
  const context = useContext(AccountControlContext);
  return {status: context?.organizationsAccess ?? 'loading', retry: context?.retryOperationsAccess};
}

export function BulletinAccessGate({children, messages, loadingFallback}: {children: ReactNode; loadingFallback?: ReactNode; messages?: {title: string; loading: string; signInRequired: string; signIn: string; unavailable: string}}) {
  const access = useBulletinAccess();
  const auth = useAccountAuth();
  const signIn = useAccountSignIn();
  if (access.status === 'available' && access.editions.length) return children;
  const checking = auth.status === 'checking' || access.status === 'loading';
  if (checking && loadingFallback !== undefined) return loadingFallback;
  if (!messages) return null;
  return <div className="shell py-16"><section className="rounded-2xl border border-panel-border bg-paper p-8 text-center" role="status">
    <h1 className="text-2xl font-semibold">{messages.title}</h1>
    <p className="mt-4 text-muted">{checking ? messages.loading : auth.status === 'anonymous' ? messages.signInRequired : messages.unavailable}</p>
    {!checking && auth.status === 'anonymous' ? <button type="button" className="mt-5 min-h-11 rounded-full bg-primary-solid px-5 font-semibold text-primary-foreground" onClick={() => void signIn?.()}>{messages.signIn}</button> : null}
  </section></div>;
}

export function AccountControl(props: AccountControlProps) {
  return <AccountControlProvider {...props}><AccountControlView /></AccountControlProvider>;
}

export function AccountControlScope({children, ...props}: AccountControlProps & {children: ReactNode}) {
  return useContext(AccountControlContext) ? children : <AccountControlProvider {...props}>{children}</AccountControlProvider>;
}

export function AccountControlSlot(props: AccountControlProps) {
  return useContext(AccountControlContext) ? <AccountControlView /> : <AccountControl {...props} />;
}

export function AccountControlProvider({
  accountSiteUrl = accountSiteUrlForBrowser(),
  children,
  client,
  labels,
  oauth
}: AccountControlProps & {children: ReactNode}) {
  const sessionClient = useMemo(() => client ?? getSharedAccountSessionClient(), [client]);
  const resolvedOAuth = useMemo(() => oauth ?? webOAuthConfigForBrowser(), [oauth]);
  const presentation = useMemo(() => createNavigationPresentation({key: 'hhc:navigation:www-web', allowedIds: ['account', 'admin', 'literature-ministry', 'member-videos', 'organizations']}), []);
  const navigation = useSyncExternalStore(presentation.subscribe, presentation.getSnapshot, () => emptyNavigationPresentation);
  const authRuntime = useMemo(() => createBrowserAccountAuthRuntime({client: sessionClient, oauth: resolvedOAuth, presentation, onEvent: recordAccountAuthEvent}), [resolvedOAuth, sessionClient, presentation]);
  const operationsClient = useMemo(() => createOperationsClient({
    baseUrl: '',
    getAccessToken: authRuntime.getAccessToken,
    refreshAfterUnauthorized: authRuntime.refreshAfterUnauthorized
  }), [authRuntime]);
  const [auth, setAuth] = useState<AccountAuthState>(authRuntime.getSnapshot());
  const [bulletinProjection, setBulletinProjection] = useState<{subject: string; access: BulletinAccess} | null>(null);
  const [videoProjection, setVideoProjection] = useState<{subject: string; access: VideoAccess} | null>(null);
  const [managedProjection, setManagedProjection] = useState<{subject: string; status: OrganizationsAccess} | null>(null);
  const [member, setMember] = useState<{auth: AccountAuthState; access: OrganizationsAccess}>();
  const [scopedAdminAccessFor, setScopedAdminAccessFor] = useState<AccountAuthState | null>(null);
  const [revalidatingAccessFor, setRevalidatingAccessFor] = useState<AccountAuthState | null>(null);
  const retryOperationsAccess = useCallback(() => {
    setRevalidatingAccessFor(authRuntime.getSnapshot());
    void authRuntime.revalidate();
  }, [authRuntime]);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') retryOperationsAccess();
    };
    const online = () => {
      const current = authRuntime.getSnapshot();
      if (current.status === 'unavailable' && current.error.status === 0) visible();
    };
    window.addEventListener('online', online);
    window.addEventListener('focus', visible);
    window.addEventListener('pageshow', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('focus', visible);
      window.removeEventListener('pageshow', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [authRuntime, retryOperationsAccess]);
  const sessionRetryUsed = useRef(false);
  useEffect(() => {
    if (auth.status !== 'unavailable') {
      sessionRetryUsed.current = false;
      return;
    }
    const {status, code} = auth.error;
    if (sessionRetryUsed.current || !(status === 0 || (status === 200 && code === 'INVALID_RESPONSE') || [502, 503, 504].includes(status))) return;
    return onRecovery(() => {
      if (authRuntime.getSnapshot() !== auth) return;
      sessionRetryUsed.current = true;
      void authRuntime.revalidate();
    });
  }, [auth, authRuntime]);
  const logoutPending = useRef(false);
  const suppressPassiveSso = useRef(false);
  const [logoutBlocked, setLogoutBlocked] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const readerAccountId = auth.status === 'authenticated' ? auth.session.user.id : null;
  useEffect(() => {
    if (!isWeeklyReaderEnabled()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import('@/features/weekly-reader/offline-session').then(async offline => {
      if (disposed) return;
      stop = offline.watchOfflineAccount(accountId => {
        if (!readerAccountId || accountId === readerAccountId) return;
        if (accountId === null) {
          // Reader cleanup precedes account revocation. Let the account runtime
          // invalidate the session, without echoing an early logout to the sender.
          suppressPassiveSso.current = true;
          return;
        }
        authRuntime.clear();
      }, true);
      if (readerAccountId) await offline.prepareOfflineAccount(readerAccountId);
    }).catch(() => { /* Online access remains available when local storage is unavailable. */ });
    return () => {disposed = true; stop?.();};
  }, [readerAccountId, authRuntime]);
  const bulletinAccess = useMemo<BulletinAccess>(() => {
    if (auth.status !== 'authenticated') return noBulletinAccess;
    if (auth.session.permissionAvailability.status === 'unavailable') return {status: 'unavailable', editions: []};
    return bulletinProjection?.subject === auth.session.user.id ? bulletinProjection.access : {status: 'loading', editions: []};
  }, [auth, bulletinProjection]);
  const videoAccess: VideoAccess = auth.status !== 'authenticated' ? 'loading'
    : auth.session.permissionAvailability.status === 'unavailable' ? 'unavailable'
      : videoProjection?.subject === auth.session.user.id ? videoProjection.access : 'loading';
  const organizationsAccess: OrganizationsAccess = auth.status === 'anonymous' ? 'denied'
    : auth.status === 'unavailable' || (auth.status === 'authenticated' && auth.session.permissionAvailability.status === 'unavailable') ? 'unavailable'
      : auth.status === 'authenticated' && managedProjection?.subject === auth.session.user.id ? managedProjection.status : 'loading';

  const canOpenAdmin = auth.status === 'authenticated' && auth.session.permissionAvailability.status === 'available'
    && (canAccessAdmin(auth.session.permissions) || (scopedAdminAccessFor === auth && revalidatingAccessFor !== auth));

  useEffect(() => {
    const unsubscribe = authRuntime.subscribe(() => {
      const next = authRuntime.getSnapshot();
      if (next.status === 'authenticated' && next.session.permissionAvailability.status === 'available') {
        presentation.capture(next.session.user.id)('account', ['account', ...(canAccessAdmin(next.session.permissions) ? ['admin'] : [])]);
      }
      setManagedProjection(previous => next.status === 'authenticated'
        && next.session.permissionAvailability.status === 'available'
        && previous?.subject === next.session.user.id ? previous : null);
      setAuth(next);
    });
    const start = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', start);
      void authRuntime.start();
    };
    document.addEventListener('visibilitychange', start);
    start();
    return () => {
      document.removeEventListener('visibilitychange', start);
      unsubscribe();
      authRuntime.dispose();
    };
  }, [authRuntime, presentation]);

  useEffect(() => {
    const controller = new AbortController();
    if (auth.status !== 'authenticated') {
      return () => controller.abort();
    }
    if (auth.session.permissionAvailability.status === 'unavailable') {
      return () => controller.abort();
    }

    const commitNavigation = presentation.capture(auth.session.user.id);
    void retryInterruptedRead(() => operationsClient.getMyAccess(controller.signal), controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted || authRuntime.getSnapshot() !== auth) return;
        const entitlements = new Set(snapshot.entitlements.map(({entitlementCode}) => entitlementCode));
        const editions = bulletinEditions.filter(({series, locale}) => entitlements.has(entitlementByEdition.get(`${series}/${locale}`)!));
        const canReadOrganizations = Boolean(snapshot.churchMembership && (snapshot.responsibilities.length > 0 || snapshot.memberships.some(({orgUnit}) => orgUnit.kind === 'small_group')));
        if (!commitNavigation('operations', [...(editions.length ? ['literature-ministry'] : []), ...(entitlements.has('video.meeting-recordings.access') ? ['member-videos'] : []), ...(canReadOrganizations ? ['organizations'] : [])])) return;
        const validAdminGrants = Array.isArray(snapshot.responsibilities)
          && snapshot.responsibilities.every(grant => isNonEmptyString(grant?.responsibilityId) && isNonEmptyString(grant.orgUnit?.id))
          && Array.isArray(snapshot.orgRoles)
          && snapshot.orgRoles.every(grant => isNonEmptyString(grant?.role) && isNonEmptyString(grant.assignmentId) && isNonEmptyString(grant.orgUnit?.id));
        const adminAccess = validAdminGrants
          ? resolveAdminAccess([], {status: 'available', snapshot})
          : null;
        setMember({auth, access: isNonEmptyString(snapshot.churchMembership?.membershipId) ? 'allowed' : 'denied'});
        setScopedAdminAccessFor(adminAccess?.status === 'available' && adminAccess.destinations.length ? auth : null);
        setManagedProjection({subject: auth.session.user.id, status: canReadOrganizations ? 'allowed' : 'denied'});
        setBulletinProjection({
          subject: auth.session.user.id,
          access: {
            status: 'available',
            editions
          }
        });
        setVideoProjection({subject: auth.session.user.id, access: entitlements.has('video.meeting-recordings.access') ? 'available' : 'denied'});
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || authRuntime.getSnapshot() !== auth) return;
        captureHandledError(error, {operation: 'operations.access'});
        setMember({auth, access: 'unavailable'});
        setScopedAdminAccessFor(null);
        setManagedProjection({subject: auth.session.user.id, status: 'unavailable'});
        setBulletinProjection({subject: auth.session.user.id, access: {status: 'unavailable', editions: []}});
        setVideoProjection({subject: auth.session.user.id, access: 'unavailable'});
      });
    return () => controller.abort();
  }, [auth, authRuntime, operationsClient, presentation]);

  const beginAuthorization = useCallback(async (prompt?: 'none') => {
    try {
      await authRuntime.beginSignIn(`${window.location.pathname}${window.location.search}${window.location.hash}`, {prompt});
    } catch (error) {
      captureHandledError(error, {operation: 'oauth.start'});
    }
  }, [authRuntime]);

  useEffect(() => {
    if (auth.status === 'authenticated') {
      suppressPassiveSso.current = false;
      sessionStorage.removeItem(webPassiveSsoAttemptKey);
      return;
    }
    if (auth.status !== 'anonymous' || logoutPending.current || suppressPassiveSso.current || !shouldAttemptPassiveSso()) return;
    sessionStorage.setItem(webPassiveSsoAttemptKey, '1');
    void beginAuthorization('none');
  }, [auth.status, beginAuthorization]);

  const signOut = useCallback(async () => {
    if (logoutPending.current) return false;
    logoutPending.current = true;
    let stopWatching: (() => void) | undefined;
    setLogoutError('');
    try {
      if (isWeeklyReaderEnabled() && readerAccountId) {
        const {hasPendingReaderWrites, watchReaderStorageBlocked} = await import('@/features/weekly-reader/offline-store');
        stopWatching = watchReaderStorageBlocked(setLogoutBlocked);
        const pendingWrites = await hasPendingReaderWrites(readerAccountId);
        const current = authRuntime.getSnapshot();
        if (current.status === 'authenticated' && current.session.user.id !== readerAccountId) return false;
        if (pendingWrites && !window.confirm(labels.unsyncedWarning)) return false;
        const offline = await import('@/features/weekly-reader/offline-session');
        await offline.forgetOfflineAccount(readerAccountId);
      }
      await privateCoverCache.setAccount(null);
      if (readerAccountId) {
        const current = authRuntime.getSnapshot();
        if (current.status === 'authenticated' && current.session.user.id !== readerAccountId) return false;
      }
      // A stale shared SSO hint must not restart OAuth after an explicit sign-out.
      suppressPassiveSso.current = true;
      await authRuntime.signOut();
      notifyAccountStateChange('sign-out');
      return true;
    } catch (error) {
      captureHandledError(error, {operation: 'account.signout'});
      setLogoutError(labels.signOutError);
      return false;
    } finally {
      stopWatching?.();
      setLogoutBlocked(false);
      logoutPending.current = false;
    }
  }, [authRuntime, labels.signOutError, labels.unsyncedWarning, readerAccountId]);

  return (
    <AccountControlContext.Provider value={{
      accountSiteUrl,
      auth,
      navigation,
      canOpenAdmin,
      transferAccess: auth.status !== 'authenticated' || auth.session.permissionAvailability.status !== 'available'
        ? 'unavailable' : member?.auth === auth ? member.access : 'loading',
      organizationsAccess,
      retryOperationsAccess,
      bulletinAccess,
      videoAccess,
      beginAuthorization,
      getAccessToken: authRuntime.getAccessToken,
      refreshAfterUnauthorized: authRuntime.refreshAfterUnauthorized,
      labels,
      signOut
    }}>
      <PrivateCoverProvider accountId={auth.status==='anonymous'||videoAccess==='denied'?null:auth.status==='authenticated'&&videoAccess==='available'?auth.session.user.id:undefined}>{children}</PrivateCoverProvider>
      {logoutBlocked || logoutError ? <div className="fixed right-6 top-20 z-50 max-w-[min(360px,calc(100vw-32px))]"><Toast tone={logoutError ? "danger" : "warning"}>{logoutError || labels.signOutBlocked}</Toast></div> : null}
    </AccountControlContext.Provider>
  );
}

export function AccountControlView({locale = defaultLocale, menuLabel}: {locale?: Locale; menuLabel?: string} = {}) {
  const context = useContext(AccountControlContext);
  if (!context) throw new Error('AccountControlView must be used inside AccountControlProvider.');

  const {accountSiteUrl, auth, navigation, canOpenAdmin, beginAuthorization, labels, signOut} = context;
  if ((auth.status === 'checking' || auth.status === 'unavailable') && !navigation.subjectId) {
    return <span className="inline-block size-10 shrink-0" aria-hidden="true" />;
  }
  if (auth.status === 'anonymous') {
    return <IconButton
      aria-label={labels.signIn}
      variant="ghost"
      icon={<UserRound size={21} aria-hidden="true" />}
      onPress={() => void beginAuthorization()}
    />;
  }

  const user = auth.status === 'authenticated' ? auth.session.user : null;
  const displayName = user ? user.display_name || user.email.split('@')[0] || user.email : '';
  const bookingUrl = bookingSiteUrlForBrowser();
  const adminUrl = canOpenAdmin ? adminSiteUrlForBrowser() : null;
  return (
    <ProductAccountMenu
      labels={{menu: menuLabel ?? labels.menu, greeting: displayName || labels.manageAccount, manageAccount: labels.manageAccount, signOut: labels.signOut}}
      destinations={{
        website: {label: labels.website, href: `/${locale}`},
        account: {label: labels.manageAccount, href: `${accountSiteUrl}/profile`},
        booking: bookingUrl ? {label: labels.booking, href: bookingUrl} : undefined,
        ...(process.env.NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK?.trim() && context.transferAccess === 'allowed'
          ? {secureTransfer: {label: transferLabels[locale].title, href: `/${locale}/secure`}} : {}),
        admin: adminUrl ? {label: labels.adminManagement, href: adminUrl} : undefined
      }}
      onSignOut={() => void signOut()}
      user={{name: displayName, email: user?.email ?? '', avatarUrl: user ? user.avatar_url : '/assets/brand/account-placeholder.svg'}}
    />
  );
}

export function notifyAccountStateChange(type: 'profile-changed' | 'sign-out') {
  window.dispatchEvent(new CustomEvent(accountStateEventName, {detail: {type}}));
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(accountStateEventName);
  channel.postMessage({type});
  channel.close();
}

function shouldAttemptPassiveSso() {
  return document.cookie.split(';').some((cookie) => cookie.trim() === 'hhc_sso_hint=1')
    && sessionStorage.getItem(webPassiveSsoAttemptKey) !== '1';
}

export function webOAuthConfigForBrowser(): BrowserOAuthConfig {
  const origin = typeof window === 'undefined' ? 'https://www.alive.org.tw' : window.location.origin;
  return {
    authorizeBaseUrl: accountAuthorizeBaseUrlForBrowser(),
    tokenBaseUrl: accountSessionBaseUrlForBrowser(),
    clientId: 'www-web',
    redirectUri: `${origin}/oauth/callback`,
    scope: 'openid profile email'
  };
}
