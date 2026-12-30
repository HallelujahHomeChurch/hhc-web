import {RegistrationInput} from './RegistrationFeedback';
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
  value = {name: '', phone: ''},
  change,
}: {
  labels: Labels;
  disabled?: boolean;
  value?: EmergencyContact;
  change: (contact: EmergencyContact) => void;
}) {
  return (
    <fieldset data-emergency aria-label={t.emergency.title} disabled={disabled} className="scroll-mt-24 min-w-0">
      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <RegistrationInput label={t.emergency.name} disabled={disabled} placeholder={disabled ? '—' : undefined}
          value={value.name} invalid={!validName(value.name)} error={value.name ? t.validation.contact : t.validation.required}
          onChange={e => change({...value, name: e.target.value})}/>
        <RegistrationPhone labels={t} value={value.phone} draft={value.draft} emergency disabled={disabled}
          change={(draft, phone) => change({...value, draft, phone})} />
      </div>
    </fieldset>
  );
}
