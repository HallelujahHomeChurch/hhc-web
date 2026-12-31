import {MinistryApiError, type MinistryScheduleApi, type PublicationOperation} from './api';

type Item = PublicationOperation['items'][number];
/**
 * `unconfirmed` means the outcome is still unknown: query the same operation again, never publish again.
 * `error` is why the query itself was refused, such as an expired session. It is not a publication failure.
 */
export type PublicationOutcome = {state: 'settled'; item: Item} | {state: 'unconfirmed'; error?: MinistryApiError};
type Options = {signal?: AbortSignal; timeoutMs?: number; intervalMs?: number};
type Target = {occurrenceId: string; operationId: string};

/** Publishes once, then only queries the operation until it settles or 30 seconds pass (Q48). Throws only when the publish request itself was refused. */
export function publishAndConfirm(api: MinistryScheduleApi, input: Target & {version: number; previewId: string}, options: Options = {}) {
  return confirm(input, options, signal => api.publish(input, signal), signal => api.getPublication(input.operationId, signal));
}

/** Read-only follow-up for returning to the page or choosing "check again". */
export function confirmPublication(api: MinistryScheduleApi, target: Target, options: Options = {}) {
  const query = (signal: AbortSignal) => api.getPublication(target.operationId, signal);
  return confirm(target, options, query, query);
}

async function confirm(
  {occurrenceId}: Target,
  {signal, timeoutMs = 30_000, intervalMs = 2_000}: Options,
  first: (signal: AbortSignal) => Promise<PublicationOperation>,
  query: (signal: AbortSignal) => Promise<PublicationOperation>
): Promise<PublicationOutcome> {
  signal?.throwIfAborted();
  const deadline = new AbortController();
  const stop = () => deadline.abort();
  const timer = setTimeout(stop, timeoutMs);
  signal?.addEventListener('abort', stop);
  try {
    for (let send = first; !deadline.signal.aborted; send = query) {
      try {
        const item = (await send(deadline.signal)).items.find(entry => entry.occurrenceId === occurrenceId);
        // awaiting_confirmation is not final here: the publish request may still be on its way.
        if (item && item.status !== 'processing' && item.status !== 'awaiting_confirmation') return {state: 'settled', item};
      } catch (error) {
        if (!deadline.signal.aborted && isRefusal(error)) {
          if (send !== query) throw error;
          // A missing operation stays unknown (spec section 5), so keep looking.
          if (error.status !== 404) return {state: 'unconfirmed', error};
        }
      }
      await pause(intervalMs, deadline.signal);
    }
    signal?.throwIfAborted();
    return {state: 'unconfirmed'};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** A lost connection, 5xx or unreadable body says nothing about whether the publication took effect. */
function isRefusal(error: unknown): error is MinistryApiError {
  return error instanceof MinistryApiError && error.status < 500 && error.code !== 'invalid_response';
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
