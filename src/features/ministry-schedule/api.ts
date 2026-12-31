import {observeApiFetch, reportResponseFailure} from '@/features/organizations/observability';
import type {components, operations} from './openapi-draft.generated';
import {
  access, arrangement, candidate, listOf, operation, position, preview, publishedSchedule, scheduleSummary, type Check
} from './api-validation';

type Schemas = components['schemas'];
export type MinistryAccess = Schemas['MinistryAccess'];
export type PublishedSchedule = Schemas['PublishedSchedule'];
export type MinistryPosition = Schemas['Position'];
export type MemberCandidate = Schemas['MemberCandidate'];
export type ManagedScheduleSummary = Schemas['ManagedScheduleSummary'];
export type ManagedArrangement = Schemas['ManagedArrangement'];
export type ArrangementIssue = Schemas['ArrangementIssue'];
export type RepreviewReason = Schemas['RepreviewReason'];
export type PublicationPreview = Schemas['PublicationPreview'];
export type PublicationOperation = Schemas['PublicationOperation'];
export type DraftInput = Schemas['DraftInput'];
export type Pagination = Schemas['PagedMeta']['pagination'];
export type Page<T> = {items: T[]; pagination: Pagination};
export type PublishedQuery = operations['listPublishedMinistrySchedules']['parameters']['query'];
export type ManagedQuery = operations['listManagedMinistrySchedules']['parameters']['query'];
export type CandidateQuery = operations['searchMinistryMemberCandidates']['parameters']['query'];

type ErrorDetails = NonNullable<Schemas['ErrorEnvelope']['error']['details']>;

/** `code` selects the localized message; never show `message` to users. */
export class MinistryApiError extends Error {
  readonly name = 'MinistryApiError';
  constructor(readonly status: number, readonly code: string, readonly details: ErrorDetails = {}) {
    super(code);
  }
}

type Options = {
  getAccessToken: () => string | null | Promise<string | null>;
  refreshAfterUnauthorized?: (rejectedToken: string) => Promise<string | null>;
  fetch?: typeof fetch;
  baseUrl?: string;
};
type Send = {method?: string; query?: Record<string, unknown>; headers?: Record<string, string>; body?: unknown; signal?: AbortSignal};

const root = '/api/operations/ministry';
const occurrencePath = (id: string) => `/manage/occurrences/${encodeURIComponent(id)}`;
const ifMatch = (version: number) => ({'If-Match': `"${version}"`});

export class MinistryScheduleApi {
  private readonly fetch: typeof fetch;

  constructor(private readonly options: Options) {
    this.fetch = observeApiFetch(options.fetch ?? ((input, init) => globalThis.fetch(input, init)), 'ministry-schedule.request');
  }

  getMyAccess(signal?: AbortSignal) {
    return this.one<MinistryAccess>('/me/access', access, {signal});
  }

  listPublished(query: PublishedQuery, signal?: AbortSignal) {
    return this.page<PublishedSchedule>('/schedules', publishedSchedule, {query, signal});
  }

  async listPositions(meetingId: string, signal?: AbortSignal) {
    return this.one<MinistryPosition[]>(`/meetings/${encodeURIComponent(meetingId)}/positions`, listOf(position), {signal});
  }

  /** Reuse `key` when retrying the same submission. */
  createPosition(meetingId: string, name: string, key: string, signal?: AbortSignal) {
    return this.one<MinistryPosition>(`/meetings/${encodeURIComponent(meetingId)}/positions`, position, {
      method: 'POST', headers: {'Idempotency-Key': key}, body: {name}, signal
    });
  }

  searchCandidates(query: CandidateQuery, signal?: AbortSignal) {
    return this.page<MemberCandidate>('/member-candidates', candidate, {query, signal});
  }

  listManaged(query: ManagedQuery, signal?: AbortSignal) {
    return this.page<ManagedScheduleSummary>('/manage/schedules', scheduleSummary, {query, signal});
  }

  getArrangement(occurrenceId: string, signal?: AbortSignal) {
    return this.one<ManagedArrangement>(occurrencePath(occurrenceId), arrangement, {signal});
  }

  saveDraft(occurrenceId: string, version: number, input: DraftInput, signal?: AbortSignal) {
    return this.one<ManagedArrangement>(`${occurrencePath(occurrenceId)}/draft`, arrangement, {
      method: 'PUT', headers: ifMatch(version), body: input, signal
    });
  }

  /** Deletes a first draft, or discards changes to a published arrangement. */
  deleteDraft(occurrenceId: string, version: number, signal?: AbortSignal) {
    return this.one<ManagedArrangement>(`${occurrencePath(occurrenceId)}/draft`, arrangement, {
      method: 'DELETE', headers: ifMatch(version), signal
    });
  }

  previewPublication(occurrenceId: string, version: number, signal?: AbortSignal) {
    return this.one<PublicationPreview>('/manage/publication-preview', preview, {
      method: 'POST', body: {items: [{occurrenceId, version}]}, signal
    });
  }

  /** Prefer `publishAndConfirm`, which also handles a lost response. */
  publish(input: {occurrenceId: string; version: number; operationId: string; previewId: string}, signal?: AbortSignal) {
    return this.one<PublicationOperation>(`${occurrencePath(input.occurrenceId)}/publish`, operation, {
      method: 'POST', headers: {...ifMatch(input.version), 'Idempotency-Key': input.operationId}, body: {previewId: input.previewId}, signal
    });
  }

  getPublication(operationId: string, signal?: AbortSignal) {
    return this.one<PublicationOperation>(`/manage/publications/${encodeURIComponent(operationId)}`, operation, {signal});
  }

  private async one<T>(path: string, check: Check, send: Send) {
    return this.request<T>(path, value => check(value.data) ? value.data as T : undefined, send);
  }

  private async page<T>(path: string, check: Check, send: Send) {
    return this.request<Page<T>>(path, value => {
      const pagination = (value.meta as {pagination?: Pagination} | undefined)?.pagination;
      const valid = pagination && [pagination.page, pagination.pageSize, pagination.totalItems, pagination.totalPages].every(Number.isInteger);
      return valid && listOf(check)(value.data) ? {items: value.data as T[], pagination} : undefined;
    }, send);
  }

  private async request<T>(path: string, read: (value: Record<string, unknown>) => T | undefined, send: Send, refreshed?: string): Promise<T> {
    const token = refreshed ?? await this.options.getAccessToken();
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(send.query ?? {})) if (value !== undefined) query.set(key, String(value));
    const response = await this.fetch(`${this.options.baseUrl ?? ''}${root}${path}${query.size ? `?${query}` : ''}`, {
      method: send.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: send.signal,
      headers: {
        Accept: 'application/json',
        ...(send.body === undefined ? {} : {'Content-Type': 'application/json'}),
        ...send.headers,
        ...(token ? {Authorization: `Bearer ${token}`} : {})
      },
      body: send.body === undefined ? undefined : JSON.stringify(send.body)
    });
    if (response.status === 401 && token && !refreshed && this.options.refreshAfterUnauthorized) {
      const next = await this.options.refreshAfterUnauthorized(token);
      if (next) return this.request(path, read, send, next);
    }
    const value: unknown = await response.json().catch(() => undefined);
    send.signal?.throwIfAborted();
    const record = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
    if (!response.ok) throw apiError(response.status, record.error);
    const result = read(record);
    if (result === undefined) {
      reportResponseFailure(response, 'invalid_response');
      throw new MinistryApiError(response.status, 'invalid_response');
    }
    return result;
  }
}

function apiError(status: number, error: unknown) {
  // Gateway and existing Operations routes still answer with a bare string.
  if (typeof error === 'string') return new MinistryApiError(status, error);
  const {code, details} = (typeof error === 'object' && error !== null ? error : {}) as {code?: unknown; details?: unknown};
  return new MinistryApiError(status, typeof code === 'string' ? code : 'unknown',
    typeof details === 'object' && details !== null ? details as ErrorDetails : {});
}
