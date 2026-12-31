import {useSyncExternalStore} from 'react';

// The API enforces the exclusive boundary. This timer is only for an open tab.
export function stayDeadlineOf(record: object | undefined) {
  return record && 'stayChangeUntil' in record && typeof record.stayChangeUntil === 'string'
    ? record.stayChangeUntil : undefined;
}

export function deadlinePassed(at: number) {
  return !(Date.now() < at);
}

export function useStayDeadline(value?: string) {
  const at = value === undefined ? Infinity : Date.parse(value);
  const expired = () => deadlinePassed(at);
  return useSyncExternalStore((notify) => {
    if (!Number.isFinite(at) || expired()) return () => {};
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      clearTimeout(timer);
      if (expired()) notify();
      else timer = setTimeout(tick, Math.min(at - Date.now(), 86400000));
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, expired, () => false);
}

// A list can contain different effective cutoffs. Notify when any is reached.
export function useDeadlineUpdates(values: (string | undefined)[]) {
  const deadlines = [...new Set(values.map(value => Date.parse(value ?? '')).filter(Number.isFinite))].sort((a, b) => a - b);
  const passed = () => deadlines.filter(deadlinePassed).length;
  useSyncExternalStore(notify => {
    if (!deadlines.length) return () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    function tick() {
      clearTimeout(timer);
      const next = deadlines.find(at => !deadlinePassed(at));
      if (next !== undefined) timer = setTimeout(tick, Math.min(next - Date.now(), 86400000));
      notify();
    }
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, passed, () => 0);
}
