import {useFieldFeedback} from './RegistrationFeedback';
import {passportCountries, passportCountryName, SearchableSelect} from '@hallelujahhomechurch/ui';
import {useState} from 'react';
import type {Locale} from '@/i18n/locales';
import type {Labels} from './PassportFields';

const normalize = (text: string) => text.trim().normalize('NFKC').toLowerCase();

export function PassportCountrySelect({locale, labels, label, value, disabled, invalid, onChange}: {
  locale: Locale;
  labels: Labels;
  label: string;
  value?: string;
  disabled?:boolean;
  invalid: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const feedback = useFieldFeedback(invalid, !!value, disabled);
  const t = labels.passportCountry;
  const rows = passportCountries(locale);
  const selected = rows.find((row) => row.id === value);
  const term = normalize(query);
  const unset = {id: 'unset', label: labels.unspecified};
  const items = !open ? [selected ?? unset] : term
    ? rows.filter((row) => row.search.includes(term)) : [unset, ...rows];
  return (
    <div tabIndex={-1} {...feedback.props} aria-invalid={feedback.show}
      className="grid min-w-0 content-start gap-1 wrap-anywhere aria-invalid:[&_button]:border-red-600">
      <SearchableSelect
        label={label}
        isDisabled={disabled} placeholder={t.choose}
        items={items}
        selectedKey={selected?.id ?? null}
        selectedLabel={value ? passportCountryName(locale, value) : undefined}
        inputValue={query}
        onInputChange={setQuery}
        onOpenChange={setOpen}
        onSelectionChange={(id) => onChange(id === 'unset' ? '' : id)}
        emptyText={t.empty}
        loadingText={labels.loading}
      />
      {feedback.show && <span role="alert" className="text-sm text-danger">{labels.validation.required}</span>}
      {selected && locale !== 'en' && <span lang="en" className="text-sm text-muted">{selected.english}</span>}
    </div>
  );
}
