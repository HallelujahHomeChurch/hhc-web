import type {Locale} from '@/i18n/locales';
import {memberClient} from './memberClient';
import {AnnualPeople, nameScope, type ParticipantNames} from './AnnualPeople';
import {StayRecord} from './Stay';
import {FamilyGroup} from './FamilyGroup';
import {AnnualRegistration} from './AnnualRegistration';
import {annualForm} from './annual';
import {GeneralRegistration} from './GeneralRegistration';
import {PassportFollowUp} from './PassportFields';
import {useAccountAuthorization} from '@/components/layout/AccountControl';
import {useState, useEffect, useRef, useMemo} from 'react';
import {ArrowLeft, CalendarDays, MapPin} from 'lucide-react';
import type {
  createRegistrationWindowsClient,
  RegistrationWindowMember,
  RegistrationWindowReceipt,
  RegistrationStayResult,
} from '@hallelujahhomechurch/operations-client';
import type {getMessages} from '@/i18n/messages';

type Props = {
  locale: Locale;
  resume: number;
  row: RegistrationWindowMember;
  owner: string;
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  labels: ReturnType<typeof getMessages>['registrations'];
  back: () => void;
  records: () => void;
  refresh: () => void;
};
export function EventRegistration({
  locale,
  resume,
  row,
  api,
  owner,
  labels: t,
  back,
  records,
  refresh,
}: Props) {
  const session = useAccountAuthorization();
  const [expired, expire] = useState(false);
  const auth = useMemo(() => ({...session, registration: {expire: () => expire(true)}}), [session]);
  const [receipt, setReceipt] = useState<RegistrationWindowReceipt>();
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(false);
  const [append, setAppend] = useState(false);
  const [people, setNames] = useState<ParticipantNames>();
  const split = 'splitAuthority' in row && row.splitAuthority === true;
  const participants = row.participants;
  const saved = row.receipt ?? receipt;
  const [cancelVersion, confirmCancellation] = useState<string>();
  const scope = saved && nameScope(saved.entryId, participants ?? [], resume);
  const bySubject = people?.scope === scope ? people?.bySubject : undefined;
  const names = (participants ?? []).flatMap((p) => {
    const name = bySubject?.get(p.subjectId);
    return p.state === 'active' && name ? [name] : [];
  });
  const [stayStatus, setStayStatus] = useState<RegistrationStayResult>();
  const personalPending = participants?.some((p) => p.pendingStay);
  const stayPending = personalPending || !!stayStatus?.pending;
  const activeParticipants = participants?.filter((p) => p.state === 'active') ?? [];
  const household = activeParticipants
    .filter((p) => p.position !== 1)
    .map((p) => ({
      subjectId: p.subjectId,
      name: bySubject?.get(p.subjectId) ?? '',
      required: !!p.requiresCare,
    }));
  const affected = (participants ?? []).filter((p) => p.state !== 'canceled' && p.state !== 'rejected');
  // Older windows have no per-person projection. For current windows a partial
  // Account response must never authorize a blind whole-entry cancellation.
  const legacy = participants === undefined && !row.stayEnabled;
  const completeList = legacy || (affected.length > 0 && affected.every((p) => bySubject?.has(p.subjectId)));
  const cancellation =
    saved?.entryVersion && completeList && !split && !stayPending
      ? JSON.stringify([
          saved.entryVersion,
          scope,
          affected.map((p) => [p.revision, p.bookingState, p.ticketChange]),
        ])
      : undefined;
  const confirm = !!cancellation && cancellation === cancelVersion;
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function cancel() {
    if (!cancellation || !saved || saved.mode !== 'live' || saved.state !== 'confirmed' || request.current)
      return;
    if (!confirm) {
      confirmCancellation(cancellation);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const result = await memberClient(auth).requestMyRegistrationCancellation(
        row.eventId,
        saved.entryId,
        {
          eventVersion: row.eventVersion,
          entryVersion: saved.entryVersion,
          operationId: crypto.randomUUID(),
        },
        controller.signal,
      );
      if (result.entryId !== saved.entryId || result.state !== 'cancel_pending') throw Error();
      if (!controller.signal.aborted) records();
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  if (expired)
    return (
      <main className="shell py-8">
        <button className="underline" onClick={back}>
          {t.list}
        </button>
        <p role="alert">{t.failed}</p>
      </main>
    );
  return (
    <main className="shell max-w-3xl space-y-3 py-3 sm:space-y-5 sm:py-7 [overflow-wrap:anywhere]">
      <button
        className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary"
        disabled={busy}
        onClick={back}
      >
        <ArrowLeft size={18} aria-hidden="true" />
        {t.list}
      </button>
      <header className="space-y-1.5 text-sm sm:space-y-3 sm:text-base">
        <h1 className="text-2xl font-bold text-ink sm:text-3xl">{row.title}</h1>
        {row.layout
          .filter((b) => b.Kind === 'schedule' || b.Kind === 'location')
          .map(({Kind, Text}, i) => {
            const Icon = Kind === 'schedule' ? CalendarDays : MapPin;
            return (
              <p key={i} className="flex items-start gap-2 text-muted">
                <Icon className="mt-1 shrink-0" size={17} aria-hidden="true" />
                {Text}
              </p>
            );
          })}
        {row.layout.some((b) => b.Kind === 'paragraph') && (
          <details>
            <summary className="cursor-pointer py-2 font-semibold text-primary">{t.eventDetails}</summary>
            {row.layout
              .filter((b) => b.Kind === 'paragraph')
              .map((b, i) => (
                <p key={i} className="whitespace-pre-wrap py-1">
                  {b.Text}
                </p>
              ))}
          </details>
        )}
      </header>
      {(saved?.mode ?? row.mode) === 'trial' && (
        <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm">{t.trialHint}</p>
      )}
      {row.delegations?.map((p) => (
        <AnnualPeople
          locale={locale}
          resume={resume}
          key={p.entryId + p.subjectId + p.agentVersion}
          row={row}
          members={[p]}
          entryId={p.entryId}
          auth={auth}
          api={api}
          labels={t}
          refresh={refresh}
          delegated
        />
      ))}
      {saved && !append ? (
        <section className="space-y-3" role="status">
          <h2 className="text-xl font-bold">
            {saved.mode === 'trial' ? t.trialSent : saved.state === 'pending' ? t.registered : t[saved.state]}
          </h2>
          <p>
            {t.number} · {saved.entryId.slice(0, 8).toUpperCase()}
          </p>
          <button className="min-h-11 font-semibold underline" onClick={records}>
            {t.mine}
          </button>
          {saved.mode === 'live' && !!participants?.length && (
            <>
              <AnnualPeople
                locale={locale}
                key={saved.entryId}
                resume={resume}
                row={row}
                members={participants}
                stayStatus={stayStatus}
                entryId={saved.entryId}
                auth={auth}
                api={api}
                labels={t}
                refresh={refresh}
                onNames={setNames}
              />
              {row.phase === 'open' &&
                (saved.state === 'confirmed' || saved.state === 'pending') &&
                !stayPending &&
                row.form && (
                  <button className="min-h-11 underline" onClick={() => setAppend(true)}>
                    ＋ {t.party.append}
                  </button>
                )}
            </>
          )}
          {saved.mode === 'live' &&
            (saved.state === 'confirmed' || saved.state === 'pending') &&
            row.stayEnabled &&
            !split &&
            !!participants?.length && (
              <StayRecord
                key={[resume, saved.entryVersion, row.stayLocked].join('/')}
                onStatus={setStayStatus}
                invite={invite}
                invited={setInvite}
                eventId={row.eventId}
                entryId={saved.entryId}
                names={names}
                household={household}
                refresh={refresh}
                blocked={!!personalPending || names.length !== activeParticipants.length || !!row.stayLocked}
                api={api}
                labels={t}
              />
            )}
          {saved.mode === 'live' && !split && saved.state === 'confirmed' && (
            <FamilyGroup
              key={resume}
              eventId={row.eventId}
              eventVersion={row.eventVersion}
              entryId={saved.entryId}
              auth={auth}
              labels={t}
            />
          )}
          {saved.mode === 'live' && !participants?.length && row.ticketFollowUp && (
            <PassportFollowUp
              locale={locale}
              resume={resume}
              eventId={row.eventId}
              entryId={saved.entryId}
              auth={auth}
              labels={t}
            />
          )}
          {saved.mode === 'live' &&
            !participants?.length &&
            row.dependentTicketSubjects?.map((id) => (
              <PassportFollowUp
                locale={locale}
                key={id}
                resume={resume}
                dependent={id}
                eventId={row.eventId}
                entryId={saved.entryId}
                auth={auth}
                labels={t}
              />
            ))}
          {saved.mode === 'live' &&
            !split &&
            saved.state === 'confirmed' &&
            (failed ? (
              <p role="alert">{t.checkRecords}</p>
            ) : (
              <>
                {confirm && !legacy && (
                  <div>
                    <p>
                      {affected.length} {t.party.count} · {t.party.follow}
                    </p>
                    <ul>
                      {affected.map((p) => (
                        <li key={p.subjectId}>
                          {bySubject?.get(p.subjectId)}
                          {p.state === 'append_pending' && ' · ' + t.pending}
                          {(p.state === 'cancel_pending' || p.state === 'reapply_pending') &&
                            ' · ' + t.party[p.state]}
                          {p.bookingState && ' · ' + t.party[p.bookingState]}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <button
                  type="button"
                  className="min-h-11 underline"
                  disabled={busy || !cancellation}
                  onClick={() => void cancel()}
                >
                  {confirm ? t.confirmCancel : t.requestCancel}
                </button>
              </>
            ))}
        </section>
      ) : row.form?.ID === annualForm ? (
        <AnnualRegistration
          key={row.mode + (append ? saved?.entryId : '')}
          append={append ? saved?.entryId : undefined}
          locale={locale}
          row={row}
          resume={resume}
          owner={owner}
          auth={auth}
          api={api}
          labels={t}
          done={(value, create) => {
            setInvite(!!create);

            setReceipt(value);
            setAppend(false);
            refresh();
          }}
          records={records}
          busy={busy}
          setBusy={setBusy}
        />
      ) : row.form && !append && !row.delegations?.length ? (
        <GeneralRegistration
          owner={owner}
          key={row.mode + '/' + resume}
          locale={locale}
          row={row}
          auth={auth}
          api={api}
          labels={t}
          busy={busy}
          setBusy={setBusy}
          records={records}
          done={(value) => {
            setReceipt(value);
            refresh();
          }}
        />
      ) : row.delegations?.length ? null : (
        <p role="status">{t.failed}</p>
      )}
    </main>
  );
}
