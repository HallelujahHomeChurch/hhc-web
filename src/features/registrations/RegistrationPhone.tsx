import {useState} from 'react';
import {PhoneField, phoneDraft, resolvePhone, type PhoneDraft, type PhoneRules} from '@hallelujahhomechurch/ui';
import type {Labels} from './PassportFields';

type Props = {
  labels: Labels;
  value: string;
  draft?: PhoneDraft;
  emergency?: boolean;
  disabled?: boolean;
  change: (draft: PhoneDraft, phone: string) => void;
};

// The draft belongs to the participant, never to the API payload. Hold the
// dialled digits verbatim even if an intermediate prefix looks complete.
export function RegistrationPhone({labels: t, value, draft, emergency, disabled, change}: Props) {
  const [focused, setFocused] = useState(false);
  const rules: PhoneRules = {required: true, use: emergency ? 'annualEmergency' : 'mobile'};
  const input = draft ?? phoneDraft(value);
  const international = input.raw.normalize('NFKC').trim().startsWith('+');
  const validCurrent = resolvePhone(input, rules).ok;
  const hint = international && (focused || !validCurrent) ? t.internationalPhone.internationalHint : '';
  const number = emergency ? t.emergency.phone : t.profileFields.phone;
  return <div
    className="min-w-0"
    data-international={international}
    onFocusCapture={() => setFocused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
    }}
  >
    <PhoneField
      name={emergency ? 'emergencyPhone' : 'mobile'}
      locale={t.internationalPhone.locale}
      labels={{...t.internationalPhone, number, hint: disabled ? '' : hint}}
      disabled={disabled}
      invalid={!!draft && !disabled}
      value={input}
      rules={rules}
      onChange={next => {
        const result = resolvePhone(next, rules);
        change(next, result.ok ? result.value ?? '' : '');
      }}
    />
  </div>;
}
