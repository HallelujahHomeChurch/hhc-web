import {asInput, asProfile, firstApplicantIssue, validMobile} from './ApplicantFields';
import type {Editable} from './annual';
import type {Labels} from './PassportFields';
import type {Snapshot} from './participantChanges';

export function originalFields(source: Snapshot) {
  if (!source.basic) return;
  const fields = asInput({...source.basic, email: source.registrationEmail ?? ''});
  if (fields.singleName || (fields.familyName.trim() && fields.givenName.trim())) return fields;
  // A single legacy name is not evidence about its individual components.
  return {...fields, familyName: '', givenName: ''};
}

// A contact correction never supplies names from a split or normalized legacy label.
export function basicChange(source: Snapshot, value: Editable, rawNeeds: string) {
  const original = originalFields(source);
  if (!original || !source.basic) return;
  const before = asProfile(original);
  const after = asProfile(value);
  const {familyName, givenName, mobile, gender, birthDate} = after;
  const needs = rawNeeds.trim();
  if (after.singleName !== before.singleName || familyName !== before.familyName || givenName !== before.givenName ||
      gender !== before.gender || birthDate !== before.birthDate) {
    const name = after.singleName !== undefined || before.singleName !== undefined
      ? {singleName: after.singleName ?? ''} : {};
    return {basic: {...name, familyName, givenName, mobile, gender, birthDate, needs}};
  }
  const basic = {
    ...(mobile !== before.mobile ? {mobile} : {}),
    ...(needs !== source.basic.needs.trim() ? {needs} : {}),
  };
  if (Object.keys(basic).length) return {contactOnly: true as const, basic};
}

export function basicIssue(change: NonNullable<ReturnType<typeof basicChange>>, labels: Labels) {
  if (!change.contactOnly) {
    const basic = change.basic;
    return firstApplicantIssue({...basic, singleName: basic.singleName || undefined, email: ''}, labels);
  }
  if (change.basic.mobile !== undefined && !validMobile(change.basic.mobile)) return labels.profileFields.phone;
}
