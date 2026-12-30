import {Checkbox, Field} from '@hallelujahhomechurch/ui';
import {useContext} from 'react';
import type {getMessages} from '@/i18n/messages';
import type {Locale} from '@/i18n/locales';
import {nameIssue, passportAliasIssue, passportBlankPart, passportIssue, passportNeedsRenewal, type Passport} from './passport';
import {PassportCountrySelect} from './PassportCountrySelect';
import {RegistrationDate, RegistrationMasked} from './RegistrationControls';

export type Labels = ReturnType<typeof getMessages>['registrations'];
export function PassportFields({
  locale,
  labels: t,
  minimumExpiry,
  renewalBlocked,
  optional = false,
  disabled,
  value,
  change,
}: {
  locale: Locale;
  labels: Labels;
  minimumExpiry?: string;
  renewalBlocked?: boolean;
  optional?: boolean;
  disabled?: boolean;
  value: Passport;
  change: (p: Passport) => void;
}) {
  const masked = useContext(RegistrationMasked);
  const renewal = passportNeedsRenewal(value, minimumExpiry);
  const blank = passportBlankPart(value);
  const invalidName = nameIssue(blank ? {...value, passportNameBlank: blank} : value);
  const confirmBlank = blank && !invalidName;
  const showError = !!(value.passportFamilyName || value.passportGivenName) && invalidName;
  return (
    <div data-passport-fields="" className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-4">
      {(['passportFamilyName', 'passportGivenName'] as const).map(key =>
        <Field key={key} label={t[key]} autoComplete="off"
          value={value[key] ?? ''}
          isDisabled={disabled}
          isInvalid={!optional && invalidName}
          onChange={text => change({...value, passportNameBlank: '', [key]: text})} />
      )}
      {!disabled && (confirmBlank || showError) && (
        <div className="col-span-full space-y-1">
          {confirmBlank && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <Checkbox checked={value.passportNameBlank === blank}
              onChange={event => change({...value, passportNameBlank: event.target.checked ? blank : ''})} />
            {t.passportBlankConfirm.replace('{field}', blank === 'family' ? t.passportFamilyName : t.passportGivenName)}
          </label>}
          {showError && (
            <p role="alert" className="text-sm text-danger">{t.passportNameError}</p>
          )}
        </div>
      )}
      <Field
        label={t.passportAlias}
        maxLength={128}
        autoComplete="off"
        value={value.passportAlias ?? ''}
        isDisabled={disabled}
        isInvalid={passportAliasIssue(value.passportAlias)}
        onChange={passportAlias => change({...value, passportAlias})}
      />
      <Field
        label={t.passportNumber}
        autoComplete="off"
        value={value.passportNumber ?? ''}
        isDisabled={disabled}
        isRequired={!optional}
        isInvalid={!optional && passportIssue('passportNumber', value.passportNumber)}
        onChange={(passportNumber) => change({...value, passportNumber})}
      />
      <RegistrationDate
        labels={t}
        label={t.passportExpiry}
        value={value.passportExpiry}
        required={!optional}
        invalid={!optional && passportIssue('passportExpiry', value.passportExpiry)}
        disabled={disabled}
        onChange={(passportExpiry) => change({...value, passportExpiry})}
      />
      {!masked && !renewalBlocked && value.passportExpiry && (renewal || !minimumExpiry) && (
        <p role="status" className={'col-span-full text-sm ' + (renewal ? 'reg-callout reg-callout--warning' : 'text-muted')}>
          {t.passportValidity}{minimumExpiry && ' · ' + minimumExpiry}
          {renewal && ' ' + t.passportRenewalHint}
        </p>
      )}
      {!masked &&
        <div className="col-span-full grid min-w-0 gap-3 min-[390px]:grid-cols-2 sm:gap-4">
          {(['nationality', 'issuingCountry'] as const).map((key) => (
            <PassportCountrySelect
              key={key}
              locale={locale}
              labels={t}
              label={t[key]}
              value={value[key]}
              disabled={disabled}
              invalid={!optional && passportIssue(key, value[key])}
              onChange={(id) => change({...value, [key]: id})}
            />
          ))}
        </div>}
    </div>
  );
}
