import {useSyncExternalStore} from 'react';

// The API enforces the exclusive boundary. This timer is only for an open tab.
export function stayDeadlineOf(record: object | undefined) {
  return record && 'stayChangeUntil' in record && typeof record.stayChangeUntil === 'string'
    ? record.stayChangeUntil : undefined;
}

export function useStayDeadline(value?: string) {
  const at = value === undefined ? Infinity : Date.parse(value);
  const expired = () => !(Date.now() < at);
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
