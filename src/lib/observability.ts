import {isReportedAccountError} from './account-observability'
import * as Sentry from '@sentry/nextjs'
import type { Breadcrumb } from '@sentry/nextjs'
import {sanitizeLiveSummary, sanitizePlayerDiagnostic} from './player-observability'

const sensitiveValue = /\b(code|token|access_token|refresh_token|id_token|verification_token|reset_token|sig|signature)=([^\s&#]+)/gi
const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi
const absoluteUrl = /https?:\/\/[^\s"'<>]+/gi

// Extract only React's fixed type argument before URL queries are scrubbed.
const react130Type = /^Minified React error #130; visit https:\/\/react\.dev\/errors\/130\?args\[\]=(undefined|null|object|boolean|number|string|symbol|bigint|function)(?=&|\s|$)/

function sanitizeText(value: string) {
  return value
    .replace(absoluteUrl, (candidate) => {
      try {
        const url = new URL(candidate)
        return `${url.origin}${url.pathname}`
      } catch {
        return '[redacted-url]'
      }
    })
    .replace(email, '[redacted-email]')
    .replace(sensitiveValue, '$1=[redacted]')
}

const privateRegistrationFields = new Set([
  'passport', 'passportName', 'passportFamilyName', 'passportGivenName', 'passportAlias', 'passportNumber',
  'passportExpiry', 'nationality', 'issuingCountry', 'registrationName', 'singleName', 'familyName', 'givenName', 'mobile', 'phone', 'mobileDraft', 'guestPhone', 'emergencyContact',
])

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[truncated]'
  if (typeof value === 'string') return sanitizeText(value)
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, depth + 1))
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, privateRegistrationFields.has(key) ? '[redacted-member-data]' : sanitizeValue(item, depth + 1)]),
  )
}

export function sanitizeSentryEvent(event: Record<string, unknown>): Record<string, unknown> {
  const diagnostic = (event.tags as Record<string, unknown> | undefined)?.player_diagnostic
  if (diagnostic === 'seek_v1' || diagnostic === 'live_v1') {
    const live = diagnostic === 'live_v1'
    const context = (event.contexts as Record<string, unknown> | undefined)?.player as Record<string, unknown> | undefined
    const observation = context?.observation
    let player = null
    if (typeof observation === 'string' && observation.length <= 16384) {
      try { player = (live ? sanitizeLiveSummary : sanitizePlayerDiagnostic)(JSON.parse(observation)) } catch { /* Drop malformed diagnostics. */ }
    }
    return {
      ...(typeof event.event_id === 'string' && /^[a-f0-9]{32}$/.test(event.event_id) ? {event_id: event.event_id} : {}),
      ...(typeof event.timestamp === 'number' && Number.isFinite(event.timestamp) ? {timestamp: event.timestamp} : {}),
      level: 'info', message: live ? 'Live playback summary' : 'Player seek diagnostic', tags: {player_diagnostic: diagnostic},
      ...(player ? {contexts: {player}} : {}),
    }
  }
  const sanitized = sanitizeValue(event) as Record<string, unknown>
  delete sanitized.user
  if ((sanitized.tags as Record<string, unknown> | undefined)?.api_failure) {
    delete sanitized.request
    delete sanitized.breadcrumbs
    delete sanitized.extra
    sanitized.transaction = (sanitized.tags as Record<string, unknown>).operation
    return sanitized
  }

  const exceptions = (event.exception as {values?: unknown} | undefined)?.values
  if (Array.isArray(exceptions)) {
    for (const exception of exceptions) {
      const type = typeof exception?.value === 'string' && react130Type.exec(exception.value)?.[1]
      if (type) {
        sanitized.tags = {...sanitized.tags as Record<string, unknown>, react_invalid_element_type: type}
        break
      }
    }
  }

  const request = event.request
  if (request && typeof request === 'object' && 'url' in request && typeof request.url === 'string') {
    try {
      const url = new URL(request.url)
      sanitized.request = { url: `${url.origin}${url.pathname}` }
    } catch {
      delete sanitized.request
    }
  } else {
    delete sanitized.request
  }

  return sanitized
}

// Streamed spans bypass beforeSendTransaction; keep the same text scrubbing and
// remove request payloads/headers and URL query attributes before serialization.
export function sanitizeSentrySpan(span: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeValue(span) as Record<string, unknown>
  delete sanitized.user
  delete sanitized.request
  if (sanitized.attributes && typeof sanitized.attributes === 'object') {
    const attributes = sanitized.attributes as Record<string, unknown>
    for (const key of Object.keys(attributes)) {
      if (key === 'url.query' || /^user[._]/i.test(key) || /^http\.(request|response)\.(header|cookie|body)/i.test(key)) {
        delete attributes[key]
      } else if (['url.full', 'http.url', 'http.target', 'url.path'].includes(key) && typeof attributes[key] === 'string') {
        attributes[key] = attributes[key].split(/[?#]/, 1)[0]
      }
    }
  }
  return sanitized
}

export const sanitizeBreadcrumb = (breadcrumb: Breadcrumb) => sanitizeValue(breadcrumb) as Breadcrumb

type ErrorContext = {
  operation: string
  level?: 'warning' | 'error'
  tags?: Record<string, string | number | boolean | null | undefined>
}

export function errorTags(error: unknown) {
  if (!error || typeof error !== 'object') return {}
  const value = error as { status?: unknown; code?: unknown }
  return {
    ...(typeof value.status === 'number' ? { status: value.status } : {}),
    ...(typeof value.code === 'string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(value.code) ? { code: value.code } : {}),
  }
}

export function captureHandledError(error: unknown, { operation, level = 'error', tags = {} }: ErrorContext) {
  if (isReportedAccountError(error) || ((error instanceof Error || error instanceof DOMException) && error.name === 'AbortError')) return
  return Sentry.withScope((scope) => {
    scope.setLevel(level)
    scope.setTag('operation', operation)
    for (const [key, value] of Object.entries({...errorTags(error), ...tags})) {
      if (value !== undefined && value !== null) scope.setTag(key.slice(0, 64), String(value).slice(0, 200))
    }
    return Sentry.captureException(error instanceof Error ? error : new Error(String(error)))
  })
}
