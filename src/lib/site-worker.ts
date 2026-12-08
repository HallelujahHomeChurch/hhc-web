let registration: Promise<ServiceWorkerRegistration> | undefined;

export function resetSiteWorker() {
  registration = undefined;
}

export function registerSiteWorker() {
  return registration ??= navigator.serviceWorker.register('/sw.js').catch(error => {
    registration = undefined;
    throw error;
  });
}

// Explicit offline saves can register immediately. Background setup waits for load.
export function afterPageLoad(start: () => void) {
  let active = true;
  const run = () => {
    if (active) start();
  };
  if (document.readyState === 'complete') void Promise.resolve().then(run);
  else window.addEventListener('load', run, {once: true});
  return () => {
    active = false;
    window.removeEventListener('load', run);
  };
}

export function onRecovery(retry: () => void) {
  const resume = () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    cleanup();
    retry();
  };
  function cleanup() {
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
  }
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', resume);
  return cleanup;
}
