import {useEffect, useRef, useState} from 'react';
import {ApplicantFields, asInput, asProfile, firstApplicantIssue} from './ApplicantFields';
import {type Auth, type Editable, self} from './annual';
import {annualRequest} from './annualTransport';
import {RegistrationField, useEditor} from './RegistrationField';
import type {Labels} from './PassportFields';

type Basic = Omit<Editable, 'email'> & {needs: string};
export type BasicRecord = {
  basic?: Basic;
  basicVersion?: string;
  basicUpdated?: string;
  basicUntil?: string;
  identityLocked?: boolean;
};
export function RegistrationBasic({
  person,
  auth,
  labels: t,
  eventId,
  entryId,
  editing,
  reload,
  locale,
}: {
  person: BasicRecord & {subjectId: string; name: string};
  auth: Auth;
  labels: Labels;
  eventId: string;
  entryId: string;
  editing: boolean;
  reload: (saved: boolean) => void;
  locale: string;
}) {
  const [draft, setDraft] = useState<Basic>();
  // A background refresh must never authorize an old draft against a newer receipt.
  const [draftVersion, setDraftVersion] = useState<string>();
  const stale = !!draft && (!person.basicVersion || person.basicVersion !== draftVersion);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const editor = useEditor(!!draft, busy, t.party.discard, () => {
    setDraft(undefined);
    setError('');
  });
  const b = person.basic;
  if (!b) return null;
  const format = (v: string) => new Date(v).toLocaleString(locale, {timeZone: 'Asia/Taipei', hour12: false});
  async function save() {
    if (!draft || stale || !draftVersion || request.current || document.hidden) return;
    const {familyName, givenName, mobile, birthDate, gender} = asProfile({...draft, email: ''});
    const issue = firstApplicantIssue({...draft, email: ''}, t);
    if (issue) {
      setError(issue + ' · ' + t.invalidBasic);
      return;
    }
    const controller = new AbortController();
    const {signal} = controller;
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = (await annualRequest(
        {
          action: 'annual_basic_update',
          eventId,
          entryId,
          subjectId: await self(auth, signal),
          participantId: person.subjectId,
          basicVersion: draftVersion,
          basic: {familyName, givenName, mobile, birthDate, gender, needs: draft.needs.trim()},
        },
        auth,
        signal,
      )) as {saved: boolean};
      if (!result.saved) throw Error();
      if (!signal.aborted) {
        setDraft(undefined);
        reload(true);
      }
    } catch (e) {
      if (!signal.aborted)
        setError((e as {status?: number}).status === 400 ? t.invalidBasic : t.party.reconnect);
    } finally {
      request.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="space-y-2">
      {!draft ? (
        <>
          <RegistrationField
            label={t.basicTitle}
            name={person.name}
            action={t.party.edit}
            trigger={editor.trigger}
            open={
              editing && person.basicVersion
                ? () => {
                    if (editor.start()) {
                      setDraftVersion(person.basicVersion);
                      setDraft({...asInput({...b, email: ''}), needs: b.needs});
                    }
                  }
                : undefined
            }
          >
            {b.familyName} {b.givenName}
          </RegistrationField>
          <RegistrationField label={t.profileFields.phone}>{b.mobile}</RegistrationField>
          <RegistrationField label={t.profileFields.birthday}>{b.birthDate}</RegistrationField>
          <RegistrationField label={t.profileFields.gender}>
            {b.gender === 'male' ? t.male : b.gender === 'female' ? t.female : t.unspecified}
          </RegistrationField>
          <RegistrationField label={t.party.needs}>
            <span className="whitespace-pre-wrap">{b.needs || '—'}</span>
          </RegistrationField>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          onChangeCapture={editor.change}
        >
          <fieldset disabled={busy} className="space-y-3 min-w-0">
            <ApplicantFields
              eventOnly
              identityLocked={person.identityLocked}
              labels={t}
              verifiedEmail={false}
              value={{...draft, email: ''}}
              change={(v) => setDraft({...v, needs: draft.needs})}
            />
            <label className="block">
              {t.party.needs}
              <textarea
                className="block w-full rounded-xl border border-line bg-paper p-2"
                maxLength={500}
                value={draft.needs}
                onChange={(e) => setDraft({...draft, needs: e.target.value})}
              />
            </label>
            <p className="text-sm text-muted">{t.savedOnly}</p>
            {(stale || error) && (
              <p role="alert">
                {stale ? t.party.reconnect : error}{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    if (editor.back()) reload(false);
                  }}
                >
                  {t.retry}
                </button>
              </p>
            )}
            <div className="sticky bottom-0 flex justify-end gap-3 bg-paper py-2">
              <button type="button" onClick={editor.back} className="min-h-11 px-3">
                {t.cancelEdit}
              </button>
              <button disabled={stale} className="disabled:opacity-50 min-h-11 rounded-full bg-primary-solid text-primary-foreground px-4">
                {busy ? t.loading : t.saveChanges}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      <div className="text-sm text-muted">
        {person.basicUpdated && (
          <p>
            {t.updatedAt} · {format(person.basicUpdated)}
          </p>
        )}
        {person.basicVersion && person.basicUntil ? (
          <p>
            {t.party.editUntil} · {format(person.basicUntil)} (UTC+8)
          </p>
        ) : (
          <p>{t.expiredBasic}</p>
        )}
        {person.identityLocked && <p>{t.ticketLocked}</p>}
      </div>
    </section>
  );
}
