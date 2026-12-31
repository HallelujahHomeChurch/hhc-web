'use client';

import {useEffect, useId, useRef, useState} from 'react';
import {Bell, BellOff, LoaderCircle, X} from 'lucide-react';
import {IconButton} from '@hallelujahhomechurch/ui';
import type {Locale} from '@/i18n/locales';
import {afterPageLoad, onRecovery, registerSiteWorker} from '@/lib/site-worker';
import {getSharedPushConfig} from '@/lib/browser-bootstrap';
import {whenPromptIdle} from './prompt-idle';
import {useAccountAuth} from './AccountControl';
import {isIOSDevice, isStandaloneWebApp} from '@/lib/pwa-capabilities';
import {captureHandledError} from '@/lib/observability';

const installationKey = 'hhc_push_installation_id';
const promptVisitKey = 'hhc_push_prompt_visits';
const promptSnoozeKey = 'hhc_push_prompt_snooze_until';
const legacyRegistrationSyncKey = 'hhc_push_registration_sync';
const registrationStateKey = 'hhc_push_registration_state';
const registrationLeaseKey = 'hhc_push_registration_lease';
const registrationCooldownKey = 'hhc_push_registration_cooldown';
const accountBindingSyncKey = 'hhc_push_account_binding_sync';
const promptDelay = 8000;
const laterCooldown = 14 * 24 * 60 * 60 * 1000;
const dismissCooldown = 30 * 24 * 60 * 60 * 1000;
const registrationLeaseDuration = 30_000;
const minimumRetryCooldown = 60_000;

type Labels = {
  enable: string;
  disable: string;
  pending: string;
  denied: string;
  error: string;
  promptTitle: string;
  promptBody: string;
  promptAction: string;
  promptLater: string;
  promptDismiss: string;
  installPrompt: string;
};

type WebPushControlProps = {
  labels: Labels;
  locale: Locale;
  autoPrompt?: boolean;
};

type State = 'checking' | 'off' | 'on' | 'pending' | 'denied' | 'error' | 'unsupported';

function applicationServerKey(value: string) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

function installationId() {
  const existing = localStorage.getItem(installationKey);
  if (existing) return existing;
  const value = crypto.randomUUID();
  localStorage.setItem(installationKey, value);
  return value;
}

const pendingSyncs = new Map<string, Promise<boolean>>();
const pendingRegistrations = new Map<string, Promise<boolean>>();

function syncOnce(key: string, value: string, operation: () => Promise<boolean>) {
  if (sessionStorage.getItem(key) === value) return Promise.resolve(true);
  const requestKey = `${key}:${value}`;
  const existing = pendingSyncs.get(requestKey);
  if (existing) return existing;

  const pending = operation().then((success) => {
    if (success) sessionStorage.setItem(key, value);
    return success;
  }).finally(() => pendingSyncs.delete(requestKey));
  pendingSyncs.set(requestKey, pending);
  return pending;
}

function clearPushSyncState() {
  try {
    sessionStorage.removeItem(legacyRegistrationSyncKey);
    sessionStorage.removeItem(accountBindingSyncKey);
    localStorage.removeItem(registrationStateKey);
    localStorage.removeItem(registrationLeaseKey);
    localStorage.removeItem(registrationCooldownKey);
  } catch {
    // An unavailable cache must not prevent showing blocked-permission help.
  }
}

function storedFingerprint(key: string) {
  const [fingerprint = '', timestamp = ''] = (localStorage.getItem(key) ?? '').split(':');
  const value = Number(timestamp);
  return /^[0-9a-f]{64}$/.test(fingerprint) && Number.isFinite(value) ? {fingerprint, timestamp: value} : null;
}

function storeFingerprint(key: string, fingerprint: string, timestamp: number) {
  localStorage.setItem(key, `${fingerprint}:${Math.floor(timestamp)}`);
}

async function subscriptionFingerprint(subscription: PushSubscription, locale: Locale) {
  const value = subscription.toJSON();
  const input = JSON.stringify([
    locale,
    value.endpoint ?? '',
    value.expirationTime ?? null,
    value.keys?.p256dh ?? '',
    value.keys?.auth ?? ''
  ]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function retryDelay(response: Response) {
  const value = response.headers.get('Retry-After')?.trim() ?? '';
  const seconds = Number(value);
  if (value && Number.isFinite(seconds)) return Math.max(minimumRetryCooldown, seconds * 1000);
  const date = Date.parse(value);
  return Math.max(minimumRetryCooldown, Number.isFinite(date) ? date - Date.now() : 0);
}

async function bindInstallationToAccount(account: ReturnType<typeof useAccountAuth>) {
  try {
    if (account.status === 'anonymous') {
      sessionStorage.removeItem(accountBindingSyncKey);
      return true;
    }
    if (account.status !== 'authenticated') return false;

    const installation = installationId();
    return await syncOnce(accountBindingSyncKey, `${installation}:${account.session.user.id}`, async () => {
      const csrf = await fetch('/api/account/v1/csrf-token', {
        credentials: 'include',
        headers: {Accept: 'application/json'},
        cache: 'no-store'
      });
      if (!csrf.ok) {
        captureHandledError(new Error('Push binding CSRF request failed'), {operation: 'push.account_binding', level: 'warning', tags: {status: csrf.status}});
        return false;
      }
      const {csrf_token: csrfToken} = await csrf.json() as {csrf_token?: string};
      if (!csrfToken) return false;

      const response = await fetch('/api/account/v1/push-subscriptions/bind', {
        method: 'POST',
        credentials: 'include',
        headers: {'Content-Type': 'application/json', 'x-csrf-token': csrfToken},
        body: JSON.stringify({installation_id: installation})
      });
      if (!response.ok) captureHandledError(new Error('Push account binding failed'), {operation: 'push.account_binding', level: 'warning', tags: {status: response.status}});
      return response.ok;
    });
  } catch (error) {
    captureHandledError(error, {operation: 'push.account_binding', level: 'warning'});
    return false;
  }
}

async function registerSubscription(subscription: PushSubscription, locale: Locale) {
  try {
    const fingerprint = await subscriptionFingerprint(subscription, locale);
    if (storedFingerprint(registrationStateKey)?.fingerprint === fingerprint) return true;

    const cooldown = storedFingerprint(registrationCooldownKey);
    if (cooldown?.fingerprint === fingerprint && cooldown.timestamp > Date.now()) return false;

    const existing = pendingRegistrations.get(fingerprint);
    if (existing) return await existing;

    const lease = storedFingerprint(registrationLeaseKey);
    if (lease?.fingerprint === fingerprint && lease.timestamp > Date.now()) return false;
    storeFingerprint(registrationLeaseKey, fingerprint, Date.now() + registrationLeaseDuration);

    const installation = installationId();
    const pending = (async () => {
      const response = await fetch('/api/engagement/v1/push/subscriptions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({installationId: installation, locale, subscription: subscription.toJSON()})
      });
      if (response.status === 429) {
        storeFingerprint(registrationCooldownKey, fingerprint, Date.now() + retryDelay(response));
        return false;
      }
      if (!response.ok) {
        captureHandledError(new Error('Push registration failed'), {operation: 'push.registration', level: 'warning', tags: {status: response.status, locale}});
        return false;
      }
      storeFingerprint(registrationStateKey, fingerprint, Date.now());
      localStorage.removeItem(registrationCooldownKey);
      return true;
    })().finally(() => {
      pendingRegistrations.delete(fingerprint);
      if (storedFingerprint(registrationLeaseKey)?.fingerprint === fingerprint) {
        localStorage.removeItem(registrationLeaseKey);
      }
    });
    pendingRegistrations.set(fingerprint, pending);
    return await pending;
  } catch (error) {
    captureHandledError(error, {operation: 'push.registration', level: 'warning', tags: {locale}});
    return false;
  }
}

async function reconcileSubscription(
  subscription: PushSubscription,
  locale: Locale,
  account: ReturnType<typeof useAccountAuth>,
  isActive: () => boolean
) {
  if (!isActive()) return false;
  const anonymousCleanup = account.status === 'anonymous' ? bindInstallationToAccount(account) : undefined;
  if (!await registerSubscription(subscription, locale) || !isActive()) return false;
  return anonymousCleanup ?? bindInstallationToAccount(account);
}

function capturePushError(error: unknown, operation: string, locale: Locale, phase?: string) {
  const aborted = (error !== null && typeof error === 'object' && 'name' in error && error.name === 'AbortError')
    || (typeof error === 'string' && error.startsWith('AbortError:'));
  captureHandledError(error, {operation, ...(aborted ? {level: 'warning' as const} : {}), tags: {locale, ...(phase ? {phase} : {})}});
}

export function WebPushControl({labels, locale, autoPrompt = false}: WebPushControlProps) {
  const account = useAccountAuth();
  const [state, setState] = useState<State>('checking');
  const subject = account.status === 'authenticated' ? account.session.user.id : account.status === 'anonymous' ? 'anonymous' : null;
  const visit = useRef<{subject: string; eligible: boolean} | null>(null);
  const [prompt, setPrompt] = useState<{kind: 'automatic' | 'manual'; subject: string | null} | null>(null);
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [bindingPending, setBindingPending] = useState(false);
  const [setupAttempt, setSetupAttempt] = useState(0);
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const vapidPublicKey = useRef('');
  const promptTitleId = useId();
  const promptTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    const cancelLoad = afterPageLoad(async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in globalThis) || !('Notification' in globalThis)) {
        if (active) setState('unsupported');
        return;
      }
      let phase = 'registration';
      try {
        const serviceWorker = await registerSiteWorker();
        if (!active) return;
        if (!serviceWorker?.pushManager
          || typeof serviceWorker.pushManager.getSubscription !== 'function'
          || typeof serviceWorker.pushManager.subscribe !== 'function') {
          registration.current = null;
          if (active) setState('unsupported');
          return;
        }
        phase = 'config';
        const config = await getSharedPushConfig();
        if (!active) return;
        registration.current = serviceWorker;
        vapidPublicKey.current = config.vapidPublicKey;
        phase = 'subscription';
        // Desktop WebKit can restart the page when queried before notification consent.
        const subscription = Notification.permission === 'granted'
          ? await serviceWorker.pushManager.getSubscription()
          : null;
        if (!active) return;
        if (subscription) {
          void reconcileSubscription(subscription, locale, account, () => active).then((synced) => {
            if (active) setBindingPending(!synced);
          });
        } else clearPushSyncState();
        if (active) setState(Notification.permission === 'denied' ? 'denied' : subscription ? 'on' : 'off');
      } catch (error) {
        if (active) {
          capturePushError(error, 'push.setup', locale, phase);
          setState('error');
        }
      }
    });

    return () => {
      active = false;
      cancelLoad();
    };
  }, [account, locale, setupAttempt]);

  useEffect(() => {
    if (state !== 'error' || setupAttempt !== 0 || registration.current) return;
    return onRecovery(() => setSetupAttempt(1));
  }, [state, setupAttempt]);

  useEffect(() => {
    if (visit.current && visit.current.subject !== subject) visit.current.eligible = false;
    if (!autoPrompt || !subject || state !== 'off' || Notification.permission !== 'default') return;
    if (!visit.current) {
      let eligible = false;
      try {
        const visits = Number.parseInt(localStorage.getItem(promptVisitKey) ?? '0', 10) || 0;
        localStorage.setItem(promptVisitKey, String(visits + 1));
        eligible = visits > 0;
      } catch {
        // A first visit cannot be distinguished from a repeat without storage.
      }
      visit.current = {subject, eligible};
    }
    const current = visit.current;
    if (!current.eligible) return;
    let cancelWait: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      cancelWait = whenPromptIdle(() => {
        if (!current.eligible || Notification.permission !== 'default') return;
        try {
          if (Number(localStorage.getItem(promptSnoozeKey)) > Date.now()) return;
        } catch {
          return;
        }
        current.eligible = false;
        setPrompt({kind: 'automatic', subject});
      }, {avoidPlayer: true});
    }, promptDelay);
    return () => {
      window.clearTimeout(timer);
      cancelWait?.();
    };
  }, [autoPrompt, state, subject]);

  useEffect(() => {
    if (!bindingPending || state !== 'on') return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (Notification.permission !== 'granted') {
        setBindingPending(false);
        setState(Notification.permission === 'denied' ? 'denied' : 'off');
        return;
      }
      void registration.current?.pushManager.getSubscription().then(async (subscription) => {
        if (!active) return;
        if (!subscription) {
          setBindingPending(false);
          return;
        }
        const synced = await reconcileSubscription(subscription, locale, account, () => active);
        if (active) setBindingPending(!synced);
      }).catch((error) => {
        if (!active) return;
        capturePushError(error, 'push.retry', locale);
        setState('error');
      });
    }, 30000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [account, bindingPending, locale, state]);

  const shouldYield = prompt?.kind === 'automatic' && !autoPrompt && !focused && !hovered && state !== 'pending';
  if (prompt && (prompt.subject !== subject || shouldYield)) setPrompt(null);
  if (state === 'unsupported') return null;

  const pending = state === 'checking' || state === 'pending';
  const label = pending ? labels.pending : state === 'on' ? labels.disable : state === 'denied' ? labels.denied : state === 'error' ? labels.error : labels.enable;

  async function updateSubscription() {
    if (state === 'error') {
      setState('checking');
      setSetupAttempt((attempt) => attempt + 1);
      return;
    }
    const serviceWorker = registration.current;
    if (!serviceWorker || !vapidPublicKey.current || pending) return;
    if (Notification.permission === 'denied') {
      setState('denied');
      setPrompt({kind: 'manual', subject});
      return;
    }
    setState('pending');

    try {
      if (state === 'on') {
        const current = Notification.permission === 'granted' ? await serviceWorker.pushManager.getSubscription() : null;
        if (!current) {
          clearPushSyncState();
          setBindingPending(false);
          setState('off');
          return;
        }
        const response = await fetch('/api/engagement/v1/push/subscriptions', {
          method: 'DELETE',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({installationId: installationId()})
        });
        if (!response.ok || !(await current.unsubscribe())) throw new Error('unsubscribe failed');
        clearPushSyncState();
        setState('off');
        setPrompt(null);
        return;
      }

      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }

      const subscription = await serviceWorker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey(vapidPublicKey.current)
      });
      if (!await registerSubscription(subscription, locale)) {
        await subscription.unsubscribe();
        throw new Error('subscription registration failed');
      }
      const bound = await bindInstallationToAccount(account);
      setBindingPending(!bound);
      setState('on');
      setPrompt(null);
    } catch (error) {
      capturePushError(error, 'push.update', locale);
      setState('error');
    }
  }

  function deferPrompt(duration: number) {
    try {
      localStorage.setItem(promptSnoozeKey, String(Date.now() + duration));
    } catch {
      // Dismiss this invitation even if the preference cannot be saved.
    }
    setPrompt(null);
    if (prompt?.kind === 'manual') promptTrigger.current?.focus({preventScroll: true});
  }

  const standalone = typeof window !== 'undefined' && isStandaloneWebApp();
  const requiresInstall = typeof window !== 'undefined' && isIOSDevice() && !standalone;
  const promptBody = state === 'error' ? labels.error : state === 'denied' ? labels.denied : requiresInstall ? labels.installPrompt : labels.promptBody;

  return (
    <>
      <IconButton
        type="button"
        aria-label={label}
        data-account-binding={bindingPending ? 'retrying' : undefined}
        isDisabled={pending}
        onPress={event => {
          if (state === 'denied' && event.target instanceof HTMLElement) promptTrigger.current = event.target;
          void updateSubscription();
        }}
        variant="soft"
        size="lg"
        icon={pending ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : state === 'on' ? <BellOff className="size-5" aria-hidden="true" /> : <Bell className="size-5" aria-hidden="true" />}
      />
      {prompt ? (
        <section
          role="dialog"
          aria-labelledby={promptTitleId}
          data-push-prompt={prompt.kind}
          onFocus={() => setFocused(true)}
          onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);}}
          onPointerEnter={event => {if (event.pointerType !== 'touch') setHovered(true);}}
          onPointerLeave={() => setHovered(false)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              deferPrompt(dismissCooldown);
            }
          }}
          className="fixed bottom-[calc(var(--site-bottom-inset,env(safe-area-inset-bottom,0px))+12px)] right-4 z-40 grid max-h-[calc(100dvh-var(--site-bottom-inset,env(safe-area-inset-bottom,0px))-24px)] w-[min(360px,calc(100vw-32px))] gap-4 overflow-y-auto overscroll-contain rounded-lg border border-line bg-paper p-5 shadow-xl [overflow-wrap:anywhere]"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="grid gap-1.5">
              <h2 id={promptTitleId} className="text-base font-bold text-ink">{labels.promptTitle}</h2>
              <p className="text-sm leading-6 text-muted">{promptBody}</p>
            </div>
            <button
              type="button"
              aria-label={labels.promptDismiss}
              onClick={() => deferPrompt(dismissCooldown)}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-primary-soft hover:text-primary"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => deferPrompt(laterCooldown)} className="min-h-11 px-3 font-semibold text-muted hover:text-primary">
              {labels.promptLater}
            </button>
            {state !== 'denied' && !requiresInstall ? (
              <button type="button" disabled={pending} onClick={updateSubscription} className="min-h-11 rounded-full bg-primary-solid px-4 font-semibold text-primary-foreground hover:bg-primary-solid-hover">
                {pending ? labels.pending : labels.promptAction}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  );
}
