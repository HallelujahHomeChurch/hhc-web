import {Checkbox, Input} from '@hallelujahhomechurch/ui';
import type {Labels} from './PassportFields';

type Name = {familyName?: string; givenName?: string; singleName?: string};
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
