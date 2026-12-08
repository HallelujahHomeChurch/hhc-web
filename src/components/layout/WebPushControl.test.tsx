import {act, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {AccountAuthState} from '@hallelujahhomechurch/account-client';
import {resetBrowserBootstrap} from '@/lib/browser-bootstrap';
import {WebPushControl} from './WebPushControl';

const captureHandledError = vi.hoisted(() => vi.fn());
const account = vi.hoisted(() => ({current: {status: 'anonymous'} as AccountAuthState}));
vi.mock('@/lib/observability', () => ({captureHandledError}));
vi.mock('./AccountControl', () => ({useAccountAuth: () => account.current}));

const labels = {
  enable: 'Enable notifications',
  disable: 'Disable notifications',
  pending: 'Updating notifications',
  denied: 'Notifications are blocked in your browser',
  error: 'Unable to update notifications. Try again.',
  promptTitle: 'Stay informed',
  promptBody: 'Receive important church updates on this device.',
  promptAction: 'Enable notifications',
  promptLater: 'Later',
  promptDismiss: 'Dismiss',
  installPrompt: 'Add this website to your Home Screen to enable notifications.'
};

function pushSubscription(endpoint = 'https://push.example.test/existing', auth = 'existing-auth') {
  return {
    unsubscribe: vi.fn().mockResolvedValue(true),
    toJSON: () => ({
      endpoint,
      expirationTime: null,
      keys: {p256dh: 'existing-p256dh', auth}
    })
  };
}

describe('WebPushControl', () => {
  const requestPermission = vi.fn();
  const subscribe = vi.fn();
  const getSubscription = vi.fn();
  const registration = {pushManager: {getSubscription, subscribe}};

  beforeEach(() => {
    account.current = {status: 'anonymous'};
    captureHandledError.mockClear();
    resetBrowserBootstrap();
    localStorage.clear();
    sessionStorage.clear();
    requestPermission.mockReset().mockResolvedValue('granted');
    getSubscription.mockReset().mockResolvedValue(null);
    subscribe.mockReset().mockResolvedValue({
      toJSON: () => ({
        endpoint: 'https://push.example.test/subscription',
        expirationTime: null,
        keys: {p256dh: 'p256dh', auth: 'auth'}
      }),
      unsubscribe: vi.fn().mockResolvedValue(true)
    });

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: {permission: 'default', requestPermission}
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {register: vi.fn().mockResolvedValue(registration)}
    });
    Object.defineProperty(globalThis, 'PushManager', {configurable: true, value: class {}});
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/push/config')) {
        return new Response(JSON.stringify({data: {vapidPublicKey: 'AQID'}}), {status: 200});
      }
      if (url.endsWith('/push/subscriptions') && init?.method === 'POST') {
        return new Response(JSON.stringify({data: {status: 'active'}}), {status: 201});
      }
      return new Response(null, {status: 404});
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for permission and subscribes only after an explicit click', async () => {
    const user = userEvent.setup();
    render(<WebPushControl locale="en" labels={labels} />);

    const button = await screen.findByRole('button', {name: labels.enable});
    expect(requestPermission).not.toHaveBeenCalled();

    await user.click(button);

    expect(await screen.findByRole('button', {name: labels.disable})).toBeInTheDocument();
    expect(subscribe).toHaveBeenCalledOnce();
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: new Uint8Array([1, 2, 3])
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/engagement/v1/push/subscriptions',
      expect.objectContaining({method: 'POST'})
    );
  });

  it.each([
    undefined,
    {},
    {pushManager: {}},
    {pushManager: {getSubscription: vi.fn()}},
    {pushManager: {subscribe: vi.fn()}},
  ])('hides unsupported returned capabilities without binding an account: %s', async (returned) => {
    account.current = authenticatedAccount();
    vi.mocked(navigator.serviceWorker.register).mockResolvedValue(returned as unknown as ServiceWorkerRegistration);
    const {container} = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(captureHandledError).not.toHaveBeenCalled();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/push-subscriptions/bind'))).toBe(false);
  });

  it('shares registration and retries a failed startup once when connectivity returns', async () => {
    const register = vi.mocked(navigator.serviceWorker.register);
    register.mockRejectedValueOnce(new TypeError('cannot start'));
    render(<><WebPushControl locale="en" labels={labels} /><WebPushControl locale="en" labels={labels} /></>);
    await waitFor(() => expect(screen.getAllByRole('button', {name: labels.error})).toHaveLength(2));
    expect(register).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(screen.getAllByRole('button', {name: labels.enable})).toHaveLength(2));
    expect(register).toHaveBeenCalledTimes(2);
  });

  it('reports an initialization failure', async () => {
    vi.mocked(navigator.serviceWorker.register).mockRejectedValue(new Error('registration failed'));

    render(<WebPushControl locale="en" labels={labels} />);

    expect(await screen.findByRole('button', {name: labels.error})).toBeInTheDocument();
    expect(captureHandledError).toHaveBeenCalledWith(expect.anything(), {operation: 'push.setup', tags: {locale: 'en', phase: 'registration'}});
  });

  it.each([
    new DOMException('Error retrieving push subscription.', 'AbortError'),
    'AbortError: Failed to register a ServiceWorker: script fetch failed'
  ])('keeps browser setup aborts observable as warnings and allows retry: %s', async (error) => {
    const user = userEvent.setup();
    vi.mocked(navigator.serviceWorker.register).mockRejectedValueOnce(error);
    render(<WebPushControl locale="en" labels={labels} />);

    await user.click(await screen.findByRole('button', {name: labels.error}));

    expect(await screen.findByRole('button', {name: labels.enable})).toBeInTheDocument();
    expect(captureHandledError).toHaveBeenCalledWith(error, {
      operation: 'push.setup', level: 'warning', tags: {locale: 'en', phase: 'registration'}
    });
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('rechecks a subscription after a setup retrieval abort without changing the subscription', async () => {
    const user = userEvent.setup();
    const error = new DOMException('Error retrieving push subscription.', 'AbortError');
    getSubscription.mockRejectedValueOnce(error);
    render(<WebPushControl locale="en" labels={labels} />);

    await user.click(await screen.findByRole('button', {name: labels.error}));

    expect(await screen.findByRole('button', {name: labels.enable})).toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(captureHandledError).toHaveBeenCalledWith(error, {
      operation: 'push.setup', level: 'warning', tags: {locale: 'en', phase: 'subscription'}
    });
  });

  it('handles subscription retrieval failure during binding retry', async () => {
    account.current = authenticatedAccount();
    getSubscription.mockResolvedValueOnce(pushSubscription());
    vi.useFakeTimers();
    render(<WebPushControl locale="en" labels={labels} />);
    await vi.waitFor(() => expect(screen.getByRole('button', {name: labels.disable}))
      .toHaveAttribute('data-account-binding', 'retrying'));
    const error = new DOMException('Error retrieving push subscription.', 'AbortError');
    getSubscription.mockRejectedValueOnce(error);

    await act(async () => vi.advanceTimersByTimeAsync(30000));

    expect(screen.getByRole('button', {name: labels.error})).toBeInTheDocument();
    expect(captureHandledError).toHaveBeenCalledWith(error, {
      operation: 'push.retry', level: 'warning', tags: {locale: 'en'}
    });
  });

  it('registers an existing subscription before binding it without exposing a user id', async () => {
    account.current = authenticatedAccount();
    let finishRegistration!: (response: Response) => void;
    const registrationResponse = new Promise<Response>((resolve) => { finishRegistration = resolve; });
    const existingSubscription = {
      unsubscribe: vi.fn(),
      toJSON: () => ({
        endpoint: 'https://push.example.test/existing',
        expirationTime: null,
        keys: {p256dh: 'existing-p256dh', auth: 'existing-auth'}
      })
    };
    getSubscription.mockResolvedValue(existingSubscription);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/push/config')) {
        return new Response(JSON.stringify({data: {vapidPublicKey: 'AQID'}}), {status: 200});
      }
      if (url.endsWith('/session')) {
        return Response.json({authenticated: true, user: {id: 'private-user-id', email: 'user@example.test', display_name: 'User', avatar_url: null, permissions: []}});
      }
      if (url.endsWith('/csrf-token')) {
        return new Response(JSON.stringify({csrf_token: 'csrf-value'}), {status: 200});
      }
      if (url.endsWith('/push-subscriptions/bind') && init?.method === 'POST') {
        return new Response(null, {status: 204});
      }
      if (url.endsWith('/push/subscriptions') && init?.method === 'POST') {
        return registrationResponse;
      }
      return new Response(null, {status: 404});
    }));

    render(<WebPushControl locale="en" labels={labels} />);

    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toBe(true));
    const refreshCall = vi.mocked(fetch).mock.calls.find(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    );
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      installationId: expect.any(String),
      locale: 'en',
      subscription: existingSubscription.toJSON()
    });
    expect(vi.mocked(fetch).mock.calls.some(([url]) =>
      String(url).endsWith('/push-subscriptions/bind')
    )).toBe(false);
    await act(async () => finishRegistration(Response.json({data: {status: 'active'}})));

    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/account/v1/push-subscriptions/bind',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({'x-csrf-token': 'csrf-value'}),
        body: expect.stringContaining('installation_id')
      })
    ));
    const bindCall = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/push-subscriptions/bind'));
    expect(bindCall?.[1]?.body).not.toContain('private-user-id');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('waits for successful registration on retry before binding', async () => {
    vi.useFakeTimers();
    account.current = authenticatedAccount();
    getSubscription.mockResolvedValue(pushSubscription());
    let registrationAttempts = 0;
    let finishRegistration!: (response: Response) => void;
    const registrationResponse = new Promise<Response>((resolve) => { finishRegistration = resolve; });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/push/config')) return Response.json({data: {vapidPublicKey: 'AQID'}});
      if (url.endsWith('/csrf-token')) return Response.json({csrf_token: 'csrf-value'});
      if (url.endsWith('/push-subscriptions/bind')) return new Response(null, {status: 204});
      if (url.endsWith('/push/subscriptions')) {
        if (++registrationAttempts === 1) return new Response(null, {status: 503});
        return registrationResponse;
      }
      return new Response(null, {status: 404});
    });
    vi.stubGlobal('fetch', fetchMock);
    const bindingCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/push-subscriptions/bind'));

    render(<WebPushControl locale="en" labels={labels} />);
    await vi.waitFor(() => expect(screen.getByRole('button', {name: labels.disable}))
      .toHaveAttribute('data-account-binding', 'retrying'));
    expect(bindingCalls()).toHaveLength(0);

    await act(async () => vi.advanceTimersByTimeAsync(30000));
    await vi.waitFor(() => expect(registrationAttempts).toBe(2));
    expect(bindingCalls()).toHaveLength(0);

    await act(async () => finishRegistration(Response.json({data: {status: 'active'}})));
    expect(bindingCalls()).toHaveLength(1);
  });

  it('keeps account binding eligible for retry when the request rejects', async () => {
    account.current = authenticatedAccount();
    getSubscription.mockResolvedValue(pushSubscription());
    const error = new TypeError('Network request failed');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/push/config')) return Response.json({data: {vapidPublicKey: 'AQID'}});
      if (url.endsWith('/push/subscriptions')) return Response.json({data: {status: 'active'}});
      if (url.endsWith('/csrf-token')) return Response.json({csrf_token: 'csrf-value'});
      if (url.endsWith('/push-subscriptions/bind')) throw error;
      return new Response(null, {status: 404});
    }));

    render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(screen.getByRole('button', {name: labels.disable}))
      .toHaveAttribute('data-account-binding', 'retrying'));
    expect(captureHandledError).toHaveBeenCalledWith(error, {
      operation: 'push.account_binding', level: 'warning'
    });
  });

  it('does not repeat successful subscription writes when remounted', async () => {
    account.current = authenticatedAccount();
    const existingSubscription = pushSubscription();
    getSubscription.mockResolvedValue(existingSubscription);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/push/config')) return new Response(JSON.stringify({data: {vapidPublicKey: 'AQID'}}), {status: 200});
      if (url.endsWith('/session')) return Response.json({authenticated: true, user: {id: 'user-id', email: 'user@example.test', display_name: 'User', avatar_url: null, permissions: []}});
      if (url.endsWith('/csrf-token')) return new Response(JSON.stringify({csrf_token: 'csrf-value'}), {status: 200});
      if (url.endsWith('/push-subscriptions/bind') && init?.method === 'POST') return new Response(null, {status: 204});
      if (url.endsWith('/push/subscriptions') && init?.method === 'POST') return new Response(JSON.stringify({data: {status: 'active'}}), {status: 201});
      return new Response(null, {status: 404});
    }));

    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url]) =>
      String(url).endsWith('/push-subscriptions/bind')
    )).toHaveLength(1));
    first.unmount();
    render(<WebPushControl locale="en" labels={labels} />);

    await waitFor(() => expect(screen.getByRole('button', {name: labels.disable})).toBeInTheDocument());
    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) =>
      String(url).endsWith('/push-subscriptions/bind')
    )).toHaveLength(1);
  });

  it('keeps an in-flight subscription write single across remounts', async () => {
    getSubscription.mockResolvedValue(pushSubscription());
    let finishRegistration!: (response: Response) => void;
    const registrationResponse = new Promise<Response>((resolve) => { finishRegistration = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/push/config')) return new Response(JSON.stringify({data: {vapidPublicKey: 'AQID'}}), {status: 200});
      if (url.endsWith('/push/subscriptions') && init?.method === 'POST') return registrationResponse;
      return new Response(null, {status: 404});
    }));

    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1));
    first.unmount();
    render(<WebPushControl locale="en" labels={labels} />);

    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1);
    finishRegistration(new Response(null, {status: 201}));
    expect(await screen.findByRole('button', {name: labels.disable})).toBeInTheDocument();
  });

  it('persists only a digest so a reload-like remount does not rewrite the same subscription', async () => {
    getSubscription.mockResolvedValue(pushSubscription());
    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1));

    first.unmount();
    sessionStorage.clear();
    render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(screen.getByRole('button', {name: labels.disable})).toBeInTheDocument());

    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1);
    const stored = localStorage.getItem('hhc_push_registration_state') ?? '';
    expect(stored).toMatch(/^[0-9a-f]{64}:\d+$/);
    expect(stored).not.toContain('push.example.test');
    expect(stored).not.toContain('existing-p256dh');
    expect(stored).not.toContain('existing-auth');
  });

  it('writes once for a real locale change', async () => {
    getSubscription.mockResolvedValue(pushSubscription());
    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1));
    first.unmount();
    render(<WebPushControl locale="ja" labels={labels} />);

    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(2));
  });

  it('writes once when the browser rotates the subscription', async () => {
    getSubscription.mockResolvedValue(pushSubscription());
    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1));
    first.unmount();
    getSubscription.mockResolvedValue(pushSubscription('https://push.example.test/rotated', 'rotated-auth'));
    render(<WebPushControl locale="en" labels={labels} />);

    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(2));
  });

  it('honors Retry-After and suppresses navigation retries after a 429', async () => {
    getSubscription.mockResolvedValue(pushSubscription());
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/push/config')) return new Response(JSON.stringify({data: {vapidPublicKey: 'AQID'}}), {status: 200});
      if (url.endsWith('/push/subscriptions') && init?.method === 'POST') {
        return new Response(null, {status: 429, headers: {'Retry-After': '120'}});
      }
      return new Response(null, {status: 404});
    }));

    const first = render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1));
    first.unmount();
    sessionStorage.clear();
    render(<WebPushControl locale="en" labels={labels} />);
    await waitFor(() => expect(screen.getByRole('button', {name: labels.disable})).toBeInTheDocument());

    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) =>
      String(url).endsWith('/push/subscriptions') && init?.method === 'POST'
    )).toHaveLength(1);
    const cooldown = localStorage.getItem('hhc_push_registration_cooldown') ?? '';
    expect(cooldown).toMatch(/^[0-9a-f]{64}:\d+$/);
    expect(Number(cooldown.split(':')[1])).toBeGreaterThanOrEqual(Date.now() + 120_000 - 1000);
  });

  it('treats denied browser permission as blocked even when a stale subscription exists', async () => {
    getSubscription.mockResolvedValue({
      unsubscribe: vi.fn(),
      toJSON: () => ({endpoint: 'https://push.example.test/stale', keys: {p256dh: 'stale', auth: 'stale'}})
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      value: {permission: 'denied', requestPermission}
    });

    render(<WebPushControl locale="en" labels={labels} />);

    expect(await screen.findByRole('button', {name: labels.denied})).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: labels.disable})).not.toBeInTheDocument();
    expect(captureHandledError).not.toHaveBeenCalled();
  });

  it('shows a first-party prompt only on a later homepage visit', async () => {
    vi.useFakeTimers();
    localStorage.setItem('hhc_push_prompt_visits', '1');

    render(<WebPushControl locale="en" labels={labels} autoPrompt />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole('button', {name: labels.enable})).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(8000));

    expect(screen.getByRole('dialog', {name: labels.promptTitle})).toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
  });
});

function authenticatedAccount(): AccountAuthState {
  return {
    status: 'authenticated',
    session: {
      user: {id: 'private-user-id', email: 'user@example.test', display_name: 'User', avatar_url: null},
      permissions: [],
      permissionAvailability: {status: 'available'}
    }
  };
}
