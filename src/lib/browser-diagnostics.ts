// Keep only coarse families and numeric durations. Never send raw UA or entry URLs.
export function browserDiagnostics(ua: string, entry?: PerformanceNavigationTiming) {
  const ios = /iPhone|iPad|iPod/.test(ua);
  const browser = /CriOS/.test(ua) ? 'Chrome iOS'
    : /FxiOS/.test(ua) ? 'Firefox iOS'
    : /Edg/.test(ua) ? 'Edge'
    : /Chrome/.test(ua) ? 'Chrome'
    : /Firefox/.test(ua) ? 'Firefox'
    : /Version.*Safari/.test(ua) ? 'Safari' : 'Other';
  const os = ios ? 'iOS' : /Android/.test(ua) ? 'Android' : 'Other';
  const navigation = entry ? {
    dns_ms: Math.round(entry.domainLookupEnd - entry.domainLookupStart),
    ...(entry.secureConnectionStart > 0 ? {tls_ms: Math.round(entry.connectEnd - entry.secureConnectionStart)} : {}),
    ...(entry.responseStart > 0 ? {ttfb_ms: Math.round(entry.responseStart - entry.startTime)} : {})
  } : {};
  return {
    tags: {client_browser: browser, client_os: os, client_device: /iPhone/.test(ua) ? 'iPhone' : 'Other'},
    contexts: {navigation}
  };
}

export function addBrowserDiagnostics(event: Record<string, unknown>) {
  if ((event.tags as Record<string, unknown>)?.player_diagnostic) return event;
  if (typeof document === 'undefined' || typeof performance === 'undefined') return event;
  const entry = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  const data = browserDiagnostics(navigator.userAgent, entry);
  const paint = performance.getEntriesByName?.('first-contentful-paint')[0];
  return {
    ...event,
    tags: {...event.tags as object, ...data.tags, page_visibility: document.visibilityState, network_online: String(navigator.onLine)},
    contexts: {...event.contexts as object, navigation: {
      ...data.contexts.navigation,
      ...(paint ? {fcp_ms: Math.round(paint.startTime)} : {})
    }}
  };
}
