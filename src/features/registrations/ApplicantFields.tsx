import {NameFields} from './NameFields';
import {RegistrationPhone} from './RegistrationPhone';
import {RegistrationDate, RegistrationGender} from './RegistrationControls';
import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {Input} from '@hallelujahhomechurch/ui';
import type {Editable} from './annual';
import type {Labels} from './PassportFields';
import {validRegistrationName} from './registrationName';

const label = 'grid min-w-0 content-start gap-1.5 text-sm font-semibold text-muted';
const profileKeys = ['familyName', 'givenName', 'mobile', 'gender', 'birthDate'] as const;
export function asInput(profile: Editable): Editable {
  return {...profile};
}
export function asProfile(fields: Editable): Editable {
  if (fields.registrationName !== undefined) return {...fields,
    registrationName:validRegistrationName(fields.registrationName) ? fields.registrationName.trim() : fields.registrationName};
  return {...fields, ...(fields.singleName !== undefined ? {singleName: fields.singleName.trim()} : {}), familyName: fields.familyName.trim(), givenName: fields.givenName.trim()};
}
export const changed = (source: Editable, edited: Editable) =>
  source.registrationName !== undefined
    ? source.mobile !== edited.mobile || source.gender !== edited.gender || source.birthDate !== edited.birthDate
    : source.singleName !== edited.singleName || profileKeys.some((key) => edited[key] !== source[key]);
export const validMobile = (mobile: string) => /^\+[1-9]\d{1,14}$/.test(mobile);
export function firstApplicantIssue(profile: Editable, t: Labels) {
  if (profile.registrationName !== undefined) {
    if (!validRegistrationName(profile.registrationName)) return t.profileFields.name;
  } else if (profile.singleName !== undefined) {
    if (!profile.singleName.trim() || profile.familyName || profile.givenName) return t.singleName;
  } else {
    if (!profile.familyName.trim()) return t.familyName;
    if (!profile.givenName.trim()) return t.givenName;
  }
  if (!validMobile(profile.mobile)) return t.profileFields.phone;
  if (!profile.birthDate) return t.profileFields.birthday;
  if (!profile.gender) return t.profileFields.gender;
}
type Props = {
  signupDeadline?: React.ReactNode;
  singleNameEnabled?: boolean;
  originalGender?: string;
  originalFullName?: string;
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
  singleNameEnabled,
  originalGender,
  originalFullName,
  identityLocked,
  eventOnly,
  disabled,
  verifiedEmail,
  labels: t,
  value,
  change,
}: Props) {
  const set = (key: (typeof profileKeys)[number], text: string) => change({...value, [key]: text});
  return (
    <fieldset className="grid min-w-0 grid-cols-2 items-start gap-3 sm:gap-4">
      <legend className={eventOnly ? 'sr-only' : 'pb-3 text-lg font-bold'}>{eventOnly ? t.basicTitle : t.applicant}</legend>
      {signupDeadline && <div className="col-span-full">{signupDeadline}</div>}
      {value.registrationName === undefined && originalFullName && (
        <div className="col-span-full">
          <p className="font-semibold">{t.profileFields.name} · {originalFullName}</p>
          {!identityLocked && !disabled && value.singleName === undefined && (
            <p className="text-sm text-muted">{t.legacyFullName}</p>
          )}
        </div>
      )}
      {(value.registrationName !== undefined || !originalFullName || (!identityLocked && !disabled)) && (
        <NameFields labels={t} value={value} enabled={singleNameEnabled} legacy={!!originalFullName}
          disabled={disabled || identityLocked} change={name => change(name.registrationName !== undefined ? {...value, ...name} : {...value,
            familyName: name.familyName ?? '', givenName: name.givenName ?? '', singleName: name.singleName})} />
      )}
      {!eventOnly && value.registrationName !== undefined && <p className="col-span-full text-sm text-muted">{t.familyAdd.eventName}</p>}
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
