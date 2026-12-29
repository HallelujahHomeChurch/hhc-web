import type {Locale} from '@/i18n/locales';
import type {FamilyAccess} from './household';
import {GuestMembershipHint} from './GuestMembershipHint';
import {awaitingChoice,invalidGuestAge,category,guestLabel,guestPolicy,selectType,type GuestType} from './GuestPolicy';
import {Checkbox, Input} from '@hallelujahhomechurch/ui';
import {useContext, useRef} from 'react';
import {Choices, RegistrationDate, RegistrationGender, RegistrationMasked} from './RegistrationControls';
import {NameFields} from './NameFields';
import {RegistrationPhone} from './RegistrationPhone';
import type {Labels} from './PassportFields';
import {person, validBirthday, validGuestEmail, type Person} from './annual';

export const newGuest = (types = guestPolicy({}).types): Person => {
  const p:Person = {
  ...person({
    kind: 'child',
    subjectId: crypto.randomUUID(),
    registrationName: '',
    basicVersion: '',
    additionalVersion: '',
  }),
  local: true,
  };
  return {...p,...selectType(p,types.find(t=>t.typeId==="child")??types[0])};
};
export const guestName = (p: Person) => p.registrationName.trim();
export function GuestFields({
  types = guestPolicy({}).types, locale = "zh-Hant", disabled,
  value: p, remove, family,
  change,
  labels: t,
}: {
  types?:GuestType[]; locale?:Locale; disabled?: boolean;
  value: Person;
  family?:FamilyAccess;
  remove: ()=>void;
  change: (patch: Partial<Person>, replacingIdentity?: boolean) => void;
  labels: Labels;
}) {
  const masked = useContext(RegistrationMasked);
  const selected = types.find(t=>t.typeId===category(p));
  const missing = p.profile.missingFields;
  const badBirthday = !!p.guest?.birthDate && !validBirthday(p.guest.birthDate);
  const badEmail = !!p.guest?.email && !validGuestEmail(p.guest.email);
  const ageError = invalidGuestAge(p, selected?.rule);
  const enteringName = useRef(false);
  const set = (field: 'birthDate' | 'gender' | 'email', value: string) => {
    const previous = p.guest?.[field];
    const changed = field !== 'email' && value !== previous;
    change({guest: {...p.guest, [field]: value}, ...(changed && {proxyConfirmed: false})}, changed && !!previous);
  };
  return (
    <div className="grid min-w-0 grid-cols-2 items-start gap-3 sm:gap-4">
      {p.local && !masked && (
        <div className="col-span-full min-w-0">
          <Choices question={{title: t.party.guest, value: category(p), disabled, required: false,
            items: types.map(type => ({id: type.typeId, label: guestLabel(type, locale, type.typeId === 'elder' ? t.party.elder : t.party.child)})),
            change: id => {
              const next = types.find(type => type.typeId === id);
              if (next && id !== category(p)) change(selectType(p, next), true);
            },
          }} />
        </div>
      )}
      {!masked && selected?.remindMembership && <GuestMembershipHint family={family} labels={t} disabled={disabled} person={p} remove={remove} proceed={()=>change({proceed:true})} />}
      {!selected && <p className="col-span-full" role="alert">{t.party.unavailable}</p>}
      {!awaitingChoice(p,types) && <>
      <div className="contents" onFocus={() => { enteringName.current = !guestName(p); }}
        onBlur={() => { enteringName.current = false; }}>
        <NameFields labels={t} disabled={disabled} value={p.registrationName}
          change={registrationName => {
            const changed = registrationName.trim() !== guestName(p);
            change({registrationName, ...(changed && {proxyConfirmed: false})},
              changed && !!guestName(p) && !enteringName.current);
          }} />
      </div>
      {(p.local || missing?.includes('birthday')) && (
        <div className="col-span-full min-w-0 sm:col-span-1">
          <RegistrationDate labels={t} label={t.profileFields.birthday} value={p.guest?.birthDate}
            invalid={!p.guest?.birthDate || badBirthday || ageError} disabled={disabled} onChange={(date) => set('birthDate', date)} />
          {(badBirthday || ageError) && <p role="alert">{badBirthday ? t.invalidBirthday : t.party.adultOnly}</p>}
        </div>
      )}
      {(p.local || missing?.includes('gender')) && (
        <div className="col-span-full min-w-0 sm:col-span-1">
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
              aria-invalid={badEmail}
              value={p.guest.email}
              onChange={(e) => set('email', e.target.value)}
            />
            {badEmail && <span role="alert">{t.invalidGuestEmail}</span>}
          </label>
        </>
      )}
      {p.profile.kind === 'eventGuest' && <>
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
