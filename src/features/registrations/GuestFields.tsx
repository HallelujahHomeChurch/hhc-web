import type {Locale} from '@/i18n/locales';
import {GuestMembershipHint} from './GuestMembershipHint';
import {awaitingChoice,adult,category,guestLabel,guestPolicy,selectType,type GuestType} from './GuestPolicy';
import {Select} from '@hallelujahhomechurch/ui';
import {useContext} from 'react';
import {RegistrationDate, RegistrationGender, RegistrationMasked} from './RegistrationControls';
import {asProfileMobile} from './ApplicantFields';
import type {Labels} from './PassportFields';
import {person, type Person} from './annual';

export const newGuest = (types = guestPolicy({}).types): Person => {
  const p:Person = {
  ...person({
    kind: 'child',
    subjectId: crypto.randomUUID(),
    name: '',
    basicVersion: '',
    additionalVersion: '',
  }),
  local: true,
  };
  return {...p,...selectType(p,types.find(t=>t.typeId==="child")??types[0])};
};
export const guestName = (p: Person) =>
  p.profile.name || [p.guest?.familyName, p.guest?.givenName].filter(Boolean).join(' ');
const control = 'block h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base text-ink';
export function GuestFields({
  types = guestPolicy({}).types, locale = "zh-Hant", disabled,
  value: p, remove,
  change,
  labels: t,
}: {
  types?:GuestType[]; locale?:Locale; disabled?: boolean;
  value: Person;
  remove: ()=>void;
  change: (patch: Partial<Person>) => void;
  labels: Labels;
}) {
  const masked = useContext(RegistrationMasked);
  const selected = types.find(t=>t.typeId===category(p));
  const missing = p.profile.missingFields;
  const set = (field: string, value: string) => change({guest: {...p.guest, [field]: value}});
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 text-sm text-muted">
      {p.local && !masked && (
        <Select className="col-span-full" label={t.party.guest} selectedKey={category(p)} isDisabled={disabled}
          items={types.map(tpe=>({id:tpe.typeId,label:guestLabel(tpe,locale,tpe.typeId==='elder'?t.party.elder:t.party.child)}))}
          onSelectionChange={(id) => {
            const next = types.find(tpe=>tpe.typeId===id);
            if(next && id!==category(p)) change(selectType(p,next));
          }} />
      )}
      {!masked && selected?.remindMembership && <GuestMembershipHint labels={t} disabled={disabled} person={p} remove={remove} proceed={()=>change({proceed:true})} />}
      {!selected && <p role="alert">{t.party.unavailable}</p>}
      {!awaitingChoice(p,types) && <>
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
      {p.profile.kind === 'eventGuest' && <>
        {selected?.rule==='adultOnly' && p.guest?.birthDate && !adult(p.guest.birthDate) && <p role="alert">{t.party.adultOnly}</p>}
        <label className="col-span-full flex min-h-11 items-center gap-2 text-ink">
          <input type="checkbox" required checked={!!p.proxyConfirmed} onChange={e=>change({proxyConfirmed:e.target.checked})}/>
          {p.typeId==='spouse' ? t.party.spouseConsent : t.party.proxyConsent}
        </label>
      </>}
      {p.profile.kind === 'elder' && <p className="col-span-full">{t.party.permission}</p>}
      </>}
    </div>
  );
}
