import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {expect, it, vi} from 'vitest';

function worker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const cache = {match: vi.fn().mockResolvedValue(undefined), put: vi.fn().mockResolvedValue(undefined)};
  const fetcher = vi.fn().mockRejectedValue(new TypeError('offline'));
  vm.runInNewContext(readFileSync('public/sw.js', 'utf8'), {self: {location: {origin: 'https://www.alive.org.tw'}, addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener)}, AbortController, setTimeout, clearTimeout, URL, Promise, Request, Response, fetch: fetcher, caches: {open: async () => cache}});
  const request = async (url: string, options: RequestInit = {}, navigate = false) => {
    const req = new Request(`https://www.alive.org.tw${url}`, options);
    if (navigate) Object.defineProperty(req, 'mode', {value: 'navigate'});
    let response: Promise<Response> | undefined;
    listeners.get('fetch')?.({request: req, respondWith: (value: Promise<Response>) => {response = value;}});
    return response;
  };
  return {cache, fetcher, request};
}
it('keeps member requests and all Authorization-bearing requests outside Cache Storage', async () => {
  const w = worker();
  await expect(w.request('/api/member/bulletins/online')).resolves.toBeUndefined();
  await expect(w.request('/_next/static/chunk.js', {headers: {Authorization: 'Bearer test-only'}})).resolves.toBeUndefined();
  expect(w.fetcher).not.toHaveBeenCalled();
  expect(w.cache.match).not.toHaveBeenCalled(); expect(w.cache.put).not.toHaveBeenCalled();
});
it('bounds a stalled home navigation and keeps the offline launch path', async () => {
  vi.useFakeTimers();
  try {
    const w = worker();
    w.fetcher.mockImplementation((_request, init) => new Promise((_, reject) => {
      init?.signal.addEventListener('abort', () => reject(new Error('timeout')));
    }));
    const pending = w.request('/zh-Hant', {}, true);
    await vi.advanceTimersByTimeAsync(12000);
    expect((await pending)?.status).toBe(503);
  } finally { vi.useRealTimers(); }
});
it('falls back only to the exact UI-locale no-content shell, never another bulletin HTML', async () => {
  const w = worker();
  w.cache.match.mockResolvedValue(new Response('generic shell'));
  const response = await w.request('/en/literature-ministry/1739/read/general/zh-Hant', {}, true);
  expect(await response?.text()).toBe('generic shell');
  expect(w.cache.match).toHaveBeenCalledWith('/en/literature-ministry/offline/reader-shell');
  expect(w.cache.put).not.toHaveBeenCalled();
  w.cache.match.mockClear();
  expect(await w.request('/en/literature-ministry/1739/read/general/unknown', {}, true)).toBeUndefined();
  expect(w.cache.match).not.toHaveBeenCalled();
});
it('caches only public code responses without private/no-store headers', async () => {
  const w = worker();
  w.fetcher.mockResolvedValueOnce(new Response('code', {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}}));
  await w.request('/_next/static/chunk.js'); expect(w.cache.put).toHaveBeenCalledOnce();
  w.cache.put.mockClear(); w.fetcher.mockResolvedValueOnce(new Response('private', {headers: {'Cache-Control': 'private, no-store'}}));
  await w.request('/_next/static/other.js'); expect(w.cache.put).not.toHaveBeenCalled();
});
it('loads public scripts from the network when cache reads fail', async () => {
  const w = worker();
  w.cache.match.mockRejectedValueOnce(new Error('unavailable'));
  w.fetcher.mockResolvedValueOnce(new Response('online code'));
  expect(await (await w.request('/_next/static/chunk.js'))?.text()).toBe('online code');
  expect(w.cache.put).not.toHaveBeenCalled();
});
it('does not break online code loading when browser cache storage is full', async () => {
  const w = worker();
  w.cache.put.mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
  w.fetcher.mockResolvedValueOnce(new Response('online code', {headers: {'Cache-Control': 'public, max-age=31536000, immutable'}}));
  expect(await (await w.request('/_next/static/chunk.js'))?.text()).toBe('online code');
});
it('opens the generic offline list from the installed root start URL only if a shell was explicitly prepared', async () => {
  const w = worker();
  w.cache.match.mockImplementation(async path => path === '/en/literature-ministry/offline/reader-shell' ? new Response('generic') : undefined);
  const response = await w.request('/', {}, true);
  expect(response?.status).toBe(302);
  expect(response?.headers.get('Location')).toBe('https://www.alive.org.tw/en/literature-ministry/offline');
  w.cache.match.mockResolvedValue(undefined);
  expect((await w.request('/', {}, true))?.status).toBe(503);
});

it('keeps offline access to deployment-tagged Next code without caching arbitrary query strings', async () => {
  const w = worker();
  const path = '/_next/static/chunks/2djq6w9497hcc.js';
  const version = '?dpl=' + 'a'.repeat(40);
  w.cache.match.mockResolvedValue(new Response('offline module'));
  expect(await (await w.request(path + version))?.text()).toBe('offline module');
  expect(await w.request(path + version + '&extra=1')).toBeUndefined();
  expect(await w.request(path + '?dpl=invalid')).toBeUndefined();
  expect(await w.request('/api/member' + version)).toBeUndefined();
  expect(await w.request(path + version, {headers: {Authorization: 'Bearer fixture'}})).toBeUndefined();
  expect(w.cache.match).toHaveBeenCalledOnce();
});

it('leaves ordinary tagged assets in HTTP cache and stores exact reader dependencies', async () => {
  const w = worker();
  const path = '/_next/static/chunks/0em7nnxgw6_yl.css?dpl=' + 'a'.repeat(40);
  const headers = {'Cache-Control': 'public, max-age=31536000, immutable'};
  w.fetcher.mockImplementation(async () => new Response('css', {headers}));
  await w.request(path);
  expect(w.cache.put).not.toHaveBeenCalled();
  await w.request(path, {referrer: 'https://www.alive.org.tw/zh-Hant/literature-ministry/1739/read/general/zh-Hant'});
  expect(w.cache.put).toHaveBeenCalledWith('https://www.alive.org.tw' + path, expect.any(Response));
});

it.each([
  ['zh-Hant', '開啟閱讀器'], ['zh-Hans', '打开阅读器'], ['en', 'open the reader'],
  ['ja', 'リーダー'], ['ko', '리더']
])('uses the %s interface language when the reader shell is missing', async (locale, text) => {
  const w = worker();
  w.cache.match.mockRejectedValueOnce(new Error('unavailable'));
  const response = await w.request(`/${locale}/literature-ministry/1739/read/general/en`, {}, true);
  expect(response?.status).toBe(503);
  expect(response?.headers.get('Content-Language')).toBe(locale);
  expect(await response?.text()).toContain(text);
});
