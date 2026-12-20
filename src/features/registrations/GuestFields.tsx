import {Select} from '@hallelujahhomechurch/ui';
import {useContext} from 'react';
import {RegistrationDate, RegistrationGender, RegistrationMasked} from './RegistrationControls';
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
  disabled,
  value: p,
  change,
  labels: t,
}: {
  disabled?: boolean;
  value: Person;
  change: (patch: Partial<Person>) => void;
  labels: Labels;
}) {
  const masked = useContext(RegistrationMasked);
  const missing = p.profile.missingFields;
  const set = (field: string, value: string) => change({guest: {...p.guest, [field]: value}});
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 text-sm text-muted">
      {p.local && !masked && (
        <Select className="col-span-full" label={t.party.guest} selectedKey={p.profile.kind} isDisabled={disabled}
          items={[{id: 'child', label: t.party.child}, {id: 'elder', label: t.party.elder}]}
          onSelectionChange={(id) => change({profile: {...p.profile, kind: id === 'elder' ? 'elder' : 'child'}})} />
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
        <RegistrationDate labels={t} label={t.profileFields.birthday} value={p.guest?.birthDate}
          disabled={disabled} onChange={(date) => set('birthDate', date)} />
      )}
      {(p.local || missing?.includes('gender')) && (
        <RegistrationGender labels={t} value={p.guest?.gender} disabled={disabled} onChange={(id) => set('gender', id)} />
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
