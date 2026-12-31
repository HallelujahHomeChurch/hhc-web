import {expect, it} from 'vitest';
import {browserDiagnostics} from './browser-diagnostics';

it('reports coarse iPhone Chrome and timing data without the user agent or URL', () => {
  const data = browserDiagnostics('Mozilla (iPhone) CriOS/123 Safari/604 private', {
    domainLookupStart: 2, domainLookupEnd: 12, secureConnectionStart: 12, connectEnd: 42,
    responseStart: 142, startTime: 0, name: 'https://example.test/?token=secret'
  } as PerformanceNavigationTiming);
  expect(data.tags).toMatchObject({client_browser: 'Chrome iOS', client_os: 'iOS'});
  expect(data.contexts.navigation).toMatchObject({dns_ms: 10, tls_ms: 30, ttfb_ms: 142});
  expect(JSON.stringify(data)).not.toMatch(/private|secret|Mozilla/);
});
