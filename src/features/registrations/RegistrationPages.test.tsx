import {act, render, screen} from '@testing-library/react';
import {StrictMode} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {RegistrationPages} from './RegistrationPages';
import {pilotEnabled, captureFragment} from './pilot';

const api = vi.hoisted(() => ({home: vi.fn(), list: vi.fn(), page: vi.fn()}));
vi.mock('./client', () => ({publicClient: () => api}));

const link = '49a2da72-4131-4848-8912-3e50e9d253fc';
const page = {link, visibleUntil: '2099-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z', layout: [
  {kind: 'heading', text: '合成活動'},
  {kind: 'paragraph', text: '<a href="https://invalid.test">link</a>'},
  {kind: 'schedule', text: '週六'},
  {kind: 'location', text: '台北'}
]};
const labels = getMessages('zh-Hant').registrations;
function open(hash = '', home = false) {
  history.replaceState(null, '', '/registrations/zh-Hant' + hash);
  captureFragment();
  return render(<StrictMode><RegistrationPages locale="zh-Hant" labels={labels} home={home}/></StrictMode>);
}

describe('anonymous registration pilot', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_REGISTRATION_PILOT', '1');
    api.page.mockResolvedValue(page);
    api.home.mockResolvedValue({rows: [page]});
    api.list.mockResolvedValue({rows: [page]});
  });

  it('requires development, explicit opt-in and loopback', () => {
    expect(pilotEnabled('development', '1', 'localhost')).toBe(true);
    expect(pilotEnabled('development', '1', 'www.alive.org.tw')).toBe(false);
    expect(pilotEnabled('development', undefined, '127.0.0.1')).toBe(false);
    expect(pilotEnabled('production', '1', 'localhost')).toBe(false);
  });

  it('consumes the fragment once before reading and never renders it or active markup', async () => {
    open('#' + link);
    expect(location.hash).toBe('');
    expect(await screen.findByText('合成活動')).toBeVisible();
    expect(api.page).toHaveBeenCalledExactlyOnceWith(link, expect.any(AbortSignal));
    expect(api.list).not.toHaveBeenCalled();
    expect(document.body.innerHTML).not.toContain(link);
    expect(document.querySelector('form, input, a[href^="https:"]')).toBeNull();
    expect(screen.getByText(page.layout[1].text)).toBeVisible();
    act(() => window.dispatchEvent(new Event('pagehide')));
    expect(screen.queryByText('合成活動')).toBeNull();
  });

  it('does not resolve malformed fragments or default to a list', async () => {
    open('#../secret');
    expect(await screen.findByText(labels.missing)).toBeVisible();
    expect(api.page).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
  });

  it.each([404, 503])('distinguishes HTTP %i without leaking details', async status => {
    api.page.mockRejectedValue({status, message: link});
    open('#' + link);
    expect(await screen.findByText(status === 404 ? labels.missing : labels.failed)).toBeVisible();
    expect(document.body.innerHTML).not.toContain(link);
  });

  it.each([true, false])('uses the correct published projection (home=%s)', async home => {
    open('', home);
    expect(await screen.findByText('合成活動')).toBeVisible();
    expect(home ? api.home : api.list).toHaveBeenCalledTimes(1);
    expect(home ? api.list : api.home).not.toHaveBeenCalled();
    expect(api.page).not.toHaveBeenCalled();
  });

  it('consumes same-document invitations and drops the previous request', async () => {
    let finish!: (data: {rows: typeof page[]}) => void;
    api.list.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    open();
    await screen.findByText(labels.loading);
    act(() => {
      history.pushState(null, '', '#' + link);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(location.hash).toBe('');
    expect(await screen.findByText('合成活動')).toBeVisible();
    await act(async () => finish({rows: []}));
    expect(screen.getByText('合成活動')).toBeVisible();
  });

  it('removes visible content at its deadline', async () => {
    vi.useFakeTimers();
    api.page.mockResolvedValue({...page, endsAt: new Date(Date.now() + 1000).toISOString()});
    await act(async () => { open('#' + link); });
    expect(screen.getByText('合成活動')).toBeVisible();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText(labels.missing)).toBeVisible();
  });

  it('respects the earlier publication cutoff even while registration remains open', async () => {
    vi.useFakeTimers();
    api.list.mockResolvedValue({rows: [{...page, visibleUntil: new Date(Date.now() + 300).toISOString()}]});
    await act(async () => { open(); });
    expect(screen.getByText('合成活動')).toBeVisible();
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByText(labels.empty)).toBeVisible();
  });

  it('fails closed on a missing cutoff or a withdrawn recommendation', async () => {
    vi.useFakeTimers();
    api.home.mockResolvedValueOnce({rows: [page]}).mockResolvedValue({rows: [{...page, visibleUntil: undefined}]});
    await act(async () => { open('', true); });
    expect(screen.getByText('合成活動')).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.getByText(labels.empty)).toBeVisible();
  });

  it('rechecks the same direct link on restore and clears a withdrawn page', async () => {
    open('#' + link);
    expect(await screen.findByText('合成活動')).toBeVisible();
    api.page.mockRejectedValue({status: 404});
    act(() => window.dispatchEvent(new Event('pagehide')));
    act(() => window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true})));
    expect(await screen.findByText(labels.missing)).toBeVisible();
    expect(api.page).toHaveBeenCalledTimes(2);
    expect(api.list).not.toHaveBeenCalled();
  });

  it('masks hidden content and refuses stale responses after a tab switch', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get');
    try {
      open();
      expect(await screen.findByText('合成活動')).toBeVisible();
      hidden.mockReturnValue(true);
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(screen.queryByText('合成活動')).toBeNull();
      api.list.mockRejectedValue({status: 503});
      hidden.mockReturnValue(false);
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      expect(await screen.findByText(labels.failed)).toBeVisible();
    } finally {
      hidden.mockRestore();
    }
  });

  it('hides expired and mismatched results', async () => {
    api.list.mockResolvedValue({rows: [{...page, endsAt: '2020-01-01T00:00:00Z'}]});
    const list = open();
    expect(await screen.findByText(labels.empty)).toBeVisible();
    list.unmount();
    api.page.mockResolvedValue({...page, link: 'different'});
    open('#' + link);
    expect(await screen.findByText(labels.missing)).toBeVisible();
  });
});

it.each(['zh-Hant','zh-Hans','en','ja','ko'] as const)('distinguishes edit from submit in %s',locale=>{
  const party=getMessages(locale).registrations.party;
  expect(party.edit).toBeTruthy();
  expect(party.edit).not.toEqual(party.confirmEdit);
  expect(party.fill).not.toEqual(party.fix);
});
