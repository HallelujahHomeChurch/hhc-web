import {expect, it, vi} from 'vitest';
import {act, renderHook} from '@testing-library/react';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import {noActivePeople, useCancellationChecks} from './cancellation';

it('ignores reads started before completion and isolates missing delegation by registration', () => {
  const {result} = renderHook(() => useCancellationChecks(vi.fn()));
  const target = {eventId: 'event', entryId: 'delegated', subjectId: 'child'};
  const delegated = {...target, firstTime: false, choice: 'independent' as const};
  const own = {eventId: 'event', entryId: 'own'};
  const row = {eventId: 'event', receipt: {entryId: 'own', state: 'confirmed'}} as RegistrationWindowMember;
  let finish: (() => void) | undefined;
  act(() => { finish = result.current.begin(target); });
  const stale = result.current.startRead();
  act(() => { finish?.(); });
  act(() => stale([{...row, delegations: [{...delegated, state: 'active'}]}]));
  expect(result.current.checks.get(target.entryId)?.phase).toBe('checking');
  act(() => result.current.startRead()([row]));
  expect(result.current.checks.get(target.entryId)?.phase).toBe('unknown');
  expect(result.current.begin({...target, subjectId: undefined})).toBeUndefined();
  act(() => { expect(result.current.begin(own)).toBeTypeOf('function'); });
  act(() => result.current.startRead()([{...row, delegations: [{...delegated, state: 'cancel_pending'}]}]));
  expect(result.current.checks.get(target.entryId)?.phase).toBe('cancel_pending');
  expect(result.current.checks.get(own.entryId)?.phase).toBe('sending');
});

it('never infers an empty roster from hidden or missing participants', () => {
  const row = {receipt: {state: 'confirmed'}} as RegistrationWindowMember;
  expect(noActivePeople(row)).toBe(false);
  const partial = {...row, splitAuthority: true, participants: [{state: 'canceled'}]} as unknown as RegistrationWindowMember;
  expect(noActivePeople(partial)).toBe(false);
});
