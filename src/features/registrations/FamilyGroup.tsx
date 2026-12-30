import {useEffect, useState, useRef} from 'react';
import {memberClient} from './memberClient';
import type {createOperationsClient} from '@hallelujahhomechurch/operations-client';
import {self, validId, type Auth} from './annual';
import type {Labels} from './PassportFields';

type Group = Awaited<ReturnType<ReturnType<typeof createOperationsClient>['myRegistrationCompanions']>>;
type Props = {eventId: string; eventVersion: string; entryId: string; auth: Auth; labels: Labels};

export function FamilyGroup({eventId, eventVersion, entryId, auth, labels: t}: Props) {
  const [group, setGroup] = useState<Group>();
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const leave = useRef<() => Promise<void>>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const subjectId = await self(auth, signal);
      const client = memberClient(auth);
      const scope = {eventVersion, entryId, subjectId};
      const result = await client.myRegistrationCompanions(eventId, {...scope, action: 'query'}, signal);
      if (signal.aborted || !result.joined || !validId(result.revision)) return;
      setGroup(result);
      leave.current = async () => {
        setBusy(true);
        try {
          const updated = await client.myRegistrationCompanions(
            eventId,
            {...scope, action: 'leave', revision: result.revision},
            signal,
          );
          if (updated.joined !== false) throw Error();
          if (!signal.aborted) {
            setGroup(undefined);
            setMessage(t.leftGroup);
          }
        } catch {
          if (!signal.aborted) setMessage(t.failed);
        } finally {
          if (!signal.aborted) setBusy(false);
        }
      };
    }
    load().catch(() => {
      if (!signal.aborted) setMessage(t.failed);
    });
    return () => {
      controller.abort();
      leave.current = undefined;
    };
  }, [auth, eventId, eventVersion, entryId, t]);
  if (!group && !message) return null;
  return (
    <section className="reg-card space-y-2 p-4 sm:p-5">
      {group && (
        <>
          <h3 className="font-semibold">{t.familyGroup}</h3>
          <p>{group.rows.map((r) => r.label).join('、')}</p>
          <button
            type="button"
            disabled={busy}
            className="min-h-11 underline"
            onClick={() => (confirm ? void leave.current?.() : setConfirm(true))}
          >
            {confirm ? t.confirmLeave : t.leaveGroup}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
