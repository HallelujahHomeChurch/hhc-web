'use client';
import {labels as transferLabels} from '@/features/secure-transfer/labels';
import {retryInterruptedRead} from '@/lib/retry-interrupted-read';
import {onRecovery} from '@/lib/site-worker';

import {PrivateCoverProvider} from '@/lib/use-private-cover';
import {privateCoverCache} from '@/lib/private-cover-cache';

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {LoaderCircle, RotateCw, UserRound} from 'lucide-react';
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
import {Button, Dialog, IconButton, ProductAccountMenu} from '@hallelujahhomechurch/ui';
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
  adminManagement: string;
  manageAccount: string;
  organizationManagement: string;
  checking: string;
  retry: string;
  retrySession: string;
  retryAccess: string;
  sessionError: string;
  accessError: string;
  signInError: string;
  storageError: string;
  retrySignOut: string;
  close: string;
  hideSignOut: string;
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
  transferAccess: OrganizationsAccess | 'refreshing';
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

export function useMemberAccessRetry() {
  return useContext(AccountControlContext)?.retryOperationsAccess;
}

export function useOrganizationsAccess() {
  const context = useContext(AccountControlContext);
  return {status: context?.organizationsAccess ?? 'loading', retry: context?.retryOperationsAccess};
}

export function BulletinAccessGate({children, messages, loadingFallback, embedded = false}: {embedded?: boolean; children: ReactNode; loadingFallback?: ReactNode; messages?: {title: string; loading: string; signInRequired: string; signIn: string; unavailable: string}}) {
  const access = useBulletinAccess();
  const auth = useAccountAuth();
  const account = useContext(AccountControlContext);
  const signIn = useAccountSignIn();
  if (access.status === 'available' && access.editions.length) return children;
  const checking = auth.status === 'checking' || access.status === 'loading';
  if (checking && loadingFallback !== undefined) return loadingFallback;
  if (!messages) return null;
  const retry = auth.status === 'unavailable' ? account?.labels.retrySession
    : access.status === 'unavailable' ? account?.labels.retryAccess : undefined;
  const explanation = auth.status === 'unavailable' ? account?.labels.sessionError
    : access.status === 'unavailable' ? account?.labels.accessError : messages.unavailable;
  const Heading = embedded ? 'h2' : 'h1';
  return <div className={embedded ? 'shell max-sm:[&>section]:py-2.5 max-sm:[&>section>*+*]:mt-1.5' : 'shell py-16'}><section className="rounded-2xl border border-panel-border bg-paper p-5 text-center md:p-8" role="status">
    <Heading className="text-2xl font-semibold">{messages.title}</Heading>
    <p className="mt-4 text-muted">{checking ? messages.loading : auth.status === 'anonymous' ? messages.signInRequired : explanation}</p>
    {retry ? <Button className="mt-5" onPress={account?.retryOperationsAccess}>{retry}</Button> : null}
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

// Defer access to the actual browser store. A denied getter must not prevent
// rendering public pages, and OAuth must never use a nonpersistent substitute.
const accountStorage = {
  getItem: (key: string) => window.sessionStorage.getItem(key),
  setItem: (key: string, value: string) => window.sessionStorage.setItem(key, value),
  removeItem(key: string) {
    try {
      window.sessionStorage.removeItem(key);
    } catch (error) {
      // Clearing an optional retry hint must not interrupt a confirmed logout.
      if (key !== 'hhc:account-access-token-retry-at') throw error;
    }
  }
};

type AccountFeedback = 'signInError' | 'storageError' | 'signOutBlocked' | 'signOutError';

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
  // account-client 1.1.80 still retains A's token across A → unavailable → B.
  // Retire that runtime without emitting a cross-tab sign-out.
  const [generation, setGeneration] = useState(0);
  const {authRuntime, deferStart} = useMemo(() => ({
    authRuntime: createBrowserAccountAuthRuntime({client: sessionClient, oauth: resolvedOAuth, presentation, storage: accountStorage, onEvent: recordAccountAuthEvent}),
    deferStart: generation > 0
  }), [resolvedOAuth, sessionClient, presentation, generation]);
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
  const signInPending = useRef(false);
  const sessionCheck = useRef<Promise<AccountAuthState> | null>(null);
  const retryOperationsAccess = useCallback(() => {
    setRevalidatingAccessFor(authRuntime.getSnapshot());
    const check = authRuntime.getSnapshot().status === 'checking' ? authRuntime.start() : authRuntime.revalidate();
    sessionCheck.current = check;
    void check.finally(() => {
      if (sessionCheck.current === check) sessionCheck.current = null;
    });
  }, [authRuntime]);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible') retryOperationsAccess();
    };
    // Only a continuously visible editor can stay open through a focus check.
    const conceal = () => setMember(undefined);
    const visibility = () => {
      if (document.hidden) conceal();
      else visible();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) signInPending.current = false;
      visible();
    };
    const online = () => {
      if (auth.status === 'unavailable' && auth.error.status === 0) visible();
    };
    window.addEventListener('online', online);
    window.addEventListener('focus', visible);
    window.addEventListener('pageshow', restored);
    window.addEventListener('pagehide', conceal);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('focus', visible);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('pagehide', conceal);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [auth, retryOperationsAccess]);
  const sessionRetryUsed = useRef(false);
  useEffect(() => {
    if (auth.status !== 'unavailable') {
      sessionRetryUsed.current = false;
      return;
    }
    const {status, code} = auth.error;
    if (sessionRetryUsed.current || !(status === 0 || (status === 200 && code === 'INVALID_RESPONSE') || [502, 503, 504].includes(status))) return;
    const current = authRuntime.getSnapshot();
    return onRecovery(() => {
      if (authRuntime.getSnapshot() !== current) return;
      sessionRetryUsed.current = true;
      retryOperationsAccess();
    });
  }, [auth, authRuntime, retryOperationsAccess]);
  const logoutPending = useRef<{subject: string} | null>(null);
  const suppressPassiveSso = useRef(false);
  const [feedback, setFeedback] = useState<AccountFeedback | null>(null);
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
    let owner: string | null = null;
    const unsubscribe = authRuntime.subscribe(() => {
      const next = authRuntime.getSnapshot();
      const subject = next.status === 'authenticated' ? next.session.user.id : null;
      if (owner && next.status === 'unavailable') setGeneration(value => value + 1);
      if (owner !== subject) {
        setMember(undefined);
        signInPending.current = false;
        logoutPending.current = null;
        setFeedback(null);
        owner = subject;
      }
      if (next.status === 'authenticated' && next.session.permissionAvailability.status === 'available') {
        presentation.capture(next.session.user.id)('account', ['account', ...(canAccessAdmin(next.session.permissions) ? ['admin'] : [])]);
      }
      const verified = next.status === 'authenticated' && next.session.permissionAvailability.status === 'available';
      setManagedProjection(previous => verified && previous?.subject === subject ? previous : null);
      setBulletinProjection(previous => verified && previous?.subject === subject ? previous : null);
      setVideoProjection(previous => verified && previous?.subject === subject ? previous : null);
      setAuth(next);
    });
    const start = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', start);
      void authRuntime.start();
    };
    // After a transient failure, wait for a normal recovery signal or user retry.
    if (!deferStart) {
      document.addEventListener('visibilitychange', start);
      start();
    }
    return () => {
      document.removeEventListener('visibilitychange', start);
      logoutPending.current = null;
      sessionCheck.current = null;
      unsubscribe();
      authRuntime.dispose();
    };
  }, [authRuntime, deferStart, presentation]);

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
        const eligible = isNonEmptyString(snapshot.churchMembership?.membershipId);
        if (!eligible || !document.hidden) setMember({auth, access: eligible ? 'allowed' : 'denied'});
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

  const beginSignIn = useCallback(async (prompt?: 'none') => {
    if (signInPending.current) return;
    signInPending.current = true;
    try {
      const returnTo = unsubscribeLocale() ?? `${window.location.pathname}${window.location.search}${window.location.hash}`;
      await authRuntime.beginSignIn(returnTo, {prompt});
    } catch (error) {
      signInPending.current = false;
      captureHandledError(error, {operation: 'oauth.start'});
      return error instanceof DOMException && ['SecurityError', 'QuotaExceededError'].includes(error.name) ? 'storageError' : 'signInError';
    }
  }, [authRuntime]);

  const beginAuthorization = useCallback(async () => {
    const error = await beginSignIn();
    if (error) setFeedback(error);
  }, [beginSignIn]);

  useEffect(() => {
    try {
      if (auth.status === 'authenticated') {
        suppressPassiveSso.current = false;
        sessionStorage.removeItem(webPassiveSsoAttemptKey);
        return;
      }
      if (auth.status !== 'anonymous' || logoutPending.current || suppressPassiveSso.current || !shouldAttemptPassiveSso()) return;
      sessionStorage.setItem(webPassiveSsoAttemptKey, '1');
    } catch {
      // Skip silent sign-in if we cannot reliably remember the attempt.
      return;
    }
    void beginSignIn('none');
  }, [auth.status, beginSignIn]);

  const signOut = useCallback(async () => {
    if (!readerAccountId || logoutPending.current) return false;
    const attempt = {subject: readerAccountId};
    logoutPending.current = attempt;
    const isCurrent = () => {
      const current = authRuntime.getSnapshot();
      return logoutPending.current === attempt && current.status === 'authenticated' && current.session.user.id === attempt.subject;
    };
    let stopWatching: (() => void) | undefined;
    setFeedback(null);
    try {
      if (isWeeklyReaderEnabled()) {
        const {hasPendingReaderWrites, watchReaderStorageBlocked} = await import('@/features/weekly-reader/offline-store');
        if (!isCurrent()) return false;
        stopWatching = watchReaderStorageBlocked(blocked => {
          if (isCurrent()) setFeedback(blocked ? 'signOutBlocked' : null);
        });
        const pendingWrites = await hasPendingReaderWrites(readerAccountId);
        if (!isCurrent() || (pendingWrites && !window.confirm(labels.unsyncedWarning))) return false;
        const offline = await import('@/features/weekly-reader/offline-session');
        if (!isCurrent()) return false;
        await offline.forgetOfflineAccount(readerAccountId);
        if (!isCurrent()) return false;
        // The cookie may have changed while storage was blocked. Join any pending
        // session check before clearing shared covers or starting cookie-based logout.
        await authRuntime.revalidate();
      } else if (sessionCheck.current) {
        await sessionCheck.current;
      }
      if (!isCurrent()) return false;
      await privateCoverCache.setAccount(null);
      // A focus event during IndexedDB cleanup may have started a new check.
      // SDK signOut would discard its result, so wait before checking ownership.
      if (sessionCheck.current) await sessionCheck.current;
      if (!isCurrent()) return false;
      // A stale shared SSO hint must not restart OAuth after an explicit sign-out.
      suppressPassiveSso.current = true;
      await authRuntime.signOut();
      notifyAccountStateChange('sign-out');
      return true;
    } catch (error) {
      captureHandledError(error, {operation: 'account.signout'});
      if (isCurrent()) {
        // The SDK already cleared navigation. Rebuild from a verified session.
        setBulletinProjection(null);
        setVideoProjection(null);
        setManagedProjection(null);
        setScopedAdminAccessFor(null);
        await authRuntime.revalidate();
        if (isCurrent()) setFeedback('signOutError');
      }
      return false;
    } finally {
      stopWatching?.();
      if (logoutPending.current === attempt) {
        logoutPending.current = null;
        setFeedback(message => message === 'signOutBlocked' ? null : message);
      }
    }
  }, [authRuntime, labels.unsyncedWarning, readerAccountId]);

  function transferAccess(): OrganizationsAccess | 'refreshing' {
    if (auth.status !== 'authenticated' || auth.session.permissionAvailability.status !== 'available') return 'unavailable';
    if (member?.auth === auth && revalidatingAccessFor !== auth) return member.access;
    if (member?.access === 'allowed' && member.auth.status === 'authenticated'
      && member.auth.session.user.id === auth.session.user.id) return 'refreshing';
    return 'loading';
  }

  const blocked = feedback === 'signOutBlocked';
  const loggingOut = blocked || feedback === 'signOutError';
  return (
    <AccountControlContext.Provider value={{
      accountSiteUrl,
      auth,
      navigation,
      canOpenAdmin,
      transferAccess: transferAccess(),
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
      {feedback ? <Dialog isOpen title={loggingOut ? labels.signOut : labels.signIn}
        closeLabel={labels.close} onOpenChange={open => {if (!open) setFeedback(null);}}>
        <p data-account-feedback="">{labels[feedback]}</p>
        <div className="hhc-dialog__actions">
          {blocked ? <Button variant="secondary" onPress={() => setFeedback(null)}>{labels.hideSignOut}</Button>
            : loggingOut ? <Button variant="danger" onPress={() => void signOut()}>{labels.retrySignOut}</Button>
              : <Button onPress={() => {setFeedback(null); void beginAuthorization();}}>{labels.retry}</Button>}
        </div>
      </Dialog> : null}
    </AccountControlContext.Provider>
  );
}

export function AccountControlView({locale = defaultLocale, menuLabel}: {locale?: Locale; menuLabel?: string} = {}) {
  const context = useContext(AccountControlContext);
  if (!context) throw new Error('AccountControlView must be used inside AccountControlProvider.');

  const {accountSiteUrl, auth, canOpenAdmin, beginAuthorization, labels, signOut, retryOperationsAccess} = context;
  if (auth.status === 'checking') {
    return <button type="button" disabled aria-busy="true" aria-label={labels.checking}
      className="hhc-icon-button inline-grid size-11 place-items-center text-muted">
      <LoaderCircle className="motion-safe:animate-spin" size={21} aria-hidden="true" />
    </button>;
  }
  if (auth.status === 'unavailable') {
    return <IconButton aria-label={labels.retrySession} variant="ghost" onPress={retryOperationsAccess}
      icon={<RotateCw size={21} aria-hidden="true" />}/>;
  }
  if (auth.status === 'anonymous') {
    return <IconButton
      aria-label={labels.signIn}
      variant="ghost"
      icon={<UserRound size={21} aria-hidden="true" />}
      onPress={() => void beginAuthorization()}
    />;
  }

  const user = auth.session.user;
  const displayName = user.display_name || user.email.split('@')[0] || user.email;
  const bookingUrl = bookingSiteUrlForBrowser();
  const adminUrl = canOpenAdmin ? adminSiteUrlForBrowser() : null;
  return (
    <ProductAccountMenu key={user.id}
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
      user={{name: displayName, email: user.email, avatarUrl: user.avatar_url}}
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

// The opaque unsubscribe link is only valid on that page, never as an OAuth return URL.
function unsubscribeLocale() {
  const match = /^\/(zh-Hant|zh-Hans|en|ja|ko)\/newsletter\/unsubscribe\/?$/.exec(window.location.pathname);
  return match ? '/' + match[1] : null;
}

function shouldAttemptPassiveSso() {
  if (unsubscribeLocale()) return false;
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
