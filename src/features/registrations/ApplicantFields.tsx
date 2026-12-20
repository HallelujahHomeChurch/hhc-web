import {accountSiteUrlForBrowser} from '@/lib/account-origin';
import {BadgeCheck} from 'lucide-react';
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
type Props = {verifiedEmail: boolean; labels: Labels; value: Editable; change: (value: Editable) => void};
export function ApplicantFields({verifiedEmail, labels: t, value, change}: Props) {
  const set = (key: (typeof profileKeys)[number], text: string) => change({...value, [key]: text});
  return (
    <fieldset className="grid min-w-0 grid-cols-1 min-[375px]:grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-6 sm:gap-4">
      <legend className="pb-3 text-lg font-bold">{t.applicant}</legend>
      {(['familyName', 'givenName'] as const).map((key) => (
        <label className={label + ' sm:col-span-2'} key={key}>
          {t[key]}
          <input
            className={control}
            required
            maxLength={128}
            aria-invalid={!value[key].trim()}
            autoComplete={key === 'familyName' ? 'family-name' : 'given-name'}
            value={value[key]}
            onChange={(e) => set(key, e.target.value)}
          />
        </label>
      ))}
      <label className={label + ' col-span-full sm:col-span-2'}>
        {t.profileFields.phone}
        <input
          className={control}
          type="tel"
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
      <label className={label + ' col-span-full sm:col-span-3'}>
        {t.profileFields.birthday}
        <input
          className={control + ' appearance-none'}
          type="date"
          required
          autoComplete="bday"
          value={value.birthDate}
          onChange={(e) => set('birthDate', e.target.value)}
        />
      </label>
      <label className={label + ' col-span-full sm:col-span-3'}>
        {t.profileFields.gender}
        <select
          className={control}
          required
          value={value.gender}
          onChange={(e) => set('gender', e.target.value)}
        >
          <option value="" disabled>
            {t.chooseGender}
          </option>
          <option value="male">{t.male}</option>
          <option value="female">{t.female}</option>
          <option value="other">{t.other}</option>
          <option value="prefer_not_to_say">{t.undisclosed}</option>
        </select>
      </label>
      <div className="col-span-full flex min-w-0 items-center gap-2 text-sm text-muted">
        {verifiedEmail ? (
          <>
            <BadgeCheck className="size-4 shrink-0" aria-label={t.profileFields.email} />
            <bdi className="break-all">{value.email}</bdi>
          </>
        ) : (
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
        )}
      </div>
    </fieldset>
  );
}
