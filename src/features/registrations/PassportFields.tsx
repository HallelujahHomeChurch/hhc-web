import {Field} from '@hallelujahhomechurch/ui';
import {useContext, useEffect, useLayoutEffect, useEffectEvent, useRef, useState} from 'react';
import type {getMessages} from '@/i18n/messages';
import {complete, passportIssue, passportKeys, self, validId, type Auth, type Passport} from './annual';
import {PassportCountrySelect} from './PassportCountrySelect';
import {RegistrationDate, RegistrationMasked} from './RegistrationControls';
import {PassportScan} from './PassportScan';
import type {Locale} from '@/i18n/locales';
import {annualRequest} from './annualTransport';

export type Labels = ReturnType<typeof getMessages>['registrations'];
// Keep the typed punctuation and spacing while editing. Only the two API fields leave the form.
function splitName(text: string) {
  const parts = text.split(/[,，]/);
  if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim())
    return {passportFamilyName: text, passportGivenName: ''};
  return {passportFamilyName: parts[0].trim(), passportGivenName: parts[1].trim()};
}

export function PassportFields({
  locale,
  labels: t,
  saved = false,
  optional = false,
  disabled,
  value,
  change,
}: {
  locale: Locale;
  labels: Labels;
  saved?: boolean;
  optional?: boolean;
  disabled?: boolean;
  value: Passport;
  change: (p: Passport) => void;
}) {
  const masked = useContext(RegistrationMasked);
  const [draft, setDraft] = useState('');
  const parts = splitName(draft);
  const {passportFamilyName: family, passportGivenName: given} = value;
  const name = parts.passportFamilyName === family && parts.passportGivenName === given
    ? draft : [family, given].filter(Boolean).join(', ');
  const invalidName = passportIssue('passportFamilyName', family) || passportIssue('passportGivenName', given);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={t.passportName} autoComplete="off" value={name} isDisabled={disabled}
        isRequired={!optional} isInvalid={!optional && invalidName}
        placeholder={saved ? '••••••' : 'LIN, YI-EN'}
        description={name && invalidName ? t.passportNameHint : undefined}
        onChange={(text) => {
          setDraft(text);
          change({...value, ...splitName(text)});
        }} />
      <Field label={t.passportNumber} autoComplete="off" value={value.passportNumber ?? ''}
        isDisabled={disabled} isRequired={!optional}
        isInvalid={!optional && passportIssue('passportNumber', value.passportNumber)}
        placeholder={saved ? '••••••' : undefined}
        onChange={(passportNumber) => change({...value, passportNumber})} />
      <RegistrationDate labels={t} label={t.passportExpiry} value={value.passportExpiry} required={!optional}
        invalid={!optional && passportIssue('passportExpiry', value.passportExpiry)} saved={saved} disabled={disabled}
        onChange={(passportExpiry) => change({...value, passportExpiry})} />
      {!masked && (['nationality', 'issuingCountry'] as const).map((key) => (
        <PassportCountrySelect
          key={key}
          locale={locale}
          labels={t}
          label={t[key]}
          value={value[key]}
          saved={saved}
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
  return info.canConfirmPassport === true && !info.agentVersion && !info.returnId && !info.participant &&
    info.state !== 'returned' && (!info.until || Date.parse(info.until) > Date.now());
}

function reviewable(passport?: Passport): passport is Required<Passport> {
  return !!passport && Object.keys(passport).length === passportKeys.length &&
    passportKeys.every((key) => typeof passport[key] === 'string') && complete(passport);
}

type Props = {
  locale: Locale;
  resume?: number;
  rebook?: boolean;
  awaitingPassport?: boolean;
  name?: string;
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
  locale,
  resume = 0,
  onTicket,
  rebook,
  awaitingPassport,
  name,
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
  const [editing, setEditing] = useState(false);
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const [lastResume, resumed] = useState(resume);
  useLayoutEffect(() => {
    const id = personId ?? current?.subjectId;
    if (!id || !onTicket) return;
    const state = failed ? 'failed' : !current || resume !== lastResume ? 'loading'
      : expired && (current.state === 'missing' || current.state === 'returned') ? 'closed' : current.state;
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
      showRechecked(true);
      setUpdated(false);
    }
    setBusy(false);
    setFailed(false);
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
      let preview = !dependent;
      const info = (await annualRequest(
        preview ? {...query, includePassport: true} : query, auth, signal,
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
      const canConfirmPassport = preview && allowsConfirmation(info);
      const passport = canConfirmPassport && info.state === 'review' && reviewable(info.passport)
        ? info.passport : undefined;
      if (!signal.aborted) accept({...info, canConfirmPassport, passport}, subjectId);
    }
    load().catch(() => {
      if (!signal.aborted) {
        setFailed(true);
        setManual(undefined);
        setEditing(false);
        setCurrent(undefined);
      }
    });
    return () => {
      controller.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [dependent, eventId, entryId, auth, attempt, resume, rebook, masked]);
  async function save(confirmExisting = false) {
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
      if (editing || !canConfirmPassport || current.state !== 'review' || !reviewable(current.passport)) return;
    } else {
      if (current.state !== 'missing' && current.state !== 'returned' && !editing) return;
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
          : result.revision === revision || (result.state !== 'review' && !(confirmManual && result.state === 'ready')))
      )
        throw Error();
      if (!controller.signal.aborted) {
        setManual(undefined);
        setCurrent({
          ...result, subjectId, participant: current.participant, passport: undefined,
          canConfirmPassport: canConfirmPassport && allowsConfirmation(result),
        });
        // A saved-version amendment has not shown its actual document yet.
        if (canConfirmPassport && !manual && !confirmExisting) retry((n) => n + 1);
        setEditing(false);
        setUpdated(true);
        showRechecked(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setCurrent(undefined);
        setManual(undefined);
        setEditing(false);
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
            setCurrent(undefined);
            setFailed(false);
            retry((n) => n + 1);
          }}
        >
          {t.retry}
        </button>
      </div>
    );
  if (!current) return <p>{t.loading}</p>;
  // Keep the file input mounted while the camera takes over. Remove the
  // document preview until the resumed session revalidates this revision.
  const hidden = masked || resume !== lastResume;
  const passport = hidden ? undefined : current.passport;
  const confirmManual = manual && current.canConfirmPassport;

  return (
    <section hidden={hidden} data-sentry-block data-sentry-mask className={onTicket ? "space-y-2 border-t border-line py-2" : "space-y-3 rounded-xl border border-line p-4"}>
      {!onTicket && current.participant && <h3 className="font-semibold">{current.participant}</h3>}
      {rechecked && <p role="alert">{t.party.reconnect}</p>}
      {updated && <p role="status">{t.originalEntry}</p>}
      {current.state === 'returned' && !awaitingPassport && <p role="status">{t.party.returned}</p>}
      {current.until && !expired && (editing || current.state === 'missing' || current.state === 'returned') && (
        <p>
          {editing ? t.party.editUntil : t.due} · {new Date(current.until).toLocaleString(locale, {timeZone: 'Asia/Taipei'})}
        </p>
      )}
      {expired || (current.state !== 'missing' && current.state !== 'returned' && !editing) ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p>
            {current.state === 'missing' || current.state === 'returned'
              ? t.passportTitle + ' · ' + t.closed
              : current.state === 'review'
                ? t.reviewPassport
                : t.readyPassport}
          </p>
          {!expired && passport && (
            <>
              <dl className="grid w-full gap-3 wrap-anywhere sm:grid-cols-2">
                <div>
                  <dt className="text-sm text-muted">{t.passportName}</dt>
                  <dd>{passport.passportFamilyName}, {passport.passportGivenName}</dd>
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
            </>
          )}
          {!expired && (
            <button
              type="button"
              disabled={busy}
              className="min-h-11 text-sm font-semibold text-primary underline underline-offset-4"
              onClick={() => {
                setEditing(true);
                setUpdated(false);
                showRechecked(false);
                setManual({});
              }}
            >
              {t.amendPassport}
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy} className="grid gap-4">
            <legend className="pb-2 font-semibold">{name && name + ' · '}{editing ? t.amendPassport : t.updatePassport}</legend>
            {editing && <button type="button" className="min-h-11 justify-self-start text-primary underline"
              onClick={() => {setManual(undefined); setEditing(false);}}>{t.party.back}</button>}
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
              saved={!manual && !!current.travelVersion}
              optional={!manual && !!current.travelVersion}
              change={(value) => setManual(Object.values(value).some((v) => v.trim()) ? value : undefined)}
            />
            {manual && !complete(manual) && <p role="alert">{t.party.incomplete.split(/[。.!]/)[0]}</p>}
            {confirmManual && <p className="w-full">{t.confirmPassportHint}</p>}
            <button
                className="min-h-12 rounded-full bg-primary-solid px-4 text-primary-foreground disabled:opacity-50"
                disabled={picking || scanning || (manual ? !complete(manual) : !current.travelVersion)}
              >
                {name && name + ' · '}{confirmManual ? t.confirmPassport : manual || !current.travelVersion ? t.verifyPassport : t.usePassport + ' · ' + t.assisted}
              </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
