import {Button} from '@hallelujahhomechurch/ui';
import {ApplicantFields} from './ApplicantFields';
import {NeedsField} from './ParticipantForm';
import type {Labels} from './PassportFields';
import {validBirthday, type Editable} from './annual';
import {adult} from './GuestPolicy';
import type {Snapshot} from './participantChanges';

type Props = {
  labels: Labels;
  person: Snapshot;
  editing: boolean;
  disabled: boolean;
  allowed: boolean;
  closed: boolean;
  delegated?: boolean;
  onEdit: () => void;
  basic: Editable;
  needs: string;
  change: (patch: {basic?: Editable; needs?: string}) => void;
};

export function BasicDetails({
  labels: t, person, editing, disabled, allowed, closed, delegated, onEdit, basic, needs, change,
}: Props) {
  const readOnly = !editing || disabled || !allowed;
  const reason = person.identityLockReason;
  const lock = reason === 'downloaded' ? t.basicDownloaded : reason === 'booked' ? t.basicBooked : t.ticketLocked;
  return (
    <div className="space-y-3">
      {allowed && !editing && (
        <Button variant="soft" aria-label={t.editBasic + ' · ' + person.name} onPress={onEdit}>
          {t.editBasic}
        </Button>
      )}
      {!allowed ? (
        <p className="text-sm text-muted">{delegated ? t.basicRestricted : closed ? t.expiredBasic : t.basicUnavailable}</p>
      ) : person.identityLocked ? (
        <p className="rounded-xl bg-primary-soft p-3 text-sm">{lock} {t.contactOnly}</p>
      ) : null}
      <ApplicantFields
        labels={t} eventOnly originalName={person.basic?.registrationName} originalGender={person.basic?.gender}
        verifiedEmail={!!basic.email} value={basic} disabled={readOnly}
        identityLocked={person.identityLocked} change={(basic) => change({basic})}
      />
      {(person.careReview || (editing && (person.kind === 'child' || person.kind === 'elder') && validBirthday(basic.birthDate) && validBirthday(person.basic?.birthDate) &&
        basic.birthDate !== person.basic.birthDate && adult(basic.birthDate) !== adult(person.basic.birthDate))) &&
        <p role="status" className="text-sm text-muted">{t.careReview}</p>}
      {!basic.email && <p className="text-sm text-muted">{t.noContactEmail}</p>}
      {person.registrationContactSource && (
        <p className="text-sm text-muted">
          {person.registrationContactSource === 'applicant' ? t.applicantSource : t.participantSource}
        </p>
      )}
      <NeedsField labels={t} needs={{name: person.name, disabled: readOnly, value: needs, change: (needs) => change({needs})}}/>
    </div>
  );
}
