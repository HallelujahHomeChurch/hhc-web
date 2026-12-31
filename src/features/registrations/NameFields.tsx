import {RegistrationInput} from './RegistrationFeedback';
import type {Labels} from './PassportFields';
import {validRegistrationName} from './registrationName';

type Props = {
  labels: Labels;
  value: string;
  disabled?: boolean;
  original?: string;
  change: (value: string) => void;
};

export function NameFields({labels: t, value, disabled, original, change}: Props) {
  const invalid = !validRegistrationName(value, original);
  return <div className="col-span-full">
    <RegistrationInput label={t.profileFields.name} value={value} disabled={disabled}
      invalid={invalid} error={value ? t.familyAdd.invalidName : t.validation.required}
      onChange={e => change(e.target.value)} />
  </div>;
}
