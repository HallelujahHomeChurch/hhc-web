import type {messagesByLocale} from '@/i18n/messages';
import {MinistryApiError} from './api';

export type MinistryErrorKey = keyof (typeof messagesByLocale)['zh-Hant']['ministrySchedule']['error'];

const byCode = {
  bad_request: 1, unauthenticated: 1, forbidden: 1, not_found: 1, conflict: 1, duplicate_assignment: 1, assignment_not_allowed: 1,
  occurrence_cancelled: 1, occurrence_ended: 1, no_draft: 1, publication_pending: 1, publication_blocked: 1, repreview_required: 1,
  idempotency_conflict: 1, precondition_failed: 1, precondition_required: 1, validation_failed: 1, dependency_unavailable: 1
} satisfies Partial<Record<MinistryErrorKey, 1>>;
const byStatus: Record<number, MinistryErrorKey> = {
  400: 'bad_request', 401: 'unauthenticated', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 412: 'precondition_failed',
  // Existing services answer 428 for unaccepted terms or an unverified email; only precondition_required means a missing version.
  428: 'account_action_required', 422: 'validation_failed', 502: 'dependency_unavailable', 503: 'dependency_unavailable', 504: 'dependency_unavailable'
};

/** Picks the `ministrySchedule.error.*` message. Server wording is never shown. */
export function errorMessageKey(error: unknown): MinistryErrorKey {
  if (!(error instanceof MinistryApiError)) return error instanceof TypeError ? 'network' : 'unknown';
  if (error.code === 'invalid_response') return 'unknown';
  return Object.hasOwn(byCode, error.code) ? error.code as MinistryErrorKey : byStatus[error.status] ?? 'unknown';
}
