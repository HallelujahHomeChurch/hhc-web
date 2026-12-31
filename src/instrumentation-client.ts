import {captureFragment} from './features/registrations/pilot'
import * as Sentry from '@sentry/nextjs'

import {addBrowserDiagnostics} from './lib/browser-diagnostics'
import { sanitizeBreadcrumb, sanitizeSentryEvent } from './lib/observability'

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim()

const registrationRoute = window.location.pathname.startsWith('/registrations/')
if (registrationRoute) captureFragment()

if (dsn && !registrationRoute) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_SENTRY_RELEASE || undefined,
    sendDefaultPii: false,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.1,
    tracePropagationTargets: [/^\/api\//, /^https:\/\/(?:www|account|admin)\.alive\.org\.tw\/api\//],
    beforeSend: (event) => addBrowserDiagnostics(sanitizeSentryEvent(event as unknown as Record<string, unknown>)) as unknown as typeof event,
    beforeSendTransaction: (event) => addBrowserDiagnostics(sanitizeSentryEvent(event as unknown as Record<string, unknown>)) as unknown as typeof event,
    beforeBreadcrumb: sanitizeBreadcrumb,
  })
}
