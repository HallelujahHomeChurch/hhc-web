import {Input} from '@hallelujahhomechurch/ui';
import type {Labels} from './PassportFields';
import {asProfileMobile} from './ApplicantFields';

export type EmergencyContact = {name: string; phone: string};

function validName(name: string) {
  return !!name.trim() && Array.from(name.trim()).length <= 128 && !/\p{Cc}/u.test(name);
}

function emergencyPhone(phone: string) {
  const normalized = asProfileMobile(phone).replace(/^0([2-8]\d{7,8})$/, '+886$1');
  if (/^\+[1-9]\d{6,14}$/.test(normalized)) return normalized;
}

export function emergencyValue(contact?: EmergencyContact) {
  if (!contact || !validName(contact.name)) return;
  const phone = emergencyPhone(contact.phone);
  if (phone) return {name: contact.name.trim(), phone};
}

export function EmergencyFields({
  labels: t,
  disabled,
  inline = false,
  value = {name: '', phone: ''},
  change,
}: {
  labels: Labels;
  disabled?: boolean;
  inline?: boolean;
  value?: EmergencyContact;
  change: (contact: EmergencyContact) => void;
}) {
  const control =
    'block h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base font-normal text-ink aria-invalid:border-red-600';
  return (
    <fieldset data-emergency disabled={disabled} className="scroll-mt-24 min-w-0 space-y-2">
      <legend className={inline ? 'sr-only' : 'font-bold text-lg'}>{t.emergency.title}</legend>
      {!disabled && <p className="text-sm text-muted">{t.emergency.notice}</p>}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-muted">
          {t.emergency.name}
          <Input
            className={control}
            required
            autoComplete="off"
            placeholder={disabled?"—":undefined}
            value={value.name}
            aria-invalid={!!value.name && !validName(value.name)}
            onChange={(e) => change({...value, name: e.target.value})}
          />
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold text-muted">
          {t.emergency.phone}
          <Input
            className={control}
            required
            autoComplete="off"
            type="tel"
            value={value.phone}
            placeholder={disabled ? "—" : "0912 345 678"}
            aria-invalid={!!value.phone && !emergencyPhone(value.phone)}
            onChange={(e) => change({...value, phone: e.target.value})}
          />
        </label>
      </div>
      {!disabled && <p className="text-sm text-muted">{t.emergency.hint}</p>}
    </fieldset>
  );
}
