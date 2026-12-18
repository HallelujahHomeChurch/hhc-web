export function pilotEnabled(environment: string, flag: string | undefined, hostname: string) {
  return environment === 'development' && flag === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
}

// A direct link is never part of the document request, Next route or rendered markup.
let pending: string | undefined;
export function captureFragment() {
  if (!location.hash) return;
  const fragment = location.hash.slice(1);
  history.replaceState(history.state, '', location.pathname);
  pending = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(fragment) ? fragment : '';
}

export function consumeFragment() {
  const value = pending;
  pending = undefined;
  return value;
}
