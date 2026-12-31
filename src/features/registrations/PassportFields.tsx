import {PassportStage, RegistrationProgress, useCheckField, useFieldFeedback} from './RegistrationFeedback';
import {Checkbox, Field} from '@hallelujahhomechurch/ui';
import {useContext, useRef, useState} from 'react';
import type {getMessages} from '@/i18n/messages';
import type {Locale} from '@/i18n/locales';
import {nameIssue, passportAliasIssue, passportBlankPart, passportDetails, passportPartIssue, passportIssue, passportNeedsRenewal, type Passport} from './passport';
import {PassportCountrySelect} from './PassportCountrySelect';
import {RegistrationDate, RegistrationMasked} from './RegistrationControls';

export type Labels = ReturnType<typeof getMessages>['registrations'];
function PassportInput({invalid, error, ...props}: React.ComponentProps<typeof Field> & {
  invalid: boolean; error: string;
}) {
  const feedback = useFieldFeedback(invalid, !!props.value, props.isDisabled);
  return <Field {...props} {...feedback.props} errorMessage={feedback.show ? error : undefined} />;
}

export function PassportFields({
  locale,
  labels: t,
  minimumExpiry,
  renewalBlocked,
  optional = false,
  followUp = false,
  compact = false,
  disabled,
  value,
  change,
}: {
  locale: Locale;
  labels: Labels;
  minimumExpiry?: string;
  renewalBlocked?: boolean;
  optional?: boolean;
  followUp?: boolean;
  compact?: boolean;
  disabled?: boolean;
  value: Passport;
  change: (p: Passport) => void;
}) {
  const masked = useContext(RegistrationMasked);
  const [showAlias, setShowAlias] = useState(false);
  const renewal = passportNeedsRenewal(value, minimumExpiry);
  const blank = passportBlankPart(value);
  const invalidName = nameIssue(blank ? {...value, passportNameBlank: blank} : value);
  const confirmBlank = !!blank && !invalidName;
  const stage = useContext(PassportStage);
  const group = useRef<HTMLDivElement>(null);
  const check = useCheckField();
  const partIssue = (key: 'passportFamilyName' | 'passportGivenName') => {
    if (!blank) return passportPartIssue(value[key]);
    const empty = blank === (key === 'passportFamilyName' ? 'family' : 'given');
    return empty ? !invalidName && value.passportNameBlank !== blank : invalidName;
  };
  const next = partIssue('passportFamilyName') ? 'passportFamilyName'
    : partIssue('passportGivenName') ? 'passportGivenName'
    : passportDetails.find(key => passportIssue(key, value[key])) ??
      (passportAliasIssue(value.passportAlias) ? 'passportAlias' : undefined);
  const alias = <PassportInput
    label={t.passportAlias}
    autoFocus={compact && showAlias && !value.passportAlias}
    maxLength={128}
    autoComplete="off"
    value={value.passportAlias ?? ''}
    isDisabled={disabled}
    invalid={passportAliasIssue(value.passportAlias)} error={t.validation.alias}
    onChange={passportAlias => change({...value, passportAlias})}
  />;
  return (
    <div ref={group} data-passport-fields="" className={compact
      ? 'grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,max(8.75rem,40%)),1fr))] items-start gap-3 [&_label]:whitespace-pre-line [&_label]:text-balance'
      : 'grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-4'}>
      {(['passportFamilyName', 'passportGivenName'] as const).map(key =>
        <PassportInput key={key} label={compact ? t[key].replace(/ ?([（(])/, '\n$1') : t[key]} autoComplete="off"
          value={value[key] ?? ''}
          isDisabled={disabled}
          invalid={!optional && partIssue(key)}
          error={value[key] ? t.passportNameError : confirmBlank ? t.validation.single : t.validation.required}
          onChange={text => change({...value, passportNameBlank: '', [key]: text})} />
      )}
      {!disabled && confirmBlank && (
        <div className="col-span-full space-y-1">
          <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <Checkbox checked={value.passportNameBlank === blank}
              onChange={event => change({...value, passportNameBlank: event.target.checked ? blank : ''})} />
            {t.passportBlankConfirm.replace('{field}', blank === 'family' ? t.passportFamilyName : t.passportGivenName)}
          </label>
        </div>
      )}
      <PassportInput
        label={t.passportNumber}
        autoComplete="off"
        value={value.passportNumber ?? ''}
        isDisabled={disabled}
        isRequired={!optional}
        invalid={!optional && passportIssue('passportNumber', value.passportNumber)}
        error={!value.passportNumber ? t.validation.required
          : value.passportNumber.trim() !== value.passportNumber ? t.validation.spaces : t.validation.number}
        onChange={(passportNumber) => change({...value, passportNumber})}
      />
      <RegistrationDate
        labels={t}
        label={t.passportExpiry}
        error={t.validation.expiry}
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
        <div className={compact ? 'col-span-full grid min-w-0 grid-cols-subgrid gap-3' : 'col-span-full grid min-w-0 gap-3 min-[390px]:grid-cols-2 sm:gap-4'}>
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
      <div className="col-span-full">
        {!compact || showAlias || value.passportAlias ? alias : (
          <button type="button" disabled={disabled} className="min-h-11 text-start text-sm font-semibold text-primary"
            onClick={() => setShowAlias(true)}>＋ {t.passportAlias}</button>
        )}
      </div>
      {!disabled && !optional && next && (stage === 'review' || (followUp && stage !== 'reading')) &&
        <div className="col-span-full">
          <RegistrationProgress onClick={() => check(group.current?.querySelector('[data-registration-invalid="true"]'))}>
            {t.completeFirst} · {t[next]}
          </RegistrationProgress>
        </div>}
    </div>
  );
}
