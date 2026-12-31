import {test} from 'vitest';
import {deepEqual, equal, notEqual, throws} from 'node:assert/strict';
import {acceptPublication, assertOccurrenceWritable, getPublication, initialPublicationState,
  previewPublication, PublicationError, resolvePublicationItem, type PublicationItem} from './mock-publication';

const items: PublicationItem[] = [
  {occurrenceId: 'first', version: '1', snapshot: {recipients: ['a'], position: 'sound'}},
  {occurrenceId: 'second', version: '2', snapshot: {recipients: ['b'], position: 'welcome'}}
];
const code = (expected: string) => (error: unknown) => error instanceof PublicationError && error.code === expected;

test('preview is isolated, has no lock, and cannot be changed after creation', () => {
  const input = structuredClone(items);
  const initial = initialPublicationState();
  const preview = previewPublication(initial, 'op-1', 'editor', input);
  assertOccurrenceWritable(preview, 'first');
  equal(getPublication(initial, 'op-1'), undefined);
  input[0].version = 'changed';
  equal(getPublication(preview, 'op-1')?.items[0].version, '1');
  const read = getPublication(preview, 'op-1')!;
  read.items[0].version = 'changed again';
  equal(getPublication(preview, 'op-1')?.items[0].version, '1');
  throws(() => previewPublication(preview, 'op-1', 'editor', items), code('conflict'));
  throws(() => previewPublication(initial, 'other', 'editor', [items[0], items[0]]), code('invalid'));
});

test('same key and request is idempotent; changed input and different keys cannot republish', () => {
  const preview = previewPublication(initialPublicationState(), 'op-1', 'editor', items);
  const accepted = acceptPublication(preview, 'op-1', 'editor', 'key-1', items);
  equal(acceptPublication(accepted, 'op-1', 'editor', 'key-1', structuredClone(items)), accepted);
  throws(() => acceptPublication(accepted, 'op-1', 'editor', 'key-1', [{...items[0], version: '3'}]), code('conflict'));
  throws(() => acceptPublication(accepted, 'op-1', 'editor', 'other-key', items), code('conflict'));
  throws(() => acceptPublication(preview, 'op-1', 'other-editor', 'key-2', items), code('not_found'));
  throws(() => acceptPublication(preview, 'op-1', 'editor', 'key-2', [{...items[0], version: '3'}]), code('conflict'));
});

test('pending locks survive result queries and block writes and competing publication only for affected occurrences', () => {
  let state = previewPublication(initialPublicationState(), 'op-1', 'editor', [items[0]]);
  state = acceptPublication(state, 'op-1', 'editor', 'key-1', [items[0]]);
  throws(() => assertOccurrenceWritable(state, 'first'), code('locked'));
  assertOccurrenceWritable(state, 'second');
  equal(getPublication(state, 'op-1')?.results[0].status, 'pending');
  throws(() => assertOccurrenceWritable(state, 'first'), code('locked'));
  state = previewPublication(state, 'op-2', 'other-editor', items);
  state = acceptPublication(state, 'op-2', 'other-editor', 'key-2', items);
  deepEqual(getPublication(state, 'op-2')?.results, [
    {occurrenceId: 'first', status: 'rejected', reason: 'publication_pending'},
    {occurrenceId: 'second', status: 'pending'}
  ]);
  throws(() => assertOccurrenceWritable(state, 'second'), code('locked'));
  state = resolvePublicationItem(state, 'op-2', {occurrenceId: 'second', status: 'published', publishedRevision: 'rev-2'});
  equal(getPublication(state, 'op-2')?.phase, 'complete');
  assertOccurrenceWritable(state, 'second');
  throws(() => assertOccurrenceWritable(state, 'first'), code('locked'));
});

test('per-occurrence completion allows partial success, unlocks separately and preserves original results', () => {
  let state = previewPublication(initialPublicationState(), 'op-1', 'editor', items);
  state = acceptPublication(state, 'op-1', 'editor', 'key-1', items);
  const outcome = {occurrenceId: 'first', status: 'published' as const, publishedRevision: 'rev-1'};
  state = resolvePublicationItem(state, 'op-1', outcome);
  assertOccurrenceWritable(state, 'first');
  throws(() => assertOccurrenceWritable(state, 'second'), code('locked'));
  equal(resolvePublicationItem(state, 'op-1', outcome), state);
  throws(() => resolvePublicationItem(state, 'op-1', {...outcome, publishedRevision: 'different'}), code('conflict'));
  state = resolvePublicationItem(state, 'op-1', {occurrenceId: 'second', status: 'rejected', reason: 'stale_preview'});
  equal(getPublication(state, 'op-1')?.phase, 'complete');
  assertOccurrenceWritable(state, 'second');
  deepEqual(getPublication(state, 'op-1')?.results, [outcome, {occurrenceId: 'second', status: 'rejected', reason: 'stale_preview'}]);
  const beforeReplay = state;
  state = acceptPublication(state, 'op-1', 'editor', 'key-1', items);
  equal(state, beforeReplay);
  notEqual(getPublication(state, 'op-1'), getPublication(state, 'op-1'));
});
