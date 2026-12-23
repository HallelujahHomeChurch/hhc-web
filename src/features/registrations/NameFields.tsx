import {Input} from '@hallelujahhomechurch/ui';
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
  return <div className="col-span-full grid gap-1.5">
    <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-muted">
      {t.profileFields.name}
      <Input required disabled={disabled} aria-invalid={invalid} autoComplete="off" value={value}
        onChange={e => change(e.target.value)} />
    </label>
    {!disabled && invalid && !!value && <p role="alert" className="text-sm">{t.familyAdd.invalidName}</p>}
  </div>;
}
