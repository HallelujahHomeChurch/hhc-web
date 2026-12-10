import {afterEach, expect, it, vi} from 'vitest';
import {retryInterruptedRead} from './retry-interrupted-read';

afterEach(() => vi.useRealTimers());

it('cancels the deferred read when its account scope closes', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const read = vi.fn().mockRejectedValue(new TypeError('connection lost'));
  const result = retryInterruptedRead(read, controller.signal);
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await expect(result).rejects.toMatchObject({name: 'AbortError'});
  await vi.runAllTimersAsync();
  expect(read).toHaveBeenCalledOnce();
});

it.each([401, 403, 409, 429])('returns HTTP %s without a second read', async status => {
  const error = {status};
  const read = vi.fn().mockRejectedValue(error);
  await expect(retryInterruptedRead(read, new AbortController().signal)).rejects.toBe(error);
  expect(read).toHaveBeenCalledOnce();
});
