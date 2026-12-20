import {RegistrationDate, RegistrationGender} from './RegistrationControls';
import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {Input} from '@hallelujahhomechurch/ui';
import type {Editable} from './annual';
import type {Labels} from './PassportFields';

const control =
  'block h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base font-normal text-ink focus:border-primary focus:outline-2 focus:outline-primary/30';
const label = 'grid min-w-0 content-start gap-1 text-sm font-semibold text-muted';
const profileKeys = ['familyName', 'givenName', 'mobile', 'gender', 'birthDate'] as const;
export function asInput(profile: Editable): Editable {
  return {...profile, mobile: profile.mobile.replace(/^\+886(9\d{8})$/, '0$1')};
}
export function asProfile(fields: Editable): Editable {
  const mobile = asProfileMobile(fields.mobile);
  return {...fields, mobile, familyName: fields.familyName.trim(), givenName: fields.givenName.trim()};
}
export const changed = (source: Editable, edited: Editable) =>
  profileKeys.some((key) => edited[key] !== source[key]);
export const validMobile = (mobile: string) => /^\+[1-9]\d{1,14}$/.test(asProfileMobile(mobile));
export function firstApplicantIssue(profile: Editable, t: Labels) {
  if (!profile.familyName.trim()) return t.familyName;
  if (!profile.givenName.trim()) return t.givenName;
  if (!validMobile(profile.mobile)) return t.profileFields.phone;
  if (!profile.birthDate) return t.profileFields.birthday;
  if (!profile.gender) return t.profileFields.gender;
}
export function asProfileMobile(mobile: string) {
  return mobile
    .normalize('NFKC')
    .replace(/[\s()-]/g, '')
    .replace(/^09(\d{8})$/, '+8869$1');
}
type Props = {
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
    <fieldset className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4">
      <legend className="pb-3 text-lg font-bold">{eventOnly ? t.basicTitle : t.applicant}</legend>
      {originalFullName && (
        <div className="col-span-full">
          <p className="font-semibold">{t.profileFields.name} · {originalFullName}</p>
          <p className="text-sm text-muted">{identityLocked ? t.legacyLockedName : t.legacyFullName}</p>
        </div>
      )}
      {(!originalFullName || (!identityLocked && !disabled)) && (['familyName', 'givenName'] as const).map((key) => (
        <label className={label} key={key}>
          {t[key]}
          <Input
            className={control}
            required
            disabled={disabled || identityLocked}
            maxLength={128}
            aria-invalid={!value[key].trim()}
            autoComplete={key === 'familyName' ? 'family-name' : 'given-name'}
            value={value[key]}
            onChange={(e) => set(key, e.target.value)}
          />
        </label>
      ))}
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
      <label className={label + ' col-span-full'}>
        {t.profileFields.phone}
        <Input
          className={control}
          type="tel"
          disabled={disabled}
          autoComplete="tel"
          required
          maxLength={24}
          aria-invalid={!validMobile(value.mobile)}
          placeholder="09xx xxx xxx"
          value={value.mobile}
          onChange={(e) => {
            e.currentTarget.setCustomValidity(validMobile(e.target.value) ? '' : t.invalidMobile);
            set('mobile', e.target.value);
          }}
        />
      </label>
      {verifiedEmail ? (
        <label className={label + ' col-span-full'}>
          {eventOnly ? t.party.contact : t.profileFields.email}
          <Input className={control} type="email" disabled value={value.email} readOnly />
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
