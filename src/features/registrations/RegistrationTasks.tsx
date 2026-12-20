import {useEffect, useState} from 'react';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';
import {annualRequest} from './annualTransport';
import {type Auth, validId} from './annual';
import type {Labels} from './PassportFields';

export function RegistrationTasks({
  row,
  auth,
  labels: t,
}: {
  row: RegistrationWindowMember;
  auth: Auth;
  labels: Labels;
}) {
  const pending = new Set<string>();
  const tickets = new Map<string, string>();
  const {receipt, delegations, participants, eventId} = row;
  for (const p of [...(participants ?? []), ...(delegations ?? [])]) {
    if (p.state !== 'active' || p.splitAuthority) continue;
    if (p.contactPending || p.returned) pending.add(p.subjectId);
    if (p.ticketChange === 'pending' || p.returned) continue;
    if ('entryId' in p) {
      if ((p.choice === 'office' || p.choice === 'pending') && validId(p.entryId))
        tickets.set(p.subjectId, p.entryId);
    } else if (
      receipt &&
      ((p.position === 1 && row.ticketFollowUp) || row.dependentTicketSubjects?.includes(p.subjectId))
    ) {
      tickets.set(p.subjectId, receipt.entryId);
    }
  }
  const scope = JSON.stringify([...tickets]);
  const [result, setResult] = useState<{scope: string; ids: string[]; incomplete: boolean}>();
  const [attempt, retry] = useState(0);
  // Only read status. Never request a document or cache a person's fields here.
  useEffect(() => {
    const pairs = JSON.parse(scope) as [string, string][];
    if (!pairs.length) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const ids: string[] = [];
      let incomplete = false;
      for (const [subjectId, entryId] of pairs) {
        if (signal.aborted || document.hidden) return;
        try {
          const r = (await annualRequest(
            {action: 'annual_ticket_status', eventId, entryId, subjectId},
            auth,
            signal,
          )) as {
            entryId: string;
            state: string;
            revision: string;
            canConfirmPassport?: boolean;
            until?: string;
          };
          if (
            r.entryId !== entryId ||
            !validId(r.revision) ||
            !['missing', 'returned', 'ready', 'review'].includes(r.state) ||
            (r.until && !Number.isFinite(Date.parse(r.until)))
          )
            throw Error();
          if (
            (!r.until || Date.parse(r.until) > Date.now()) &&
            (r.state === 'missing' ||
              r.state === 'returned' ||
              (r.state === 'review' && r.canConfirmPassport))
          )
            ids.push(subjectId);
        } catch (e) {
          if (signal.aborted) return;
          incomplete = true;
          if ((e as {status?: number})?.status === 429) break;
        }
      }
      if (!signal.aborted) setResult({scope, ids, incomplete});
    }
    const timer = setTimeout(() => {
      void load();
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [auth, eventId, scope, attempt]);
  if (result?.scope === scope) for (const id of result.ids) pending.add(id);
  return (
    <>
      {pending.size > 0 && (
        <p className="font-semibold text-amber-800 dark:text-amber-300">
          {t.travelActionNeeded} · {pending.size} {t.party.count}
        </p>
      )}
      {result?.scope === scope && result.incomplete && (
        <p className="text-sm" role="status">
          {t.taskIssue} ·{' '}
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline"
            onClick={() => retry((n) => n + 1)}
          >
            {t.retry}
          </button>
        </p>
      )}
    </>
  );
}
