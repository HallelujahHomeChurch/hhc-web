import {useCheckField} from './RegistrationFeedback';
import type {Locale} from '@/i18n/locales';
import {SectionDeadline} from './SectionDeadline';
import {useEffect, useRef, useState} from 'react';
import {Button} from '@hallelujahhomechurch/ui';
import {Check, Loader2} from 'lucide-react';
import {BasicDetails} from './BasicDetails';
import {basicChange, basicIssue, originalFields} from './basicChange';
import {useEditor} from './RegistrationField';
import {useStayDeadline} from './stayDeadline';
import {annualRequest} from './annualTransport';
import {self, validId, type Auth, type Editable} from './annual';
import {eventSnapshot, type Snapshot} from './participantChanges';
import type {Labels} from './PassportFields';

type Props = {locale: Locale; auth: Auth; eventId: string; entryId: string; labels: Labels};
type Current = {source: Snapshot; basic: Editable; needs: string};

// Older receipts have no per-person Operations projection. Ask Account for
// the original applicant only, without inventing a participant or mandate.
export function LegacyBasic({locale, auth, eventId, entryId, labels: t}: Props) {
  const checkField = useCheckField();
  const form = useRef<HTMLElement>(null);
  const [current, set] = useState<Current>();
  const [editing, edit] = useState(false);
  const [busy, loading] = useState(false);
  const [notice, report] = useState('');
  const [issue, invalid] = useState('');
  const pending = useRef<AbortController | null>(null);
  const closed = useStayDeadline(current?.source.basicUntil);
  const allowed = validId(current?.source.basicVersion) && !closed;
  const correction = current && basicChange(current.source, current.basic, current.needs);
  function close() {
    set(undefined);
    edit(false);
    invalid('');
    report('');
  }
  const editor = useEditor(editing || busy, busy, t.party.discard, close, !!correction);
  useEffect(() => () => pending.current?.abort(), []);
  async function request(save: boolean) {
    if (pending.current || document.hidden || (!save && !editor.start())) return;
    if (save) {
      if (!allowed || !editing || !correction) return;
      const field = basicIssue(correction, t, current?.source.basic?.registrationName);
      if (field) {
        checkField(form.current?.querySelector('[data-registration-invalid=true]'));
        return invalid(field + ' · ' + t.invalidBasic);
      }
    }
    const controller = new AbortController();
    pending.current = controller;
    const {signal} = controller;
    loading(true);
    invalid('');
    report('');
    let saved = false;
    try {
      const subjectId = await self(auth, signal);
      if (signal.aborted || document.hidden) throw Error();
      if (save && current && correction) {
        if (subjectId !== current.source.subjectId) throw Error();
        const result = await annualRequest({
          action: 'annual_basic_update', eventId, entryId, subjectId, participantId: subjectId,
          basicVersion: current.source.basicVersion, ...correction,
        }, auth, signal) as {saved: boolean};
        if (!result.saved) throw Error();
        saved = true;
      }
      if (signal.aborted || document.hidden) throw Error();
      const {people} = await annualRequest({
        action: 'annual_people', eventId, entryId, subjectId, subjects: [subjectId],
      }, auth, signal) as {people: Snapshot[]};
      if (signal.aborted || document.hidden) throw Error();
      const person = people?.[0];
      if (people?.length !== 1 || person?.subjectId !== subjectId || person.kind !== 'self' || !person.basic)
        throw Error();
      const basic = originalFields(person);
      if (!basic) throw Error();
      set({source: eventSnapshot(person), basic, needs: person.basic.needs});
      edit(!save && validId(person.basicVersion) && (!person.basicUntil || Date.parse(person.basicUntil) > Date.now()));
      if (saved) report(t.originalEntry);
    } catch (error) {
      if (signal.aborted) return;
      const status = (error as {status?: number})?.status;
      if (save && !saved && status === 400) return invalid(t.invalidBasic);
      edit(false);
      set(undefined);
      invalid(saved ? t.basicSavedReload : status === 403 ? t.basicRestricted :
        status === 412 ? t.party.reconnect : save ? t.partialSave : t.basicUnavailable);
    } finally {
      if (!signal.aborted) {
        pending.current = null;
        loading(false);
      }
    }
  }
  return (
    <section ref={form} data-participant-form className={current ? 'reg-card space-y-3 p-4 sm:p-5' : 'space-y-3'}>
      {notice && (
        <p role="status" className="reg-pill reg-pill--success w-fit">
          <Check size={13} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}
      {issue && <p role="alert" className="reg-callout reg-callout--danger">{issue}</p>}
      {!current ? (
        <Button variant="outline" isDisabled={busy} onPress={() => void request(false)}>
          {busy ? t.loading : issue ? t.retry + ' · ' + t.basicTitle : t.editBasic}
        </Button>
      ) : (
        <>
          <h3 className="text-lg font-bold">{t.basicTitle}</h3>
          {allowed && !current.source.identityLocked && (
            <SectionDeadline labels={t} locale={locale} until={current.source.basicUntil} />
          )}
          <BasicDetails labels={t} person={current.source} basic={current.basic} needs={current.needs}
            editing={editing} disabled={busy} allowed={allowed} closed={closed}
            onEdit={() => void request(false)} change={(patch) => set({...current, ...patch})}/>
          {!editing && !allowed && !closed && (
            <Button variant="outline" isDisabled={busy} onPress={() => void request(false)}>{t.retry}</Button>
          )}
          {editing && (
            <div className="reg-action-pair">
              <Button variant="outline" isDisabled={busy} onPress={editor.back}>{t.cancelEdit}</Button>
              <Button isDisabled={!allowed || !correction || busy} onPress={() => void request(true)}>
                {busy ? (
                  <>
                    <Loader2 size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    {t.savingChanges}
                  </>
                ) : (
                  t.saveChanges
                )}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
