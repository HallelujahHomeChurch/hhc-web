import {ApplicantFields} from './ApplicantFields';
import {RegistrationPhone} from './RegistrationPhone';
import type {Snapshot} from './participantChanges';
import {validBirthday, type Editable} from './annual';
import {adult} from './GuestPolicy';
import type {Labels} from './PassportFields';

export function Value({label, value}: {label: string; value?: string}) {
  return (
    <dl className="grid grid-cols-[minmax(5.5rem,32%)_1fr] items-baseline gap-x-3 gap-y-1 border-b border-line/60 py-1.5 last:border-b-0 wrap-anywhere">
      <dt className="text-xs font-semibold text-muted sm:text-sm">{label}</dt>
      <dd className="min-w-0 whitespace-pre-wrap text-sm font-medium text-ink">{value || '—'}</dd>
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
          eventOnly
          originalName={person.basic?.registrationName} originalGender={person.basic?.gender}
          verifiedEmail={!!email}
          value={value}
          change={change}
        />
      ) : (
        <>
          <Value label={t.profileFields.name} value={person.name} />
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
      {(person.careReview || (editing && (person.kind === 'child' || person.kind === 'elder') && validBirthday(value.birthDate) && validBirthday(person.basic?.birthDate) &&
        value.birthDate !== person.basic.birthDate && adult(value.birthDate) !== adult(person.basic.birthDate))) &&
        <p role="status" className="text-sm text-muted">{t.careReview}</p>}
      {!email && <p className="text-sm text-muted">{t.noContactEmail}</p>}
      {!editing && person.registrationContactSource && (
        <p className="text-sm text-muted">
          {person.registrationContactSource === 'applicant' ? t.applicantSource : t.participantSource}
        </p>
      )}
    </>
  );
}
