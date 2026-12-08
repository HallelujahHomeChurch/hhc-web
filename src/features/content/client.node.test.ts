import {createServer} from 'node:http';
import {createPatchedFetcher} from 'next/dist/server/lib/patch-fetch';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {homeContentClient, publicContentClient} from './client';
import {contentRequestObservation} from './request-diagnostics';

const constructor = vi.hoisted(() => vi.fn());
const requestCache = vi.hoisted(() => new Map<() => unknown, unknown>());
// Unit fixture for React's request scope; the real built-image test verifies it.
vi.mock('react', async original => ({...await original<typeof import('react')>(), cache: (fn: () => unknown) => () => {
  if (!requestCache.has(fn)) requestCache.set(fn, fn());
  return requestCache.get(fn);
}}));
vi.mock('@hallelujahhomechurch/hhc-web-client', () => ({createHhcWebClient: constructor}));

function fetcher(fresh = false): typeof fetch {
  publicContentClient(fresh);
  return constructor.mock.lastCall![0].fetcher;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); constructor.mockClear(); requestCache.clear(); });

describe('public content transport', () => {
  it('shares a four second deadline across homepage reads', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    homeContentClient();
    homeContentClient();
    expect(constructor).toHaveBeenCalledOnce();
    const read = constructor.mock.lastCall![0].fetcher;
    await read('https://example.test/page');
    await read('https://example.test/home');
    expect(timeout).toHaveBeenCalledExactlyOnceWith(4000);
  });

  it.each(['headers', 'body'] as const)('keeps a later %s failure visible after a projection404 fallback', async stage => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    const error = new Error('private legacy endpoint and credential');
    const transport = vi.fn().mockResolvedValueOnce(new Response('{}', {status: 404}));
    if (stage === 'headers') transport.mockRejectedValueOnce(error);
    else transport.mockResolvedValueOnce(new Response(new ReadableStream({start(controller) { controller.error(error); }})));
    vi.stubGlobal('fetch', transport);
    const read = fetcher();
    await read('http://content.test/projection?token=private');
    await expect(read('http://content.test/legacy')).rejects.toBe(error);
    observation.finish(); observation.finish();
    expect(output).toHaveBeenCalledTimes(1);
    const value = JSON.parse(output.mock.calls[0][0]);
    expect(value.failure_reason).toBe(stage === 'headers' ? 'fetch_headers_error' : 'fetch_body_error');
    expect(value.phase_totals.fetch_headers.failures).toBe(stage === 'headers' ? 2 : 1);
    expect(value.phase_totals.fetch_body.failures).toBe(stage === 'body' ? 1 : 0);
    expect(value.http_status_counts).toEqual(stage === 'headers' ? {'404': 1} : {'200': 1, '404': 1});
    for (const marker of ['http:', 'token=', 'credential', 'private']) expect(output.mock.calls[0][0]).not.toContain(marker);
  });

  it.each([404, 503])('retains downstream status%s even when the legacy read succeeds', async status => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('{}', {status})).mockResolvedValueOnce(new Response('{}')));
    const read = fetcher();
    await read('http://content.test/projection'); await read('http://content.test/legacy');
    observation.finish();
    const value = JSON.parse(output.mock.calls[0][0]);
    expect(value.http_status_counts).toEqual({'200': 1, [String(status)]: 1});
  });

  it('does not diagnose a preserved304 response as a downstream HTTP failure', async () => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, {status: 304})));
    const response = await fetcher()('http://content.test/conditional');
    expect(response.status).toBe(304); expect(response.body).toBeNull();
    observation.finish();
    expect(output).not.toHaveBeenCalled();
  });
  it('accumulates repeated sub250 reads through the actual wrapper and emits once', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    vi.stubGlobal('fetch', vi.fn(async () => { now += 210; return new Response('{}'); }));
    const read = fetcher();
    for (let i = 0; i < 6; i++) await read('http://content.test/private?token=secret');
    observation.finish(); observation.finish();
    expect(output).toHaveBeenCalledTimes(1);
    const value = JSON.parse(output.mock.calls[0][0]);
    expect(value.phase_totals.fetch_headers).toMatchObject({count: 6, total_ms: 1260, max_ms: 210});
    expect(value.phase_totals.fetch_body.count).toBe(6);
    expect(output.mock.calls[0][0]).not.toContain('secret');
  });

  it('retains an unchanged body error in the bounded diagnostic without the raw message', async () => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    const error = new Error('private-url?token=private-token');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({start(controller) { controller.error(error); }}))));
    await expect(fetcher()('http://content.test')).rejects.toBe(error);
    observation.finish();
    const value = JSON.parse(output.mock.calls[0][0]);
    expect(value.failure_reason).toBe('fetch_body_error');
    expect(value.phase_totals.fetch_body).toMatchObject({count: 1, failures: 1, in_flight: 0});
    expect(output.mock.calls[0][0]).not.toContain(error.message);
  });

  it.each(['caller_canceled', 'local_deadline'] as const)('classifies real wrapper %s without replacing cancellation', async reason => {
    const output = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const observation = contentRequestObservation(); observation.activate();
    const caller = new AbortController(), deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    vi.stubGlobal('fetch', vi.fn((_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true});
    })));
    const result = fetcher()('http://content.test', {signal: caller.signal});
    const error = new DOMException('private abort detail', reason === 'local_deadline' ? 'TimeoutError' : 'AbortError');
    (reason === 'local_deadline' ? deadline : caller).abort(error);
    await expect(result).rejects.toBe(error);
    observation.finish();
    const value = JSON.parse(output.mock.calls[0][0]);
    expect(value.failure_reason).toBe(reason);
    expect(value.phase_totals.fetch_headers).toMatchObject({count: 1, failures: 1, in_flight: 0});
    expect(output.mock.calls[0][0]).not.toContain(error.message);
  });
  it.each([false, true])('preserves the cache policy (fresh=%s) without retries', async (fresh) => {
    const transport = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', transport);
    await fetcher(fresh)('http://content.test', {headers: {'X-Test': 'kept'}});
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.lastCall![1]).toMatchObject({headers: {'X-Test': 'kept'}, ...(fresh ? {cache: 'no-store'} : {next: {revalidate: 60}})});
    expect(transport.mock.lastCall![1].signal).toBeInstanceOf(AbortSignal);
  });

  it('selects the reviewed public HTTPS base and preserves an explicit client origin', () => {
    const privateBase = 'https://hhc-web-api.internal.fixture.eastasia.azurecontainerapps.io/api';
    const dapr = 'http://127.0.0.1:3500/v1.0/invoke/hhc-web-api/method/api';
    vi.stubEnv('HHC_WEB_API_BASE_URL', privateBase);
    publicContentClient();
    expect(constructor.mock.lastCall![0].baseUrl).toBe(privateBase);
    publicContentClient(false, dapr);
    expect(constructor.mock.lastCall![0].baseUrl).toBe(dapr);
    vi.stubEnv('HHC_WEB_API_BASE_URL', dapr);
    publicContentClient();
    expect(constructor.mock.lastCall![0].baseUrl).toBe(dapr);
  });

  it.each(['request', 'init'])('keeps explicit %s no-store without adding conflicting ISR', async (source) => {
    const transport = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', transport);
    const input = new Request('http://content.test/legal/common', source === 'request' ? {cache: 'no-store'} : {});
    await fetcher()(input, source === 'init' ? {cache: 'no-store'} : undefined);
    expect(transport.mock.lastCall![1]).toMatchObject({cache: 'no-store', redirect: 'error'});
    expect(transport.mock.lastCall![1]).not.toHaveProperty('next');
  });

  it.each([204, 205, 304])('preserves bodyless status %s and headers', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, {status, headers: {'X-Test': 'kept'}})));
    const response = await fetcher()('http://content.test');
    expect(response.status).toBe(status);
    expect(response.headers.get('X-Test')).toBe('kept');
    expect(response.body).toBeNull();
  });

  it('preserves HTTP error status, status text and JSON without reclassification', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"code":"forbidden"}', {
      status: 403, statusText: 'Forbidden', headers: {'Content-Type': 'application/json'}
    })));
    const response = await fetcher()('http://content.test');
    expect(response.status).toBe(403);
    expect(response.statusText).toBe('Forbidden');
    expect(response.ok).toBe(false);
    await expect(response.json()).resolves.toEqual({code: 'forbidden'});
  });

  it.each(['request', 'init'])('does not send an already cancelled %s', async (source) => {
    const transport = vi.fn();
    vi.stubGlobal('fetch', transport);
    const controller = new AbortController();
    controller.abort();
    const request = new Request('http://content.test', source === 'request' ? {signal: controller.signal} : {});
    await expect(fetcher()(request, source === 'init' ? {signal: controller.signal} : undefined)).rejects.toMatchObject({name: 'AbortError'});
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(['request', 'init'])('propagates in-flight %s cancellation', async (source) => {
    const controller = new AbortController();
    vi.stubGlobal('fetch', vi.fn((_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), {once: true});
    })));
    const request = new Request('http://content.test', source === 'request' ? {signal: controller.signal} : {});
    const result = fetcher()(request, source === 'init' ? {signal: controller.signal} : undefined);
    controller.abort();
    await expect(result).rejects.toMatchObject({name: 'AbortError'});
  });

  it('shares one lazy deadline with fallback requests and rejects expired work before sending', async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    const transport = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', transport);
    const read = fetcher();
    expect(timeout).not.toHaveBeenCalled();
    await read('http://content.test');
    controller.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(read('http://content.test/legacy')).rejects.toMatchObject({name: 'TimeoutError'});
    expect(timeout).toHaveBeenCalledExactlyOnceWith(10_000);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('bounds framework work that ignores cancellation (body=%s)', async (body) => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
    vi.stubGlobal('fetch', vi.fn(() => body
      ? Promise.resolve(new Response(new ReadableStream()))
      : new Promise(() => {})));
    const result = fetcher()('http://content.test');
    controller.abort(new DOMException('deadline', 'TimeoutError'));
    await expect(result).rejects.toMatchObject({name: 'TimeoutError'});
  });

  it.each([false, true])('bounds real Next foreground revalidation with a detached signal (body=%s)', async (body) => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    let finishHeaders!: (response: Response) => void;
    let finishBody!: () => void;
    const upstream = vi.fn<typeof fetch>(() => body
      ? Promise.resolve(new Response(new ReadableStream({start(controller) { finishBody = () => controller.close(); }})))
      : new Promise((resolve) => { finishHeaders = resolve; }));
    // Exercise the installed Next implementation, not a mock of its fetch logic.
    // A legacy ISR consumer waits for the stale fetch entry to revalidate.
    const workStore = {
      isStaticGeneration: true, isRevalidate: true, route: '/content-test',
      pendingRevalidates: {} as Record<string, Promise<unknown>>,
      incrementalCache: {
        generateCacheKey: async () => 'content-key', lock: async () => () => {},
        get: vi.fn(async () => ({isStale: true, value: {kind: 'FETCH', revalidate: 60, data: {
          headers: {'content-type': 'application/json'}, body: Buffer.from('{}').toString('base64'),
          status: 200, url: 'http://content.test'
        }}})),
        set: async () => {}
      }
    };
    const stores = {
      workAsyncStorage: {getStore: () => workStore},
      workUnitAsyncStorage: {getStore: () => ({type: 'prerender-legacy', revalidate: 60, expire: Infinity, stale: Infinity, tags: []})}
    } as unknown as Parameters<typeof createPatchedFetcher>[1];
    vi.stubGlobal('fetch', createPatchedFetcher(upstream, stores));
    // openapi-fetch passes Request, while our adapter adds signal and next in init.
    const result = fetcher()(new Request('http://content.test'));
    const rejected = expect(result).rejects.toMatchObject({name: 'TimeoutError'});
    await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(1));
    expect(workStore.incrementalCache.get).toHaveBeenCalledTimes(1);
    deadline.abort(new DOMException('deadline', 'TimeoutError'));
    await rejected;
    expect(upstream.mock.lastCall![1]?.signal).toBeUndefined();
    expect((upstream.mock.lastCall![0] as Request).signal.aborted).toBe(false);
    // Next owns this detached work. Finish it so the test leaves no pending read.
    if (body) finishBody(); else finishHeaders(new Response('{}'));
    await Promise.all(Object.values(workStore.pendingRevalidates));
  });

  it.each([false, true])('aborts a real stalled response, including after headers (headers=%s)', async (headers) => {
    const nativeTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => nativeTimeout(500));
    const server = createServer((_request, response) => {
      if (headers) { response.writeHead(200, {'Content-Type': 'application/json'}); response.write('{'); }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('missing test address');
      const read = fetcher();
      const result = read(`http://127.0.0.1:${address.port}`).then((response) => response.json());
      await expect(result).rejects.toMatchObject({name: 'TimeoutError'});
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
