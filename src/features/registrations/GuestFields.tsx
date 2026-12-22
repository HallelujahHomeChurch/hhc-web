import type {Locale} from '@/i18n/locales';
import {GuestMembershipHint} from './GuestMembershipHint';
import {awaitingChoice,adult,category,guestLabel,guestPolicy,selectType,type GuestType} from './GuestPolicy';
import {Checkbox, Input, Select} from '@hallelujahhomechurch/ui';
import {useContext} from 'react';
import {RegistrationDate, RegistrationGender, RegistrationMasked} from './RegistrationControls';
import {NameFields} from './NameFields';
import {RegistrationPhone} from './RegistrationPhone';
import type {Labels} from './PassportFields';
import {person, type Person} from './annual';

export const newGuest = (types = guestPolicy({}).types, registrationNameEnabled = false): Person => {
  const p:Person = {
  ...person({
    kind: 'child',
    subjectId: crypto.randomUUID(),
    name: '',
    basicVersion: '',
    additionalVersion: '',
  }),
  local: true,
  ...(registrationNameEnabled && {registrationName:''}),
  };
  return {...p,...selectType(p,types.find(t=>t.typeId==="child")??types[0])};
};
export const guestName = (p: Person) =>
  p.registrationName?.trim() ?? (p.profile.name || p.guest?.singleName || [p.guest?.familyName, p.guest?.givenName].filter(Boolean).join(' '));
export function GuestFields({
  singleNameEnabled, types = guestPolicy({}).types, locale = "zh-Hant", disabled,
  value: p, remove,
  change,
  labels: t,
}: {
  singleNameEnabled?: boolean; types?:GuestType[]; locale?:Locale; disabled?: boolean;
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
    <div className="grid min-w-0 grid-cols-2 items-start gap-3 sm:gap-4">
      {p.local && !masked && (
        <Select className="col-span-full" label={t.party.guest} selectedKey={category(p)} isDisabled={disabled}
          items={types.map(tpe=>({id:tpe.typeId,label:guestLabel(tpe,locale,tpe.typeId==='elder'?t.party.elder:t.party.child)}))}
          onSelectionChange={(id) => {
            const next = types.find(tpe=>tpe.typeId===id);
            if(next && id!==category(p)) change(selectType(p,next));
          }} />
      )}
      {!masked && selected?.remindMembership && <GuestMembershipHint labels={t} disabled={disabled} person={p} remove={remove} proceed={()=>change({proceed:true})} />}
      {!selected && <p className="col-span-full" role="alert">{t.party.unavailable}</p>}
      {!awaitingChoice(p,types) && <>
      {p.registrationName !== undefined ? (
        <NameFields labels={t} disabled={disabled} value={{registrationName:p.registrationName}}
          change={({registrationName})=>change({registrationName})} />
      ) : (p.local || missing?.includes('name')) && (
        <NameFields labels={t} enabled={singleNameEnabled} disabled={disabled} value={p.guest ?? {}}
          change={name => {
            const guest = {...p.guest};
            delete guest.familyName;
            delete guest.givenName;
            delete guest.singleName;
            change({guest: {...guest, ...name}});
          }} />
      )}
      {(p.local || missing?.includes('birthday')) && (
        <div className="col-span-full min-w-0 min-[390px]:col-span-1">
          <RegistrationDate labels={t} label={t.profileFields.birthday} value={p.guest?.birthDate}
            disabled={disabled} onChange={(date) => set('birthDate', date)} />
        </div>
      )}
      {(p.local || missing?.includes('gender')) && (
        <div className="col-span-full min-w-0 min-[390px]:col-span-1">
          <RegistrationGender labels={t} value={p.guest?.gender} disabled={disabled} onChange={(id) => set('gender', id)} />
        </div>
      )}
      <label className="col-span-full flex min-h-11 gap-2 items-center text-sm text-muted">
        <Checkbox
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
            change({guestPhone: undefined, guest: Object.keys(guest).length ? guest : undefined});
          }}
        />
        {t.party.own}
      </label>
      {p.guest?.mobile !== undefined && (
        <>
          <div className="col-span-full">
            <RegistrationPhone labels={t} disabled={disabled} value={p.guest.mobile} draft={p.guestPhone}
              change={(guestPhone, mobile) => change({guestPhone, guest: {...p.guest, mobile}})} />
          </div>
          <label className="col-span-full grid min-w-0 content-start gap-1.5 text-sm font-semibold text-muted">
            {t.party.contact}
            <Input
              type="email"
              required
              autoComplete="off"
              value={p.guest.email}
              onChange={(e) => set('email', e.target.value)}
            />
          </label>
        </>
      )}
      {p.profile.kind === 'eventGuest' && <>
        {selected?.rule==='adultOnly' && p.guest?.birthDate && !adult(p.guest.birthDate) && <p className="col-span-full" role="alert">{t.party.adultOnly}</p>}
        <label className="col-span-full flex min-h-11 items-center gap-2 text-ink">
          <Checkbox required checked={!!p.proxyConfirmed} onChange={e=>change({proxyConfirmed:e.target.checked})}/>
          {p.typeId==='spouse' ? t.party.spouseConsent : t.party.proxyConsent}
        </label>
      </>}
      {p.profile.kind === 'elder' && <p className="col-span-full">{t.party.permission}</p>}
      </>}
    </div>
  );
}
