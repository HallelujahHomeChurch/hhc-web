import {SearchableSelect} from '@hallelujahhomechurch/ui';
import {getAlpha2Codes} from 'i18n-iso-countries';
import {useState} from 'react';
import type {Locale} from '@/i18n/locales';
import type {Labels} from './PassportFields';

const normalize = (text: string) => text.trim().normalize('NFKC').toLowerCase();

function countries(locale: Locale, taiwan: string) {
  const local = new Intl.DisplayNames([locale], {type: 'region'});
  const english = new Intl.DisplayNames(['en'], {type: 'region'});
  const collator = new Intl.Collator(locale);
  // Match Account's ISO 3166-1 list. The OCR library also includes user-assigned XK.
  return Object.entries(getAlpha2Codes())
    .filter(([id]) => id !== 'XK')
    .map(([id, alpha3]) => {
      const label = id === 'TW' ? taiwan : local.of(id) ?? id;
      const aliases = id === 'TW' ? '台灣 臺灣 台湾 中華民國 Taiwan' : '';
      return {
        id, label,
        english: id === 'TW' ? 'Republic of China (Taiwan)' : english.of(id),
        search: normalize([id, alpha3, label, english.of(id), aliases].join(' ')),
      };
    })
    .sort((a, b) => a.id === 'TW' ? -1 : b.id === 'TW' ? 1 : collator.compare(a.label, b.label));
}

// Share only the public country list across participants, never their choices or searches.
const lists = new Map<Locale, ReturnType<typeof countries>>();

export function passportCountryName(locale: Locale, labels: Labels, value: string) {
  if (value === 'TW') return labels.passportCountry.taiwan;
  if (!/^[A-Z]{2}$/.test(value)) return value;
  return new Intl.DisplayNames([locale], {type: 'region'}).of(value) ?? value;
}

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
  const t = labels.passportCountry;
  let rows = lists.get(locale);
  if (!rows) {
    rows = countries(locale, t.taiwan);
    lists.set(locale, rows);
  }
  const selected = rows.find((row) => row.id === value);
  const term = normalize(query);
  const unset = {id: 'unset', label: labels.unspecified};
  const items = !open ? [selected ?? unset] : term
    ? rows.filter((row) => row.search.includes(term)) : [unset, ...rows];
  return (
    <div tabIndex={-1} data-registration-invalid={invalid} aria-invalid={invalid}
      className="grid min-w-0 content-start gap-1 wrap-anywhere aria-invalid:[&_button]:border-red-600">
      <SearchableSelect
        label={label}
        isDisabled={disabled} placeholder={t.choose}
        items={items}
        selectedKey={selected?.id ?? null}
        selectedLabel={selected?.label || value || undefined}
        inputValue={query}
        onInputChange={setQuery}
        onOpenChange={setOpen}
        onSelectionChange={(id) => onChange(id === 'unset' ? '' : id)}
        emptyText={t.empty}
        loadingText={labels.loading}
      />
      {selected && locale !== 'en' && <span lang="en" className="text-sm text-muted">{selected.english}</span>}
    </div>
  );
}
