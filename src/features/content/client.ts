import {createHhcWebClient} from '@hallelujahhomechurch/hhc-web-client';
import {cache} from 'react';
import {startSpan} from '@sentry/nextjs';
import {publicContentBaseUrl} from './config';
import {contentRequestObservation} from './request-diagnostics';

// Bounds one SSR content resolution (including a legacy-projection retry).
// Public projection reads are p99.9 < 0.5s in production (7-day hhc-web-api
// request logs, 2026-10-31); a request still waiting after 10s is an upstream
// incident, and holding it longer only queues render work on a 0.5 vCPU replica.
const contentTimeoutMs = 10_000;

function contentFetch(fresh: boolean, timeoutMs = contentTimeoutMs): typeof fetch {
  // One resolution may try a legacy projection; it shares the original budget.
  let expiresAt: number | undefined;
  return async (input, init) => {
    const observation = contentRequestObservation();
    const finishHeaders = observation.start('fetch_headers');
    const progress: {phase: 'fetch_headers' | 'fetch_body'} = {phase: 'fetch_headers'};
    let failed = false;
    const now = performance.now();
    expiresAt ??= now + timeoutMs;
    const remaining = expiresAt - now;
    // A native timeout signal can keep the entire Next request context alive
    // through its finalizer. Own the timer only while this read is pending.
    const deadline = new AbortController();
    const expire = () => deadline.abort(new DOMException('Content deadline exceeded', 'TimeoutError'));
    if (remaining <= 0) expire();
    const signals = [deadline.signal];
    if (input instanceof Request) signals.push(input.signal);
    if (init?.signal) signals.push(init.signal);
    const signal = AbortSignal.any(signals);
    const timer = setTimeout(expire, Math.ceil(remaining));
    try {
      signal.throwIfAborted();
      const noStore = fresh || (init?.cache ?? (input instanceof Request ? input.cache : undefined)) === 'no-store';
      // Next can detach cache revalidation from the caller's signal. Bound our
      // wait independently, including the public JSON body, without disabling ISR.
      return await startSpan({
        name: 'public-content.read', op: 'content.read',
        attributes: {'content.cache_policy': noStore ? 'no-store' : 'revalidate'}
      }, () => new Promise<Response>((resolve, reject) => {
        const abort = () => {
          signal.removeEventListener('abort', abort);
          reject(signal.reason);
        };
        signal.addEventListener('abort', abort, {once: true});
        const read = async () => {
          const response = await fetch(input, {
            ...init,
            signal,
            redirect: 'error',
            ...(noStore ? {cache: 'no-store'} : {next: {revalidate: 60}})
          } as RequestInit & {next?: {revalidate: number}});
          observation.recordStatus(response.status);
          finishHeaders(response.status >= 400);
          if (response.status >= 400) observation.fail('downstream_http_error');
          progress.phase = 'fetch_body';
          const finishBody = observation.start('fetch_body');
          let body: ArrayBuffer | null;
          let bodyFailed = true;
          try {
            body = response.body === null ? null : await response.arrayBuffer();
            bodyFailed = false;
          } finally { finishBody(bodyFailed); }
          return new Response(body, {
            status: response.status, statusText: response.statusText, headers: response.headers
          });
        };
        void read().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
      }));
    } catch (error) {
      failed = true;
      observation.fail(deadline.signal.aborted ? 'local_deadline' : signal.aborted ? 'caller_canceled' : progress.phase === 'fetch_body' ? 'fetch_body_error' : 'fetch_headers_error');
      throw error;
    } finally {
      clearTimeout(timer);
      finishHeaders(failed);
    }
  };
}

export function publicContentClient(fresh = false, baseUrl = publicContentBaseUrl(), timeoutMs = contentTimeoutMs) {
  return createHhcWebClient({
    baseUrl,
    getAccessToken: () => null,
    fetcher: contentFetch(fresh, timeoutMs)
  });
}

// React scopes this deadline to one render, including metadata and legacy locations.
export const homeContentClient = cache(() => publicContentClient(false, publicContentBaseUrl(), 4000));
