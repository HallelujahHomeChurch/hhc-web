import {useFieldFeedback} from './RegistrationFeedback';
import {createRegistrationRefresh} from '@hallelujahhomechurch/operations-client';
import {DatePicker, Radio} from '@hallelujahhomechurch/ui';
import {createContext, useContext, useId, type ReactNode} from 'react';
import type {Labels} from './PassportFields';

type Choice = {id: string; label: string; disabled?: boolean};
type Options = {
  items: readonly Choice[];
  value?: string;
  change: (value: string) => void;
  required?: boolean;
};
export type Question = Options & {
  title: string;
  icon?: ReactNode;
  deadline?: ReactNode;
  disabled?: boolean;
  fieldLabel?: boolean;
};

export function ChoiceTiles({items, value, change, required = true, roomOptions}: Options & {roomOptions?: boolean}) {
  const name = useId();
  const width = roomOptions && items.length===3 ? 'grid-cols-1 @min-[21rem]:grid-cols-3'
    : items.length > 3 ? 'grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))]'
    : 'grid-cols-[repeat(auto-fit,minmax(min(100%,4.5rem),1fr))]';
  return (
    <div className={`grid gap-2 ${width}`}>
      {items.map(({id, label, disabled}) => (
        <label key={id}
          className="flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--hhc-control-border)] bg-[var(--hhc-surface-raised)] px-2.5 py-2 text-center text-sm font-medium text-ink shadow-[0_1px_2px_rgb(55_45_43/6%)] transition-colors wrap-anywhere hover:border-primary/60 hover:bg-primary-soft/45 has-checked:border-primary has-checked:bg-primary-soft has-checked:font-semibold has-checked:text-primary has-checked:ring-1 has-checked:ring-primary has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary has-disabled:cursor-default has-disabled:opacity-60">
          <Radio className="sr-only" name={name} required={required} disabled={disabled} checked={value === id}
            onChange={() => change(id)} />
          {label}
        </label>
      ))}
    </div>
  );
}

export function Choices({question}: {question: Question}) {
  return (
    <fieldset disabled={question.disabled} className={'min-w-0 ' + (question.fieldLabel ? 'space-y-1.5' : 'space-y-2')}>
      <legend className={question.icon ? 'text-lg font-bold' : question.fieldLabel ? 'text-sm leading-5 font-semibold text-muted' : 'font-semibold'}>{question.icon}{question.title}</legend>
      {question.deadline}
      <ChoiceTiles {...question} />
    </fieldset>
  );
}

// Popovers render outside the hidden registration form. Unmount them while revalidating.
export const DirectoryQueue = createContext<ReturnType<typeof createRegistrationRefresh> | null>(null);
export const DirectoryCheck = createContext(0);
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
  error = labels.invalidBirthday,
}: FieldProps & {
  label: string;
  required?: boolean;
  invalid?: boolean;
  error?: string;
}) {
  const feedback = useFieldFeedback(invalid, !!value, disabled);
  if (useContext(RegistrationMasked)) return null;
  return (
    <div
      className="group/date relative min-w-0 aria-invalid:[&_.hhc-date-picker__group]:border-red-600"
      {...feedback.props}
      aria-invalid={feedback.show}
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
      {feedback.show && <p role="alert" className="text-sm text-danger">{value ? error : labels.validation.required}</p>}
    </div>
  );
}

export function RegistrationGender({labels: t, value, onChange, disabled, original}: FieldProps & {original?: string}) {
  // Offer the saved value only to its owner, even after changing the selection.
  const feedback = useFieldFeedback(!value, false, disabled);
  const retained = original === 'other' ? [{id: original, label: t.otherGender}]
    : original === 'prefer_not_to_say' ? [{id: original, label: t.privateGender}] : [];
  if (useContext(RegistrationMasked)) return null;
  return (
    <div
      {...feedback.props}
      aria-invalid={feedback.show}
      className="min-w-0 aria-invalid:[&_label]:border-red-600"
    >
      <Choices question={{
        title: t.profileFields.gender,
        fieldLabel: true,
        value: value || undefined,
        change: onChange,
        disabled,
        required: true,
        items: [
          {id: 'male', label: t.male},
          {id: 'female', label: t.female},
          ...retained,
        ],
      }} />
      {feedback.show && <p role="alert" className="text-sm text-danger">{t.validation.required}</p>}
    </div>
  );
}
