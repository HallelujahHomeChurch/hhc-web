import {afterEach, expect, it, vi} from 'vitest';
import {onRecovery} from './site-worker';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('retries once if a transient failure occurs while the page stays visible and online', () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const retry = vi.fn();
  const cleanup = onRecovery(retry);
  try {
    vi.advanceTimersByTime(5000);
    expect(retry).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('online'));
    expect(retry).toHaveBeenCalledTimes(1);
  } finally { cleanup(); }
});

it('defers offline retry and cancels both wakeups on unmount', () => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const retry = vi.fn();
  const cleanup = onRecovery(retry);
  vi.advanceTimersByTime(5000);
  expect(retry).not.toHaveBeenCalled();
  cleanup();
  online.mockReturnValue(true);
  window.dispatchEvent(new Event('online'));
  vi.runAllTimers();
  expect(retry).not.toHaveBeenCalled();
});
