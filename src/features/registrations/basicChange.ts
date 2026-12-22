import {asInput, asProfile, firstApplicantIssue, validMobile} from './ApplicantFields';
import type {Editable} from './annual';
import type {Labels} from './PassportFields';
import type {Snapshot} from './participantChanges';

export function originalFields(source: Snapshot) {
  if (typeof source.basic?.registrationName !== 'string') return;
  return asInput({...source.basic, email: source.registrationEmail ?? ''});
}

// A contact correction never supplies names from a split or normalized legacy label.
export function basicChange(source: Snapshot, value: Editable, rawNeeds: string) {
  const original = originalFields(source);
  if (!original || !source.basic) return;
  const before = asProfile(original);
  const after = asProfile(value);
  const {registrationName, mobile, gender, birthDate} = after;
  const needs = rawNeeds.trim();
  if (registrationName !== before.registrationName || gender !== before.gender || birthDate !== before.birthDate)
    return {basic: {registrationName, mobile, gender, birthDate, needs}};
  const basic = {
    ...(mobile !== before.mobile ? {mobile} : {}),
    ...(needs !== source.basic.needs.trim() ? {needs} : {}),
  };
  if (Object.keys(basic).length) return {contactOnly: true as const, basic};
}

export function basicIssue(change: NonNullable<ReturnType<typeof basicChange>>, labels: Labels, original?: string) {
  if (!change.contactOnly) return firstApplicantIssue({...change.basic, email: ''}, labels, original);
  if (change.basic.mobile !== undefined && !validMobile(change.basic.mobile)) return labels.profileFields.phone;
}
