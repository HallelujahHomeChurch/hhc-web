/**
 * In-memory model of the publication command. The caller owns persistence and
 * must serialize access to this state; this module never contacts a service.
 */
export type JsonValue = null | boolean | number | string | JsonValue[] | {[key: string]: JsonValue};
export type PublicationItem = {occurrenceId: string; version: string; snapshot: JsonValue};
export type ItemResult =
  | {occurrenceId: string; status: 'pending'}
  | {occurrenceId: string; status: 'published'; publishedRevision: string}
  | {occurrenceId: string; status: 'rejected'; reason: string};
export type PublicationOperation = {
  operationId: string;
  actorId: string;
  items: PublicationItem[];
  phase: 'preview' | 'accepted' | 'complete';
  results: ItemResult[];
};
export type PublicationState = {
  operations: Record<string, PublicationOperation>;
  keys: Record<string, {request: string; operationId: string}>;
  locks: Record<string, string>;
};

export class PublicationError extends Error {
  readonly code: 'invalid' | 'not_found' | 'conflict' | 'locked';
  constructor(code: 'invalid' | 'not_found' | 'conflict' | 'locked', message: string) {
    super(message);
    this.name = 'PublicationError';
    this.code = code;
  }
}

export function initialPublicationState(): PublicationState {
  return {operations: {}, keys: {}, locks: {}};
}

// Canonical JSON ensures equivalent objects with different property order are
// treated as the same request. Arrays preserve order.
function canonical(value: JsonValue): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new PublicationError('invalid', 'Numbers must be finite.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (typeof value !== 'object') throw new PublicationError('invalid', 'Expected a JSON value.');
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Preview has no publication side effects or locks. The caller supplies an ID. */
export function previewPublication(state: PublicationState, operationId: string, actorId: string, items: PublicationItem[]): PublicationState {
  if (!operationId || !actorId || !items.length || items.some(item => !item.occurrenceId || !item.version)) {
    throw new PublicationError('invalid', 'An operation, actor, and versioned occurrences are required.');
  }
  if (Object.hasOwn(state.operations, operationId)) throw new PublicationError('conflict', 'The operation ID already exists.');
  if (new Set(items.map(item => item.occurrenceId)).size !== items.length) {
    throw new PublicationError('invalid', 'An occurrence may appear only once.');
  }
  // Validate before cloning: JSON.stringify would otherwise silently lose data.
  for (const item of items) canonical(item.snapshot);
  const operation: PublicationOperation = {operationId, actorId, items: clone(items), phase: 'preview', results: []};
  return {...state, operations: {...state.operations, [operationId]: operation}};
}

/**
 * Accept a command. An already locked occurrence fails independently while
 * other occurrences enter pending; no domain data is changed here.
 */
export function acceptPublication(state: PublicationState, operationId: string, actorId: string, idempotencyKey: string, items: PublicationItem[]): PublicationState {
  if (!idempotencyKey) throw new PublicationError('invalid', 'An idempotency key is required.');
  const request = canonical({operationId, actorId, items: items as unknown as JsonValue});
  const prior = Object.hasOwn(state.keys, idempotencyKey) ? state.keys[idempotencyKey] : undefined;
  if (prior) {
    if (prior.request !== request) throw new PublicationError('conflict', 'The idempotency key was used with different input.');
    return state;
  }
  const operation = Object.hasOwn(state.operations, operationId) ? state.operations[operationId] : undefined;
  if (!operation || operation.actorId !== actorId) throw new PublicationError('not_found', 'Publication preview not found.');
  if (operation.phase !== 'preview') throw new PublicationError('conflict', 'This preview has already been accepted.');
  if (canonical(operation.items as unknown as JsonValue) !== canonical(items as unknown as JsonValue)) {
    throw new PublicationError('conflict', 'The command differs from its preview.');
  }
  const locks = {...state.locks};
  const results: ItemResult[] = operation.items.map(item => {
    if (Object.hasOwn(locks, item.occurrenceId)) return {occurrenceId: item.occurrenceId, status: 'rejected', reason: 'publication_pending'};
    Object.defineProperty(locks, item.occurrenceId, {value: operationId, enumerable: true, configurable: true, writable: true});
    return {occurrenceId: item.occurrenceId, status: 'pending'};
  });
  const phase = results.some(result => result.status === 'pending') ? 'accepted' : 'complete';
  return {...state, locks, keys: {...state.keys, [idempotencyKey]: {request, operationId}},
    operations: {...state.operations, [operationId]: {...operation, phase, results}}};
}

/**
 * Complete one pending occurrence after the caller has atomically checked its
 * current version, authorization, preview snapshot and business rules.
 */
export function resolvePublicationItem(state: PublicationState, operationId: string, outcome: Exclude<ItemResult, {status: 'pending'}>): PublicationState {
  const operation = Object.hasOwn(state.operations, operationId) ? state.operations[operationId] : undefined;
  if (!operation) throw new PublicationError('not_found', 'Publication operation not found.');
  const existing = operation.results.find(result => result.occurrenceId === outcome.occurrenceId);
  if (!existing) throw new PublicationError('not_found', 'Occurrence not found in this operation.');
  if (existing.status !== 'pending') {
    if (canonical(existing as unknown as JsonValue) === canonical(outcome as unknown as JsonValue)) return state;
    throw new PublicationError('conflict', 'A final result cannot be changed.');
  }
  if (state.locks[outcome.occurrenceId] !== operationId) throw new PublicationError('conflict', 'The pending lock is missing.');
  if (outcome.status === 'published' ? !outcome.publishedRevision : !outcome.reason) {
    throw new PublicationError('invalid', 'A revision or rejection reason is required.');
  }
  const results = operation.results.map(result => result.occurrenceId === outcome.occurrenceId ? clone(outcome) : result);
  const locks = {...state.locks};
  delete locks[outcome.occurrenceId];
  const phase = results.some(result => result.status === 'pending') ? 'accepted' : 'complete';
  return {...state, locks, operations: {...state.operations, [operationId]: {...operation, results, phase}}};
}

/** Return an independent copy so a consumer cannot mutate stored results. */
export function getPublication(state: PublicationState, operationId: string): PublicationOperation | undefined {
  const operation = Object.hasOwn(state.operations, operationId) ? state.operations[operationId] : undefined;
  return operation && clone(operation);
}

export function assertOccurrenceWritable(state: PublicationState, occurrenceId: string): void {
  if (Object.hasOwn(state.locks, occurrenceId)) throw new PublicationError('locked', 'Publication result is pending for this occurrence.');
}
