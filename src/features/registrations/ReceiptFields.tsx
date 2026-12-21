import {ApplicantFields} from './ApplicantFields';
import {RegistrationPhone} from './RegistrationPhone';
import type {Snapshot} from './participantChanges';
import type {Editable} from './annual';
import type {Labels} from './PassportFields';

export function Value({label, value}: {label: string; value?: string}) {
  return (
    <dl className="grid grid-cols-[minmax(5rem,30%)_1fr] gap-3 wrap-anywhere">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 whitespace-pre-wrap">{value || '—'}</dd>
    </dl>
  );
}

export function ReceiptBasic({
  person,
  labels: t,
  value,
  editing,
  change,
}: {
  person: Snapshot;
  labels: Labels;
  value: Editable;
  editing: boolean;
  change: (value: Editable) => void;
}) {
  const {gender, birthDate, mobile, email} = value;
  const legacy = !value.singleName && (!value.familyName || !value.givenName);
  const genders: Record<string, string> = {
    male: t.male,
    female: t.female,
    other: t.otherGender,
    prefer_not_to_say: t.privateGender,
  };
  return (
    <>
      {editing && !person.identityLocked ? (
        <ApplicantFields
          labels={t}
          singleNameEnabled={person.singleNameEnabled}
          eventOnly
          originalGender={person.basic?.gender}
          originalFullName={legacy ? person.name : undefined}
          verifiedEmail={!!email}
          value={value}
          change={change}
        />
      ) : (
        <>
          <Value label={t.profileFields.name} value={person.name} />
          {legacy && !editing && <p className="text-sm text-muted">{t.legacyLockedName}</p>}
          <Value label={t.profileFields.birthday} value={birthDate} />
          <Value label={t.profileFields.gender} value={genders[gender]} />
          {editing ? (
            <RegistrationPhone
              labels={t}
              value={mobile}
              draft={value.mobileDraft}
              change={(mobileDraft, mobile) => change({...value, mobileDraft, mobile})}
            />
          ) : (
            <Value label={t.profileFields.phone} value={mobile} />
          )}
          {email && <Value label={t.party.contact} value={email} />}
        </>
      )}
      {!email && <p className="text-sm text-muted">{t.noContactEmail}</p>}
      {!editing && person.registrationContactSource && (
        <p className="text-sm text-muted">
          {person.registrationContactSource === 'applicant' ? t.applicantSource : t.participantSource}
        </p>
      )}
    </>
  );
}
