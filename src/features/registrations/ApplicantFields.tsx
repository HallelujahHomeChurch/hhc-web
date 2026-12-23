import {NameFields} from './NameFields';
import {RegistrationPhone} from './RegistrationPhone';
import {RegistrationDate, RegistrationGender} from './RegistrationControls';
import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {Input} from '@hallelujahhomechurch/ui';
import {profileFields, type Editable} from './annual';
import type {Labels} from './PassportFields';
import {validRegistrationName} from './registrationName';

const label = 'grid min-w-0 content-start gap-1.5 text-sm font-semibold text-muted';
export function asInput({registrationName, mobile, gender, birthDate, email, mobileDraft}: Editable): Editable {
  return {registrationName, mobile, gender, birthDate, email, mobileDraft};
}
export function asProfile(fields: Editable): Editable {
  return {...fields, registrationName: validRegistrationName(fields.registrationName)
    ? fields.registrationName.trim() : fields.registrationName};
}
export const changed = (source: Editable, edited: Editable) =>
  profileFields.some(key => edited[key] !== source[key]);
export const validMobile = (mobile: string) => /^\+[1-9]\d{1,14}$/.test(mobile);
export function firstApplicantIssue(profile: Editable, t: Labels, original?: string) {
  if (!validRegistrationName(profile.registrationName, original)) return t.profileFields.name;
  if (!validMobile(profile.mobile)) return t.profileFields.phone;
  if (!profile.birthDate) return t.profileFields.birthday;
  if (!profile.gender) return t.profileFields.gender;
}
type Props = {
  signupDeadline?: React.ReactNode;
  originalGender?: string;
  originalName?: string;
  identityLocked?: boolean;
  eventOnly?: boolean;
  disabled?: boolean;
  verifiedEmail: boolean;
  labels: Labels;
  value: Editable;
  change: (value: Editable) => void;
};
export function ApplicantFields({
  signupDeadline,
  originalGender,
  originalName,
  identityLocked,
  eventOnly,
  disabled,
  verifiedEmail,
  labels: t,
  value,
  change,
}: Props) {
  const set = (key: (typeof profileFields)[number], text: string) => change({...value, [key]: text});
  return (
    <fieldset className="grid min-w-0 grid-cols-2 items-start gap-3 sm:gap-4">
      <legend className={eventOnly ? 'sr-only' : 'pb-3 text-lg font-bold'}>{eventOnly ? t.basicTitle : t.applicant}</legend>
      {signupDeadline && <div className="col-span-full">{signupDeadline}</div>}
      <NameFields labels={t} original={originalName} value={value.registrationName} disabled={disabled || identityLocked}
        change={registrationName => change({...value, registrationName})} />
      {!eventOnly && <p className="col-span-full text-sm text-muted">{t.familyAdd.eventName}</p>}
      <div className="col-span-full min-w-0 min-[390px]:col-span-1">
        <RegistrationDate
          labels={t}
          label={t.profileFields.birthday}
          value={value.birthDate}
          disabled={disabled || identityLocked}
          onChange={(date) => set('birthDate', date)}
        />
      </div>
      <div className="col-span-full min-w-0 min-[390px]:col-span-1">
        <RegistrationGender
          labels={t}
          original={originalGender}
          value={value.gender}
          disabled={disabled || identityLocked}
          onChange={(id) => set('gender', id)}
        />
      </div>
      <div className="col-span-full">
        <RegistrationPhone labels={t} value={value.mobile} draft={value.mobileDraft} disabled={disabled}
          change={(mobileDraft, mobile) => change({...value, mobileDraft, mobile})} />
      </div>
      {verifiedEmail ? (
        <label className={label + ' col-span-full'}>
          {eventOnly ? t.party.contact : t.profileFields.email}
          <Input type="email" disabled value={value.email} readOnly />
        </label>
      ) : (
        !eventOnly && (
          <span role="alert">
            <a
              className="text-primary underline"
              href={accountSiteUrlForBrowser() + '/profile'}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t.missingEmail}
            </a>
          </span>
        )
      )}
    </fieldset>
  );
}
