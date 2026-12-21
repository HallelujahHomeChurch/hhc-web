import {RegistrationField, useEditor} from './RegistrationField';
import {Checkbox, Field} from '@hallelujahhomechurch/ui';
import {
  useImperativeHandle,
  type Ref,
  useContext,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import type {getMessages} from '@/i18n/messages';
import {complete, passportIssue, passportKeys, samePassport, self, validId, type Auth, type Passport} from './annual';
import {PassportCountrySelect, passportCountryName} from './PassportCountrySelect';
import {RegistrationDate, RegistrationMasked} from './RegistrationControls';
import {PassportScan} from './PassportScan';
import type {Locale} from '@/i18n/locales';
import {annualRequest} from './annualTransport';

export type Labels = ReturnType<typeof getMessages>['registrations'];
export function PassportFields({
  locale,
  labels: t,

  optional = false,
  disabled,
  value,
  change,
}: {
  locale: Locale;
  labels: Labels;
  optional?: boolean;
  disabled?: boolean;
  value: Passport;
  change: (p: Passport) => void;
}) {
  const masked = useContext(RegistrationMasked);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      {!disabled && <p className="text-sm text-muted sm:col-span-2">{t.passportSingleNameHint}</p>}
      {(['passportFamilyName', 'passportGivenName'] as const).map((key) => (
        <Field
          key={key}
          label={key === 'passportFamilyName' ? t.passportSurname : t.passportGiven}
          autoComplete="off"
          value={value[key] ?? ''}
          isDisabled={disabled}
          isRequired={!optional}
          isInvalid={!optional && passportIssue(key, value[key])}
          onChange={(text) => change({...value, [key]: text})}
        />
      ))}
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
      {!masked &&
        (['nationality', 'issuingCountry'] as const).map((key) => (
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
    </div>
  );
}

type Status = {
  canConfirmPassport?: boolean;
  agentVersion?: string;
  returnId?: string;
  until?: string;
  entryId: string;
  revision: string;
  state: 'missing' | 'returned' | 'review' | 'ready';
  participant?: string;
  travelVersion?: string;
};

function allowsConfirmation(info: Status) {
  return (
    info.canConfirmPassport === true &&
    !info.agentVersion &&
    !info.returnId &&
    !info.participant &&
    info.state !== 'returned' &&
    (!info.until || Date.parse(info.until) > Date.now())
  );
}

function reviewable(passport?: Passport): passport is Required<Passport> {
  return (
    !!passport &&
    Object.keys(passport).length === passportKeys.length &&
    passportKeys.every((key) => typeof passport[key] === 'string') &&
    complete(passport)
  );
}

type CurrentStatus = Status & {subjectId: string};
type DocumentView = {status: CurrentStatus; passport?: Required<Passport>; restricted?: boolean};

// The status request authorizes actions. This independent, read-only request
// must match the exact registration before any field becomes visible or editable.
function useDocumentView(status: CurrentStatus | undefined, eventId: string, auth: Auth) {
  const [view, setView] = useState<DocumentView>();
  if (view && view.status !== status) setView(undefined);
  useEffect(() => {
    if (!status) return;
    const {subjectId, entryId, revision, state} = status;
    const controller = new AbortController();
    const {signal} = controller;
    async function load(status: CurrentStatus) {
      const result = await annualRequest(
        {action: 'annual_ticket_status', eventId, entryId, subjectId, viewPassport: true},
        auth, signal,
      ) as {eventId: string; entryId: string; subjectId: string; revision: string; state: string; passport?: Passport};
      if (result.eventId !== eventId || result.entryId !== entryId || result.subjectId !== subjectId ||
          result.revision !== revision || result.state !== state || !reviewable(result.passport))
        throw Error();
      if (!signal.aborted) setView({status, passport: result.passport});
    }
    load(status).catch((error) => {
      if (!signal.aborted) setView({status, restricted: error?.status === 403});
    });
    return () => controller.abort();
  }, [status, eventId, auth]);
  return status && view?.status === status ? view : undefined;
}

function PassportValues({value, labels: t, locale}: {value: Required<Passport>; labels: Labels; locale: Locale}) {
  return (
    <dl className="divide-y divide-line wrap-anywhere">
      {passportKeys.map((key) => (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-2" key={key}>
          <dt className="text-muted">
            {key === 'passportFamilyName' ? t.passportSurname : key === 'passportGivenName' ? t.passportGiven : t[key]}
          </dt>
          <dd className="min-w-0 font-semibold" dir="auto">
            {key === 'nationality' || key === 'issuingCountry'
              ? passportCountryName(locale, t, value[key])
              : value[key]}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type TicketDraft = {passport?: Passport; useSaved?: boolean; confirmed?: boolean; version?: string};
export type TicketSave = {
  submit: () => Promise<boolean | undefined>;
  ready: boolean;
  focusConfirmation?: () => boolean;
};
type Props = {
  card?: {
    editing: boolean;
    verifying: boolean;
    amend: () => void;
    open: () => void;
    draft: TicketDraft;
    change: (draft: TicketDraft) => void;
    saveRef: Ref<TicketSave>;
    busy: boolean;
    onBusy: (busy: boolean) => void;
  };

  locale: Locale;
  resume?: number;
  rebook?: boolean;
  awaitingPassport?: boolean;
  name?: string;
  summary?: boolean;
  personId?: string;
  onTicket?: (subjectId: string, state: string) => void;
  eventId: string;
  entryId: string;
  dependent?: string;
  auth: Auth;
  labels: Labels;
};
export function PassportFollowUp(props: Props) {
  return <Ticket key={[props.eventId, props.entryId, props.personId, props.dependent].join('/')} {...props} />;
}

function Ticket({
  card,
  locale,
  resume = 0,
  onTicket,
  rebook,
  awaitingPassport,
  name,
  summary,
  personId,
  eventId,
  entryId,
  dependent,
  auth,
  labels: t,
}: Props) {
  const masked = useContext(RegistrationMasked);
  const [current, setCurrent] = useState<CurrentStatus>();
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState<Passport>();
  const [rechecked, showRechecked] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!current?.until) return;
    const end = Date.parse(current.until);
    let timer: number;
    function check() {
      const remaining = end - Date.now();
      if (!(remaining > 0)) {
        setExpired(true);
        return;
      }
      setExpired(false);
      timer = window.setTimeout(check, Math.min(remaining, 2147483647));
    }
    check();
    return () => window.clearTimeout(timer);
  }, [current?.until]);
  const [filling, setFilling] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const editor = useEditor(
    editing || filling || reviewing,
    busy || picking || scanning,
    t.party.discard,
    () => {
      setManual(undefined);
      setEditing(false);
      setFilling(false);
      setReviewing(false);
    },
    !!manual && Object.values(manual).some(Boolean),
  );
  const cardBusy = card?.onBusy;
  useLayoutEffect(() => {
    cardBusy?.(picking || scanning);
    return () => cardBusy?.(false);
  }, [cardBusy, picking, scanning]);
  const [lastResume, resumed] = useState(resume);
  useLayoutEffect(() => {
    const id = personId ?? current?.subjectId;
    if (!id || !onTicket) return;
    const state = failed
      ? 'failed'
      : !current || resume !== lastResume
        ? 'loading'
        : expired && (current.state === 'missing' || current.state === 'returned')
          ? 'closed'
          : current.state === 'review' && current.canConfirmPassport && !expired
            ? 'confirm'
            : current.state;
    onTicket(id, state);
    return () => onTicket(id, 'unmounted');
  }, [current, failed, expired, onTicket, personId, resume, lastResume]);
  const accept = useEffectEvent((info: Status, subjectId: string) => {
    if (
      current &&
      (current.subjectId !== subjectId ||
        current.revision !== info.revision ||
        current.state !== info.state ||
        current.canConfirmPassport !== info.canConfirmPassport ||
        current.agentVersion !== info.agentVersion ||
        current.returnId !== info.returnId ||
        current.travelVersion !== info.travelVersion)
    ) {
      setManual(undefined);
      setEditing(false);
      setFilling(false);
      setReviewing(false);
      showRechecked(true);
      setUpdated(false);
    }
    setBusy(false);
    setFailed(false);
    setExpired(!!info.until && !(Date.parse(info.until) > Date.now()));
    setCurrent({...info, subjectId});
    resumed(resume);
  });
  useEffect(() => {
    if (masked) return;
    const controller = new AbortController();
    const {signal} = controller;
    async function load() {
      const subjectId = dependent ?? (await self(auth, signal));
      const query = {action: 'annual_ticket_status', subjectId, eventId, entryId};
      if (personId && subjectId !== personId) throw Error();
      const info = (await annualRequest(query, auth, signal)) as Status;
      if (
        info.entryId !== entryId ||
        (!dependent && (info.agentVersion || info.participant)) ||
        (info.returnId && info.state !== 'returned') ||
        !validId(info.revision) ||
        !['missing', 'returned', 'review', 'ready'].includes(info.state) ||
        (info.state === 'returned' && !validId(info.returnId)) ||
        (dependent && !rebook && !info.participant && !validId(info.agentVersion) && !validId(info.returnId))
      )
        throw Error();
      const canConfirmPassport = !dependent && allowsConfirmation(info);
      if (!signal.aborted) accept({...info, canConfirmPassport}, subjectId);
    }
    load().catch(() => {
      if (!signal.aborted) {
        setBusy(false);
        setFailed(true);
        setReviewing(false);
        setManual(undefined);
        setEditing(false);
        setFilling(false);
        setCurrent(undefined);
      }
    });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [dependent, eventId, entryId, auth, attempt, resume, rebook, masked, personId]);
  const hidden = masked || resume !== lastResume;
  const existing = !dependent && (current?.state === 'ready' || current?.state === 'review');
  const view = useDocumentView(!hidden && !summary && existing ? current : undefined, eventId, auth);
  const passport = view?.passport;
  const canChange = !existing || !!passport;
  const version =
    current && [current.revision, current.agentVersion, current.returnId, current.travelVersion, current.state, current.canConfirmPassport].join('/');
  const stale = !!card?.draft.version && card.draft.version !== version;
  const confirmation = useRef<HTMLInputElement>(null);
  const correction = card?.draft.passport;
  const needsConfirmation = current?.canConfirmPassport && (correction || (card?.verifying && passport));
  useImperativeHandle(card?.saveRef, () => ({
    ready:
      !!current &&
      canChange &&
      !busy &&
      !scanning &&
      !picking &&
      !expired &&
      !stale &&
      !masked &&
      resume === lastResume &&
      (!needsConfirmation || !!card?.draft.confirmed) &&
      (correction
        ? complete(correction)
        : card?.draft.useSaved
          ? !!current.travelVersion
          : !!passport && current.state === 'review' && !!current.canConfirmPassport),
    focusConfirmation() {
      const field = confirmation.current;
      if (!field || field.checked || hidden || stale || expired) return false;
      requestAnimationFrame(() => {
        if (confirmation.current !== field || field.checked || document.hidden) return;
        field.focus({preventScroll: true});
        field.scrollIntoView?.({block: 'center'});
      });
      return true;
    },
    submit: () => save(!correction && !card?.draft.useSaved, correction),
  }));
  async function save(confirmExisting = false, manualValue = manual) {
    const manual = manualValue;
    if (
      document.hidden ||
      masked ||
      picking ||
      scanning ||
      expired ||
      resume !== lastResume ||
      !current ||
      !canChange ||
      stale ||
      (card && needsConfirmation && !card.draft.confirmed) ||
      pending.current ||
      (current.until && !(Date.parse(current.until) > Date.now()))
    )
      return;
    const {subjectId, revision, travelVersion, canConfirmPassport} = current;
    if (confirmExisting) {
      if (editing || !canConfirmPassport || current.state !== 'review' || !reviewable(passport))
        return;
    } else {
      if (current.state !== 'missing' && current.state !== 'returned' && !editing && !card?.editing) return;
      if (manual ? !complete(manual) || samePassport(manual, passport)
        : !validId(travelVersion) || (current.state !== 'missing' && current.state !== 'returned')) return;
    }
    const confirmManual = !!manual && canConfirmPassport && !confirmExisting;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const result = (await annualRequest(
        {
          eventId,
          entryId,
          subjectId,
          revision,
          ...(current.agentVersion ? {agentVersion: current.agentVersion} : {}),
          ...(current.returnId ? {returnId: current.returnId} : {}),
          delegateToOffice: true,
          ...(confirmExisting || confirmManual ? {passportConfirmed: true} : {}),
          ...(confirmExisting
            ? {action: 'annual_ticket_confirm'}
            : manual
              ? {action: 'annual_ticket_manual', passport: manual}
              : {action: 'annual_ticket_amend', travelVersion}),
        },
        auth,
        controller.signal,
      )) as Status;
      if (
        result.entryId !== entryId ||
        !validId(result.revision) ||
        (confirmExisting
          ? result.state !== 'ready' || result.revision !== revision
          : result.revision === revision ||
            (result.state !== 'review' && !(confirmManual && result.state === 'ready')))
      )
        throw Error();
      if (!controller.signal.aborted) {
        setManual(undefined);
        setCurrent({
          ...result,
          subjectId,
          participant: current.participant,
          canConfirmPassport: canConfirmPassport && allowsConfirmation(result),
        });
        setEditing(false);
        setFilling(false);
        setReviewing(false);
        setUpdated(true);
        showRechecked(false);
        return true;
      }
    } catch {
      if (!controller.signal.aborted) {
        setReviewing(false);
        setCurrent(undefined);
        setManual(undefined);
        setEditing(false);
        setFilling(false);
        showRechecked(true);
        retry((n) => n + 1);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (failed)
    return (
      <div role="alert">
        {t.party.passportError}{' '}
        <button
          type="button"
          className="min-h-11 text-primary underline"
          onClick={() => {
            setManual(undefined);
            setEditing(false);
            setFilling(false);
            setCurrent(undefined);
            setFailed(false);
            retry((n) => n + 1);
          }}
        >
          {t.retry}
        </button>
      </div>
    );
  if (!current) return <p role="status">{t.loading}</p>;
  const missing = current.state === 'missing' || current.state === 'returned';
  const returned = current.state === 'returned' && !awaitingPassport;
  const review = current.state === 'review' && current.canConfirmPassport;
  const action = missing ? (returned ? t.party.fix : t.party.fill) : review ? t.party.check : t.party.edit;
  const show = filling || editing || reviewing;
  const subject = name || current.participant;
  function open() {
    if (!editor.start() || show) return;
    setUpdated(false);
    showRechecked(false);
    if (missing) setFilling(true);
    else if (review) setReviewing(true);
    else setEditing(true);
  }
  if (summary && !missing && !review && !show && !updated && !rechecked) return null;
  const confirmManual = manual && current.canConfirmPassport;
  function changeDocument(next: Passport) {
    if (hidden || !canChange || stale || expired) return;
    const changed = !samePassport(next, passport);
    if (card) card.change(changed ? {version, passport: next} : {});
    else setManual(changed ? next : undefined);
  }

  return (
    <section
      hidden={hidden}
      data-sentry-block
      data-sentry-mask
      className={
        onTicket ? 'space-y-2 border-t border-line py-2' : 'space-y-3 rounded-xl border border-line p-4'
      }
    >
      {!onTicket && current.participant && <h3 className="font-semibold">{current.participant}</h3>}
      {rechecked && <p role="alert">{t.party.reconnect}</p>}
      {updated && !card && <p role="status">{t.originalEntry}</p>}
      {card && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-lg font-bold">{t.passportTitle}</h4>
          {!expired && !card.editing && (missing || review || existing) && (
            <button type="button" data-section-action
              className="min-h-11 min-w-12 font-semibold text-primary disabled:opacity-50"
              disabled={!summary && !canChange} onClick={card.open}
              aria-label={[action, subject, t.passportTitle].filter(Boolean).join(' · ')}>
              {action}
            </button>
          )}
        </div>
      )}
      <div className={card && missing ? 'rounded-xl border border-amber-500 bg-amber-500/10 p-3' : ''}>
        <RegistrationField
          label={card ? '' : t.passportTitle}
          action={action}
          name={subject}
          expanded={show}
          open={expired || card ? undefined : open}
          primary={missing}
          disabled={busy || !canChange}
          trigger={editor.trigger}
        >
          <p role="status">
            {missing
              ? expired
                ? t.closed
                : returned
                  ? t.party.returned
                  : t.party.missingDocument
              : current.state === 'review'
                ? t.reviewPassport
                : t.readyPassport}
          </p>
          {current.until && !expired && (
            <p className="text-sm text-muted">
              {missing ? t.due : t.party.editUntil} ·{' '}
              {new Date(current.until).toLocaleString(locale, {timeZone: 'Asia/Taipei'})}
            </p>
          )}
        </RegistrationField>
      </div>
      {existing && !summary && !hidden && !passport && (
        view ? (
          <div role="alert">
            {view.restricted ? t.passportRestricted : t.passportUnavailable}{' '}
            <button type="button" className="min-h-11 font-semibold text-primary underline"
              onClick={() => {
                setCurrent(undefined);
                retry((n) => n + 1);
              }}>
              {t.retry}
            </button>
          </div>
        ) : <p role="status">{t.loading}</p>
      )}
      {passport && ((!card?.editing && !editing) || card?.verifying || expired || stale) && (
        <PassportValues value={passport} labels={t} locale={locale} />
      )}
      {expired && <p className="text-sm text-muted">{t.passportClosed}</p>}
      {dependent && !missing && !summary && <p className="text-sm text-muted">{t.familyPassportPrivate}</p>}
      {card?.verifying && !expired && !stale && passport && review && (
        <div className="space-y-2">
          <p>{t.confirmPassportHint}</p>
          <button type="button" className="min-h-11 min-w-12 font-semibold text-primary" onClick={card.amend}>
            {t.amendPassport}
          </button>
          <label className="flex min-h-11 items-center gap-2">
            <Checkbox ref={confirmation} checked={!!card.draft.confirmed}
              onChange={e => card.change({version, confirmed: e.target.checked})} />
            {t.confirmPassport}
          </label>
        </div>
      )}
      {card?.editing && !card.verifying && !expired && (
        <div className="space-y-3">
          {stale && <p role="alert">{t.party.reconnect}</p>}
          {canChange && !stale && (
            <strong>
              {subject} · {missing ? (returned ? t.party.returned : t.updatePassport) : t.amendPassport}
            </strong>
          )}
          {!stale && (
            <>
              {missing && current.travelVersion && (
                <label className="flex min-h-11 items-center gap-2">
                  <Checkbox
                    checked={!!card.draft.useSaved}
                    onChange={(e) => card.change(e.target.checked ? {useSaved: true, version} : {})}
                  />
                  {t.usePassport}
                </label>
              )}
              {!card.draft.useSaved && (
                <>
                  <PassportScan
                    key={version}
                    locale={locale}
                    value={correction ?? passport}
                    replaceable={passport}
                    hidden={!canChange || hidden}
                    labels={t}
                    local={t.party}
                    onPicking={setPicking}
                    onBusy={setScanning}
                    onFields={(fields) => changeDocument({...(correction ?? passport), ...fields})}
                  />
                  {canChange && !hidden && (
                    <PassportFields
                      disabled={card.busy || busy || stale}
                      locale={locale}
                      labels={t}
                      value={correction ?? passport ?? {}}
                      optional={!correction}
                      change={changeDocument}
                    />
                  )}
                  {correction && <p className="text-sm text-muted">{t.verifyPassport}</p>}
                  {correction && !complete(correction) && <p role="alert">{t.party.incomplete}</p>}
                  {needsConfirmation && canChange && (
                    <label className="flex min-h-11 items-center gap-2 rounded-lg focus-within:outline-2 focus-within:outline-primary">
                      <Checkbox
                        ref={confirmation}
                        checked={!!card.draft.confirmed}
                        onChange={(e) => card.change({...card.draft, version, confirmed: e.target.checked})}
                      />
                      {t.confirmPassport}
                    </label>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
      {!expired && show && (
        <button
          type="button"
          className="min-h-11 text-primary underline"
          disabled={busy}
          onClick={editor.back}
        >
          {t.party.back}
        </button>
      )}
      {!expired && reviewing && passport && (
        <>
          <p className="w-full">{t.confirmPassportHint}</p>
          <button
            type="button"
            className="me-4 min-h-12 rounded-full bg-primary-solid px-4 text-primary-foreground"
            disabled={busy}
            onClick={() => void save(true)}
          >
            {t.confirmPassport}
          </button>
          <button
            type="button"
            disabled={busy}
            className="min-h-11 text-primary underline"
            aria-label={[t.party.edit, subject, t.passportTitle].filter(Boolean).join(' · ')}
            onClick={() => {
              setReviewing(false);
              setEditing(true);
            }}
          >
            {t.party.edit}
          </button>
        </>
      )}
      {!expired && (editing || filling) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy} className="grid gap-4">
            <legend className="pb-2 font-semibold">
              {subject && subject + ' · '}
              {editing ? t.amendPassport : returned ? t.party.returned : t.updatePassport}
            </legend>
            {!manual && missing && current.travelVersion && <p>{t.savedPassport}</p>}
            <PassportScan
              key={[current.revision, current.agentVersion, current.returnId, current.travelVersion].join(
                '/',
              )}
              locale={locale}
              value={manual ?? passport}
              replaceable={passport}
              hidden={!canChange || hidden}
              labels={t}
              local={t.party}
              onPicking={setPicking}
              onBusy={setScanning}
              onFields={(fields) => changeDocument({...(manual ?? passport), ...fields})}
            />
            {canChange && !hidden && (
              <PassportFields
                disabled={busy}
                locale={locale}
                labels={t}
                value={manual ?? passport ?? {}}
                optional={!manual && !!current.travelVersion}
                change={changeDocument}
              />
            )}
            {manual && !complete(manual) && <p role="alert">{t.party.incomplete.split(/[。.!]/)[0]}</p>}
            {confirmManual && <p className="w-full">{t.confirmPassportHint}</p>}
            <button
              className="min-h-12 rounded-full bg-primary-solid px-4 text-primary-foreground disabled:opacity-50"
              disabled={!canChange || picking || scanning || (manual ? !complete(manual) : !missing || !current.travelVersion)}
            >
              {name && !onTicket && name + ' · '}
              {confirmManual
                ? t.confirmPassport
                : manual || !missing || !current.travelVersion
                  ? t.verifyPassport
                  : t.usePassport + ' · ' + t.assisted}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
