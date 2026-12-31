import {useContext, useEffect, useState} from 'react';
import {Button} from '@hallelujahhomechurch/ui';
import type {Locale} from '@/i18n/locales';
import {self, validId, type Auth} from './annual';
import {annualRequest} from './annualTransport';
import {annualStep} from './annualStep';
import {SupplementPhoto} from './AnnualPhotoControls';
import {onlyPassportPhotoMissing, photoSupplementReason} from './passportIssues';
import {useStayDeadline} from './stayDeadline';
import {SectionDeadline} from './SectionDeadline';
import {RegistrationMasked} from './RegistrationControls';
import type {Snapshot} from './participantChanges';
import type {Labels} from './PassportFields';

type Props = {locale: Locale; labels: Labels; auth: Auth; entryId: string; eventId: string; dependents: string[]};

// Older receipts have no participant projection. Ask Account about known people
// using their original receipt and accept only an exact authorized match.
export function LegacyPhotoSupplement({locale, labels: t, auth, eventId, entryId, dependents}: Props) {
  const masked = useContext(RegistrationMasked);
  const [people, setPeople] = useState<Snapshot[]>([]);
  const [resolved, setResolved] = useState<{auth: Auth; eventId: string; entryId: string; ids: string}>();
  const [attempt, retry] = useState(0);
  const [failed, fail] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [lastMask, setLastMask] = useState(masked);
  const [needsProof, setNeedsProof] = useState(masked);
  const ids = dependents.join(',');
  if (lastMask !== masked) {
    setLastMask(masked);
    if (masked) setNeedsProof(true);
  }
  const current = resolved?.auth === auth && resolved.eventId === eventId && resolved.entryId === entryId && resolved.ids === ids;
  useEffect(() => {
    if (masked) return;
    const scope = {auth, eventId, entryId, ids};
    const controller = new AbortController();
    const {signal} = controller;
    async function read() {
      const subjectId = await self(auth, signal);
      const subjects = [...new Set([subjectId, ...ids.split(',').filter(validId)])];
      const {people} = await annualStep(signal, step => annualRequest({action: 'annual_people', eventId, entryId,
        subjectId, subjects}, auth, step)) as {people: Snapshot[]};
      if (!Array.isArray(people) || people.length !== subjects.length || people.some((person, i) =>
        person.subjectId !== subjects[i] || !person.name?.trim() || (i === 0 ? person.kind !== 'self' : person.kind === 'self'))) throw Error();
      if (!signal.aborted) {
        setPeople(people.map(({subjectId, name, kind, passportMissing, passportStatus, canSupplementPhoto, supplementPassportVersion,
          passportUntil, pendingPhotoVersion, sourcePhotoVersion, photoSupplementBlockedReason}) => ({subjectId, name, kind, passportMissing,
          passportStatus, canSupplementPhoto, supplementPassportVersion, passportUntil, pendingPhotoVersion, sourcePhotoVersion, photoSupplementBlockedReason})));
        fail(false);
        setResolved(scope);
        setNeedsProof(false);
      }
    }
    void read().catch(() => {
      if (!signal.aborted) { setPeople([]); fail(true); setResolved(scope); setNeedsProof(false); }
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [auth, eventId, entryId, ids, attempt, masked]);
  function reload(saved = false) { setSaved(saved); setLoading(true); retry(n => n + 1); }
  if (!current) {
    if (resolved) {
      setResolved(undefined);
      setSaved(false);
    }
    return null;
  }
  return <div hidden={masked || needsProof} className="space-y-3">
    {saved && <p role="status">{failed ? t.basicSavedReload : loading ? t.loading : t.originalEntry}</p>}
    {failed && <p role="status">{t.passportUnavailable} <Button variant="ghost" onPress={() => reload(saved)}>{t.retry}</Button></p>}
    {people.filter(person => person.passportMissing?.includes('passportPhoto') || person.canSupplementPhoto).map(person =>
      <LegacyPhotoRow key={person.subjectId} person={person} locale={locale} labels={t} auth={auth} eventId={eventId}
        entryId={entryId} loading={loading || needsProof} reload={reload} />)}
  </div>;
}

function LegacyPhotoRow({person, locale, labels: t, auth, eventId, entryId, loading, reload}:
  Omit<Props, 'dependents'> & {person: Snapshot; loading: boolean; reload: (saved?: boolean) => void}) {
  const closed = useStayDeadline(person.passportUntil) || person.passportStatus === 'overdue';
  const label = person.passportStatus === 'unverified' ? t.passportUnavailable :
    onlyPassportPhotoMissing(person.passportMissing) || (!person.passportMissing?.length && person.canSupplementPhoto)
      ? t.passportPhotoPending : t.passportPending;
  const [stale, setStale] = useState<'notice' | 'focus'>();
  const version = person.supplementPassportVersion;
  return <section className="reg-card grid gap-3 p-4" data-sentry-block>
    <h3 className="font-semibold">{person.name} · {closed ? t.passportOverdue + ' · ' : ''}{label}</h3>
    <SectionDeadline labels={t} locale={locale} until={person.passportUntil} label={t.due} closedLabel={t.passportClosed} />
    {person.canSupplementPhoto && validId(version) && !closed ?
      <SupplementPhoto key={[version, person.pendingPhotoVersion, person.sourcePhotoVersion].join('/')} locale={locale} t={t}
        auth={auth} eventId={eventId} entryId={entryId} subjectId={person.subjectId} subjectLabel={person.name}
        refresh={reload} reloading={loading} hidden={loading} stale={stale} setStale={setStale} passportVersion={version}
        pendingPhotoVersion={person.pendingPhotoVersion} sourcePhotoVersion={person.sourcePhotoVersion} /> :
      <p className="text-sm text-muted">{photoSupplementReason(t, person.photoSupplementBlockedReason, closed)}</p>}
  </section>;
}
