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

export function RegistrationDate({labels, label, value, onChange, disabled, required = true,
  invalid = required && !value, saved = false}: FieldProps & {
  label: string;
  required?: boolean;
  invalid?: boolean;
  saved?: boolean;
}) {
  if (useContext(RegistrationMasked)) return null;
  return (
    <div className="group/date relative min-w-0 aria-invalid:[&_.hhc-date-picker__group]:border-red-600" data-registration-invalid={invalid} aria-invalid={invalid}>
      <DatePicker quickNavigation label={label} value={value || null}
        isRequired={required} isDisabled={disabled}
        labels={{calendar: label, previous: labels.previousMonth, next: labels.nextMonth}}
        onChange={(date) => onChange(date ?? '')} />
      {saved && !value && (
        <span aria-hidden="true"
          className="pointer-events-none absolute start-1 bottom-1 flex h-9 items-center rounded-lg bg-paper px-2 end-12 group-focus-within/date:hidden">
          ••••••
        </span>
      )}
    </div>
  );
}

export function RegistrationGender({labels: t, value, onChange, disabled}: FieldProps) {
  if (useContext(RegistrationMasked)) return null;
  return (
    <div data-registration-invalid={!value} aria-invalid={!value} className="min-w-0 aria-invalid:[&_button]:border-red-600">
      <Select label={t.profileFields.gender} placeholder="—"
        selectedKey={!value ? 'unset' : value === 'male' || value === 'female' ? value : ''}
        onSelectionChange={(id) => onChange(id === 'unset' ? '' : id)} isDisabled={disabled}
        items={[
          {id: 'unset', label: t.unspecified},
          {id: 'male', label: t.male},
          {id: 'female', label: t.female},
        ]} />
    </div>
  );
}
