import {DatePicker, Select} from '@hallelujahhomechurch/ui';
import {createContext, useContext} from 'react';
import type {Labels} from './PassportFields';

// Popovers render outside the hidden registration form. Unmount them while revalidating.
export const RegistrationMasked = createContext(false);

type FieldProps = {
  labels: Labels;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function RegistrationDate({
  labels,
  label,
  value,
  onChange,
  disabled,
  required = true,
  invalid = required && !value,
}: FieldProps & {
  label: string;
  required?: boolean;
  invalid?: boolean;
}) {
  if (useContext(RegistrationMasked)) return null;
  return (
    <div
      className="group/date relative min-w-0 aria-invalid:[&_.hhc-date-picker__group]:border-red-600"
      data-registration-invalid={invalid}
      aria-invalid={invalid}
    >
      <DatePicker
        quickNavigation
        label={label}
        value={value || null}
        isRequired={required}
        isDisabled={disabled}
        labels={{calendar: label, previous: labels.previousMonth, next: labels.nextMonth}}
        onChange={(date) => onChange(date ?? '')}
      />
    </div>
  );
}

export function RegistrationGender({labels: t, value, onChange, disabled, original}: FieldProps & {original?: string}) {
  // Offer the saved value only to its owner, even after changing the selection.
  const retained = original === 'other' ? [{id: original, label: t.otherGender}]
    : original === 'prefer_not_to_say' ? [{id: original, label: t.privateGender}] : [];
  if (useContext(RegistrationMasked)) return null;
  return (
    <div
      data-registration-invalid={!value}
      aria-invalid={!value}
      className="min-w-0 aria-invalid:[&_button]:border-red-600"
    >
      <Select
        label={t.profileFields.gender}
        placeholder="—"
        selectedKey={value || 'unset'}
        onSelectionChange={(id) => onChange(id === 'unset' ? '' : id)}
        isDisabled={disabled}
        items={[
          {id: 'unset', label: t.unspecified},
          {id: 'male', label: t.male},
          {id: 'female', label: t.female},
          ...retained,
        ]}
      />
    </div>
  );
}
