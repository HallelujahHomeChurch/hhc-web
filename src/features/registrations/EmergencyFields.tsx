import {Input} from '@hallelujahhomechurch/ui';
import type {Labels} from './PassportFields';
import {RegistrationPhone} from './RegistrationPhone';
import {resolvePhone, type PhoneDraft} from '@hallelujahhomechurch/ui';

export type EmergencyContact = {name: string; phone: string; draft?: PhoneDraft};

function validName(name: string) {
  return !!name.trim() && Array.from(name.trim()).length <= 128 && !/\p{Cc}/u.test(name);
}

export function emergencyValue(contact?: EmergencyContact, originalPhone?: string) {
  if (!contact || !validName(contact.name)) return;
  if (!contact.draft && originalPhone?.trim() && contact.phone === originalPhone) {
    return {name: contact.name.trim(), phone: originalPhone};
  }
  const result = resolvePhone(contact.draft ?? {raw: contact.phone, region: null}, {use:'annualEmergency', required:true});
  const phone = result.ok && result.value;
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
  return (
    <fieldset data-emergency disabled={disabled} className="scroll-mt-24 min-w-0 space-y-2">
      <legend className={inline ? 'sr-only' : 'font-bold text-lg'}>{t.emergency.title}</legend>
      {!inline && !disabled && <p className="text-sm text-muted">{t.emergency.notice}</p>}
      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <label className="grid min-w-0 content-start gap-1.5 text-sm font-semibold text-muted">
          {t.emergency.name}
          <Input
            required
            autoComplete="off"
            placeholder={disabled?"—":undefined}
            value={value.name}
            aria-invalid={!!value.name && !validName(value.name)}
            onChange={(e) => change({...value, name: e.target.value})}
          />
        </label>
        <RegistrationPhone labels={t} value={value.phone} draft={value.draft} emergency disabled={disabled}
          change={(draft, phone) => change({...value, draft, phone})} />
      </div>
    </fieldset>
  );
}
