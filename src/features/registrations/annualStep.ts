// Bound each upload or lookup separately. A timed-out write still needs a
// fresh signal for its receipt lookup, even when the original promise hangs.
export async function annualStep<T>(parent: AbortSignal, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  parent.throwIfAborted();
  const controller = new AbortController();
  const {signal} = controller;
  const cancel = () => controller.abort();
  parent.addEventListener('abort', cancel, {once: true});
  const timer = window.setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), 30_000);
  try {
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {once: true});
    });
    return await Promise.race([run(signal), stopped]);
  } finally {
    window.clearTimeout(timer);
    parent.removeEventListener('abort', cancel);
  }
}
