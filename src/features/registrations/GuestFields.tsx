import {asProfileMobile} from './ApplicantFields';
import type {Labels} from './PassportFields';
import {person, type Person} from './annual';

export const newGuest = (): Person => ({
  ...person({
    kind: 'child',
    subjectId: crypto.randomUUID(),
    name: '',
    basicVersion: '',
    additionalVersion: '',
  }),
  local: true,
});
export const guestName = (p: Person) =>
  p.profile.name || [p.guest?.familyName, p.guest?.givenName].filter(Boolean).join(' ');
const control = 'block h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base text-ink';
export function GuestFields({
  value: p,
  change,
  labels: t,
}: {
  value: Person;
  change: (patch: Partial<Person>) => void;
  labels: Labels;
}) {
  const missing = p.profile.missingFields;
  const set = (field: string, value: string) => change({guest: {...p.guest, [field]: value}});
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 text-sm text-muted">
      {p.local && (
        <label className="col-span-full">
          {t.party.guest}
          <select
            className={control}
            value={p.profile.kind}
            onChange={(e) =>
              change({profile: {...p.profile, kind: e.target.value === 'elder' ? 'elder' : 'child'}})
            }
          >
            <option value="child">{t.party.child}</option>
            <option value="elder">{t.party.elder}</option>
          </select>
        </label>
      )}
      {(p.local || missing?.includes('name')) &&
        (['familyName', 'givenName'] as const).map((k) => (
          <label key={k}>
            {t[k]}
            <input
              required
              autoComplete="off"
              maxLength={128}
              className={control}
              value={p.guest?.[k] ?? ''}
              onChange={(e) => set(k, e.target.value)}
            />
          </label>
        ))}
      {(p.local || missing?.includes('birthday')) && (
        <label>
          {t.profileFields.birthday}
          <input
            className={control + ' appearance-none'}
            required
            type="date"
            autoComplete="off"
            value={p.guest?.birthDate ?? ''}
            onChange={(e) => set('birthDate', e.target.value)}
          />
        </label>
      )}
      {(p.local || missing?.includes('gender')) && (
        <label>
          {t.profileFields.gender}
          <select
            className={control}
            required
            value={p.guest?.gender ?? ''}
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
      )}
      <label className="col-span-full flex min-h-11 gap-2 items-center">
        <input
          type="checkbox"
          checked={p.guest?.mobile !== undefined}
          onChange={(e) => {
            const guest = {...p.guest};
            if (e.target.checked) {
              guest.mobile = '';
              guest.email = '';
            } else {
              delete guest.mobile;
              delete guest.email;
            }
            change({guest: Object.keys(guest).length ? guest : undefined});
          }}
        />
        {t.party.own}
      </label>
      {p.guest?.mobile !== undefined && (
        <>
          <label>
            {t.profileFields.phone}
            <input
              type="tel"
              required
              autoComplete="off"
              className={control}
              value={p.guest.mobile}
              onChange={(e) => set('mobile', asProfileMobile(e.target.value))}
            />
          </label>
          <label>
            {t.party.contact}
            <input
              type="email"
              required
              autoComplete="off"
              className={control}
              value={p.guest.email}
              onChange={(e) => set('email', e.target.value)}
            />
          </label>
        </>
      )}
      {p.profile.kind === 'elder' && <p className="col-span-full">{t.party.permission}</p>}
    </div>
  );
}
