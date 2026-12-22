import {Checkbox, Input} from '@hallelujahhomechurch/ui';
import type {Labels} from './PassportFields';
import {validRegistrationName} from './registrationName';

type Name = {familyName?: string; givenName?: string; singleName?: string; registrationName?: string};
type Props = {
  labels: Labels;
  value: Name;
  enabled?: boolean;
  disabled?: boolean;
  legacy?: boolean;
  change: (value: Name) => void;
};

// A missing family/given name on an old receipt is not evidence of a mononym.
export function NameFields({labels: t, value, enabled, disabled, legacy, change}: Props) {
  if (value.registrationName !== undefined) {
    const name = value.registrationName;
    const invalid = !validRegistrationName(name);
    return <div className="col-span-full grid gap-1.5">
      <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-muted">
        {t.profileFields.name}
        <Input required disabled={disabled} aria-invalid={invalid} autoComplete="off" value={name}
          onChange={e=>change({registrationName:e.target.value})} />
      </label>
      {!disabled && invalid && !!name && <p role="alert" className="text-sm">{t.familyAdd.invalidName}</p>}
    </div>;
  }
  const single = value.singleName !== undefined;
  const keys = single ? ['singleName'] as const : ['familyName', 'givenName'] as const;
  const required = single || !legacy || !!value.familyName || !!value.givenName;
  return <>
    {enabled && !disabled && (
      <label className="col-span-full flex min-h-11 items-center gap-2 text-sm">
        <Checkbox checked={single} onChange={e =>
          change(e.target.checked ? {singleName: ''} : {familyName: '', givenName: ''})} />
        {t.useSingleName}
      </label>
    )}
    {keys.map(key => (
      <label key={key} className={'grid min-w-0 content-start gap-1.5 text-sm font-semibold text-muted' + (single ? ' col-span-full' : '')}>
        {t[key]}
        <Input required={required} disabled={disabled || (single && !enabled)}
          maxLength={128} aria-invalid={required && !value[key]?.trim()}
          autoComplete="off" value={value[key] ?? ''}
          onChange={e => change(single ? {singleName: e.target.value} : {
            familyName: value.familyName ?? '', givenName: value.givenName ?? '', [key]: e.target.value,
          })} />
      </label>
    ))}
  </>;
}
