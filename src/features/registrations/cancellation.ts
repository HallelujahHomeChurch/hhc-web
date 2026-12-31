import {createContext, useCallback, useRef, useState} from 'react';
import type {RegistrationWindowMember as WindowRow} from '@hallelujahhomechurch/operations-client';
import type {Labels} from './PassportFields';

type Target = {eventId: string; entryId: string; subjectId?: string};
type Check = Target & {phase: 'sending' | 'checking' | 'unknown' | 'active' | 'canceled' | 'cancel_pending'};
type Begin = (target: Target) => (() => void) | undefined;

export const CancellationContext = createContext<{begin: Begin; checks: ReadonlyMap<string, Check>}>({begin: () => undefined, checks: new Map()});

export function unresolved(check?: Check) {
  return check?.phase === 'sending' || check?.phase === 'checking' || check?.phase === 'unknown';
}

export function resultMessage(check: Check, t: Labels) {
  if (check.phase === 'canceled') return t.cancelDone;
  if (check.phase === 'cancel_pending') return t.cancelReview;
  if (check.phase === 'active') return t.cancelActive;
  return check.phase === 'unknown' ? t.checkRecords : t.loading;
}

export function noActivePeople(row: WindowRow) {
  return row.receipt?.state === 'confirmed' && !('splitAuthority' in row && row.splitAuthority) &&
    !!row.participants?.length && row.participants.every(p => p.state === 'canceled' || p.state === 'rejected');
}

function readResult(check: Check, row?: WindowRow): Check['phase'] {
  const own = row?.receipt?.entryId === check.entryId;
  const person = own ? row?.participants?.find(p => p.subjectId === check.subjectId)
    : row?.delegations?.find(p => p.entryId === check.entryId && p.subjectId === check.subjectId);
  const state = check.subjectId ? person?.state : own ? row?.receipt?.state : undefined;
  if (state === 'canceled' || state === 'cancel_pending') return state;
  return state === 'active' || state === 'confirmed' ? 'active' : 'unknown';
}

// Owned by the account-keyed directory. Never infer an individual's outcome
// from the entry receipt, and never resolve a write from a pre-write read.
export function useCancellationChecks(reload: () => void) {
  const current = useRef(new Map<string, Check>());
  const [checks, show] = useState(new Map<string, Check>());
  const begin: Begin = useCallback((target: Target) => {
    if (unresolved(current.current.get(target.entryId)) || document.hidden) return;
    const sending: Check = {...target, phase: 'sending'};
    current.current.set(target.entryId, sending);
    show(new Map(current.current));
    return () => {
      current.current.set(target.entryId, {...target, phase: 'checking'});
      show(new Map(current.current));
      reload();
    };
  }, [reload]);
  const startRead = useCallback(() => {
    const pending = [...current.current.values()].filter(c => c.phase !== 'sending');
    return (rows: WindowRow[]) => {
      let changed = false;
      for (const check of pending) {
        if (current.current.get(check.entryId) !== check) continue;
        const phase = readResult(check, rows.find(r => r.eventId === check.eventId));
        if (phase === check.phase) continue;
        if (unresolved(check)) current.current.set(check.entryId, {...check, phase});
        else current.current.delete(check.entryId);
        changed = true;
      }
      if (changed) show(new Map(current.current));
    };
  }, []);
  return {checks, begin, startRead};
}
