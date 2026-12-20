import {act, renderHook} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {stayDeadlineOf, useStayDeadline} from './stayDeadline';

it('leaves existing events alone and blocks exactly at the exclusive cutoff', () => {
  vi.useFakeTimers();
  try {
    const until = new Date(Date.now() + 1000).toISOString();
    const hook = renderHook((row: object) => useStayDeadline(stayDeadlineOf(row)), {initialProps: {}});
    expect(hook.result.current).toBe(false);
    hook.rerender({stayChangeUntil: until});
    act(() => vi.advanceTimersByTime(999));
    expect(hook.result.current).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(hook.result.current).toBe(true);
    hook.rerender({stayChangeUntil: 'invalid'});
    expect(hook.result.current).toBe(true);
    hook.unmount();
  } finally {
    vi.useRealTimers();
  }
});
