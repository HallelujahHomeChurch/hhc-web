import {RegistrationField, useEditor} from './RegistrationField';
import {Button, Checkbox, Field} from '@hallelujahhomechurch/ui';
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
import {complete, passportIssue, passportKeys, self, validId, type Auth, type Passport} from './annual';
import {PassportCountrySelect} from './PassportCountrySelect';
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
  passport?: Passport;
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

export type TicketDraft = {passport?: Passport; useSaved?: boolean; confirmed?: boolean; version?: string};
export type TicketSave = {submit: () => Promise<boolean | undefined>; ready: boolean};
type Props = {
  card?: {
    editing: boolean;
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
  return <Ticket key={[props.eventId, props.entryId, props.dependent].join('/')} {...props} />;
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
  const [current, setCurrent] = useState<Status & {subjectId: string}>();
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
      setCurrent((value) => value && {...value, passport: undefined});
    },
    !!manual && Object.values(manual).some(Boolean),
  );
  const previewCard = !!card?.editing && current?.state === 'review' && !!current.canConfirmPassport;
  // Only entering a reviewable self record needs another read. A rejected
  // preview must not generate a loop of automatic fallback requests.
  const [previewSession, setPreviewSession] = useState(false);
  if (!card?.editing && previewSession) setPreviewSession(false);
  if (previewCard && !previewSession) setPreviewSession(true);

  const previewRequested = useEffectEvent(() => reviewing || previewCard);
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
        current.agentVersion !== info.agentVersion ||
        current.returnId !== info.returnId ||
        current.travelVersion !== info.travelVersion)
    ) {
      setManual(undefined);
      setEditing(false);
      setFilling(false);
      showRechecked(true);
      setUpdated(false);
    }
    if (!info.passport) setReviewing(false);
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
      const requested = !dependent && previewRequested();
      let preview = requested;
      const info = (await annualRequest(
        preview ? {...query, includePassport: true} : query,
        auth,
        signal,
      ).catch((error) => {
        // Older services reject the additional read field. Never replay a write.
        signal.throwIfAborted();
        if (!preview || error?.status !== 400) throw error;
        preview = false;
        return annualRequest(query, auth, signal);
      })) as Status;
      if (
        info.entryId !== entryId ||
        !validId(info.revision) ||
        !['missing', 'returned', 'review', 'ready'].includes(info.state) ||
        (info.state === 'returned' && !validId(info.returnId)) ||
        (dependent && !rebook && !info.participant && !validId(info.agentVersion) && !validId(info.returnId))
      )
        throw Error();
      const canConfirmPassport = !dependent && allowsConfirmation(info);
      const passport =
        preview && canConfirmPassport && info.state === 'review' && reviewable(info.passport)
          ? info.passport
          : undefined;
      // A legacy or incomplete preview must leave manual correction available.
      const reviewUnavailable = requested && info.state === 'review' && !passport;
      if (!signal.aborted && reviewUnavailable) showRechecked(true);
      if (!signal.aborted)
        accept({...info, canConfirmPassport: canConfirmPassport && !reviewUnavailable, passport}, subjectId);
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
  }, [dependent, eventId, entryId, auth, attempt, resume, rebook, masked, previewSession]);
  const version =
    current && [current.revision, current.agentVersion, current.returnId, current.travelVersion].join('/');
  const stale = !!card?.draft.version && card.draft.version !== version;
  const correction = card?.draft.passport;
  const needsConfirmation = current?.canConfirmPassport && (correction || current.passport);
  useImperativeHandle(card?.saveRef, () => ({
    ready:
      !!current &&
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
          : !!current.passport),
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
      pending.current ||
      (current.until && !(Date.parse(current.until) > Date.now()))
    )
      return;
    const {subjectId, revision, travelVersion, canConfirmPassport} = current;
    if (confirmExisting) {
      if (editing || !canConfirmPassport || current.state !== 'review' || !reviewable(current.passport))
        return;
    } else {
      if (current.state !== 'missing' && current.state !== 'returned' && !editing && !card?.editing) return;
      if (manual ? !complete(manual) : !validId(travelVersion)) return;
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
          passport: undefined,
          canConfirmPassport: canConfirmPassport && allowsConfirmation(result),
        });
        // A saved-version amendment has not shown its actual document yet.
        if (canConfirmPassport && !manual && !confirmExisting) retry((n) => n + 1);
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
  // Keep the file input mounted while the camera takes over. Remove the
  // document preview until the resumed session revalidates this revision.
  const hidden = masked || resume !== lastResume;
  const passport = hidden || !reviewing ? undefined : current.passport;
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
    else if (review) {
      setReviewing(true);
      setBusy(true);
      retry((n) => n + 1);
    } else {
      setEditing(true);
      setManual({});
    }
  }
  if (summary && !missing && !review && !show && !updated && !rechecked) return null;
  const confirmManual = manual && current.canConfirmPassport;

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
      {card && <h4 className="text-lg font-bold">{t.passportTitle}</h4>}
      <div className={card && missing ? 'rounded-xl border border-amber-500 bg-amber-500/10 p-3' : ''}>
        <RegistrationField
          label={card ? '' : t.passportTitle}
          action={action}
          name={subject}
          expanded={show}
          open={expired || card ? undefined : open}
          primary={missing}
          disabled={busy}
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
        {card && !expired && !card.editing && (missing || review) && (
          <Button
            className="w-full"
            onPress={card.open}
            aria-label={[action, subject, t.passportTitle].filter(Boolean).join(' · ')}
          >
            <span>{action}</span> {t.passportTitle}
          </Button>
        )}
      </div>
      {card?.editing && !expired && (
        <div className="space-y-3">
          {stale && <p role="alert">{t.party.reconnect}</p>}
          <strong>
            {subject} · {missing ? (returned ? t.party.returned : t.updatePassport) : t.amendPassport}
          </strong>
          {previewCard && !current.passport ? (
            <p role="status">{t.loading}</p>
          ) : (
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
                    value={correction ?? current.passport}
                    local={t.party}
                    onPicking={setPicking}
                    onBusy={setScanning}
                    onFields={(fields) =>
                      card.change({version, passport: {...(correction ?? current.passport), ...fields}})
                    }
                  />
                  <PassportFields
                    disabled={card.busy || busy || stale}
                    locale={locale}
                    labels={t}
                    value={correction ?? current.passport ?? {}}
                    optional={!correction}
                    change={(passport) =>
                      card.change(Object.values(passport).some((v) => v.trim()) ? {passport, version} : {})
                    }
                  />
                  {correction && <p className="text-sm text-muted">{t.verifyPassport}</p>}
                  {correction && !complete(correction) && <p role="alert">{t.party.incomplete}</p>}
                  {needsConfirmation && (
                    <label className="flex min-h-11 items-center gap-2">
                      <Checkbox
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
      {!expired && reviewing && !passport && <p role="status">{t.loading}</p>}
      {!expired && passport && (
        <>
          <p className="font-semibold">
            {subject && subject + ' · '}
            {t.reviewPassport}
          </p>
          <dl className="grid w-full gap-3 wrap-anywhere sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted">{t.passportName}</dt>
              <dd>
                {passport.passportFamilyName}, {passport.passportGivenName}
              </dd>
            </div>
            {(['passportNumber', 'passportExpiry', 'nationality', 'issuingCountry'] as const).map((key) => (
              <div key={key}>
                <dt className="text-sm text-muted">{t[key]}</dt>
                <dd>{passport[key]}</dd>
              </div>
            ))}
          </dl>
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
              setCurrent({...current, passport: undefined});
              setEditing(true);
              setManual({});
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
            {!manual && current.travelVersion && <p>{t.savedPassport}</p>}
            <PassportScan
              key={[current.revision, current.agentVersion, current.returnId, current.travelVersion].join(
                '/',
              )}
              locale={locale}
              value={manual}
              local={t.party}
              onPicking={setPicking}
              onBusy={setScanning}
              onFields={(fields) => setManual((previous) => ({...previous, ...fields}))}
            />
            <PassportFields
              disabled={busy}
              locale={locale}
              labels={t}
              value={manual ?? {}}
              optional={!manual && !!current.travelVersion}
              change={(value) => setManual(Object.values(value).some((v) => v.trim()) ? value : undefined)}
            />
            {manual && !complete(manual) && <p role="alert">{t.party.incomplete.split(/[。.!]/)[0]}</p>}
            {confirmManual && <p className="w-full">{t.confirmPassportHint}</p>}
            <button
              className="min-h-12 rounded-full bg-primary-solid px-4 text-primary-foreground disabled:opacity-50"
              disabled={picking || scanning || (manual ? !complete(manual) : !current.travelVersion)}
            >
              {name && !onTicket && name + ' · '}
              {confirmManual
                ? t.confirmPassport
                : manual || !current.travelVersion
                  ? t.verifyPassport
                  : t.usePassport + ' · ' + t.assisted}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
