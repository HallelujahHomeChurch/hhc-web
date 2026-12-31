// Only use for repeatable reads. The caller owns cancellation and authorization.
export async function retryInterruptedRead<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await read();
  } catch (error) {
    signal.throwIfAborted();
    const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
    if (!(error instanceof TypeError) && status !== 502 && status !== 503 && status !== 504) throw error;
    if (!navigator.onLine) throw error;
    await new Promise<void>((resolve, reject) => {
      const abort = () => { clearTimeout(timer); reject(signal.reason); };
      const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 500);
      signal.addEventListener('abort', abort, {once: true});
    });
    signal.throwIfAborted();
    return read();
  }
}
