import {SectionDeadline} from './SectionDeadline';
import {formatDeadlineDate} from './deadlineDate';
import {RegistrationField, useEditor} from './RegistrationField';
import {Checkbox, Field, passportCountryName} from '@hallelujahhomechurch/ui';
import {
  useImperativeHandle,
  type Ref,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type {getMessages} from '@/i18n/messages';
import {complete, completeSplitPassport, isPassportDocument, manualName, nameIssue, passportBlankPart, passportInputKeys, passportIssue, passportWire, type PassportDocument, samePassport, self, validId, type Auth, type Passport} from './annual';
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
  const [single, setSingle] = useState(!!value.passportUnsplitName);
  const hasParts = Boolean(value.passportFamilyName && value.passportGivenName);
  const legacy = value.passportName && (!hasParts || nameIssue(value)) ? value.passportName : '';
  const blank = passportBlankPart(value);
  const invalidName = nameIssue(blank ? {...value, passportNameBlank: blank} : value);
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-4">
      {legacy && <p className="col-span-full text-sm text-muted">
        {t.passportName}: <bdi>{legacy}</bdi> · {t.passportNameUnsplit}
      </p>}
      {single ? <div className="col-span-full">
        <Field label={t.passportName} autoComplete="off" value={value.passportUnsplitName ?? ''}
          isDisabled={disabled} isRequired={!optional}
          isInvalid={!optional && !value.passportUnsplitName}
          onChange={text => change(manualName(value, text))} />
      </div> : (['passportFamilyName', 'passportGivenName'] as const).map(key =>
        <Field key={key} label={t[key]} autoComplete="off" value={value[key] ?? ''}
          isDisabled={disabled}
          isInvalid={!optional && !legacy && invalidName}
          onChange={text => change({...value, passportName: '', passportNameBlank: '', passportUnsplitName: '', [key]: text})} />
      )}
      {!disabled && (
        <div className="col-span-full space-y-1">
          {!single && <p className="text-sm text-muted">{t.passportNameHint}</p>}
          {!single && blank && !invalidName && <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
            <Checkbox checked={value.passportNameBlank === blank}
              onChange={event => change({...value, passportNameBlank: event.target.checked ? blank : ''})} />
            {t.passportBlankConfirm.replace('{field}', blank === 'family' ? t.passportFamilyName : t.passportGivenName)}
          </label>}
          {(value.passportFamilyName || value.passportGivenName || value.passportUnsplitName || legacy) && invalidName && (
            <p role="alert" className="text-sm text-danger">{t.passportNameError}</p>
          )}
          <button type="button" className="min-h-11 text-primary underline" aria-pressed={single}
            onClick={() => {
              if (single && value.passportUnsplitName) change({...value, passportUnsplitName: ''});
              setSingle(!single);
            }}>{t.passportSingleName}</button>
        </div>
      )}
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

export type Status = {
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

function reviewable(passport?: Passport, nameNeedsCorrection?: boolean): passport is PassportDocument {
  return isPassportDocument(passport) && (complete(passport) || nameNeedsCorrection === true);
}

type CurrentStatus = Status & {subjectId: string};
type DocumentView = {status: CurrentStatus; passport?: PassportDocument; restricted?: boolean};
function subscribeVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
}
const foreground = () => !document.hidden;
const serverForeground = () => false;

// The status request authorizes actions. This independent, read-only request
// must match the exact registration before any field becomes visible or editable.
function useDocumentView(status: CurrentStatus | undefined, eventId: string, auth: Auth) {
  const [view, setView] = useState<DocumentView>();
  if (view && view.status !== status) setView(undefined);
  useLayoutEffect(() => {
    if (!status || document.hidden) return;
    const {subjectId, entryId, revision, state} = status;
    const controller = new AbortController();
    const {signal} = controller;
    async function load(status: CurrentStatus) {
      const result = await annualRequest(
        {action: 'annual_ticket_status', eventId, entryId, subjectId, viewPassport: true},
        auth, signal,
      ) as {eventId: string; entryId: string; subjectId: string; revision: string; state: string; passport?: Passport; nameNeedsCorrection?: boolean};
      if (result.eventId !== eventId || result.entryId !== entryId || result.subjectId !== subjectId ||
          result.revision !== revision || result.state !== state || !reviewable(result.passport,result.nameNeedsCorrection))
        throw Error();
      if (!signal.aborted && !document.hidden) setView({status, passport: result.passport});
    }
    load(status).catch((error) => {
      if (!signal.aborted) setView({status, restricted: error?.status === 403});
    });
    return () => controller.abort();
  }, [status, eventId, auth]);
  return status && view?.status === status ? view : undefined;
}

export function PassportValues({value, labels: t, locale}: {value?: Passport; labels: Labels; locale: Locale}) {
  const unsplit = value?.passportUnsplitName || (value?.passportName && !(value.passportFamilyName && value.passportGivenName)
    ? value.passportName : undefined);
  const blank = value?.passportNameBlank;
  return (
    <dl className="divide-y divide-line wrap-anywhere">
      {unsplit && <div className="py-2">
        <dt className="text-muted">{t.passportName} · {t.passportNameUnsplit}</dt>
        <dd className="font-semibold" dir="auto">{unsplit}</dd>
      </div>}
      {passportInputKeys.map((key) => (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-2" key={key}>
          <dt className="text-muted">
            {t[key]}
          </dt>
          <dd className="min-w-0 font-semibold" dir="auto">
            {!value?.[key] ? (
              (key === 'passportFamilyName' && blank === 'family') || (key === 'passportGivenName' && blank === 'given')
                ? t.passportBlank : '—'
            ) : key === 'nationality' || key === 'issuingCountry'
              ? passportCountryName(locale, value[key])
              : value[key]}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type TicketDraft = {passport?: Passport; useSaved?: boolean; version?: string};
export type TicketSave = {
  submit: () => Promise<boolean | undefined>;
  ready: boolean;
};
type Props = {
  photoPreview?:ReactNode;
  photoSupplement?:ReactNode;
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
  readOnly?: boolean;
  blocked?: boolean;
  scopeVersion?: string;
  onVersion?: (version: string | undefined) => void;
  personId?: string;
  onTicket?: (subjectId: string, state: string, until?: string) => void;
  eventId: string;
  entryId: string;
  peer?: import('./peer').Peer;
  peerTicket?: Status;
  refreshPeer?: ()=>void;
  dependent?: string;
  auth: Auth;
  labels: Labels;
};
export function PassportFollowUp(props: Props) {
  return <Ticket key={[props.eventId, props.entryId, props.personId, props.dependent].join('/')} {...props} />;
}

function Ticket({
  card,
  photoPreview,photoSupplement,
  locale,
  resume = 0,
  onTicket,
  rebook,
  awaitingPassport,
  name,
  summary,
  readOnly,
  blocked,
  scopeVersion,
  onVersion,
  personId,
  eventId,
  entryId,
  peer,peerTicket,refreshPeer,
  dependent,
  auth,
  labels: t,
}: Props) {
  const contextMasked = useContext(RegistrationMasked);
  const masked = contextMasked || !!blocked;
  const visible = useSyncExternalStore(subscribeVisibility, foreground, serverForeground);
  const [current, setCurrent] = useState<CurrentStatus>();
  const [verified, setVerified] = useState<{auth: Auth; scopeVersion?: string}>();
  const [disclosure, setDisclosure] = useState<{status: CurrentStatus; open: boolean}>();
  const [retryDocument, setRetryDocument] = useState<CurrentStatus>();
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
  const [editing, setEditing] = useState(false);
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const editor = useEditor(
    editing || filling,
    busy || picking || scanning,
    t.party.discard,
    () => {
      setManual(undefined);
      setEditing(false);
      setFilling(false);
    },
    !!manual && Object.values(manual).some(Boolean),
  );
  const cardBusy = card?.onBusy;
  useLayoutEffect(() => {
    cardBusy?.(picking || scanning);
    return () => cardBusy?.(false);
  }, [cardBusy, picking, scanning]);
  const [lastResume, resumed] = useState(resume);
  const scopeReady = verified?.auth === auth && verified.scopeVersion === scopeVersion;
  useLayoutEffect(() => {
    const id = personId ?? current?.subjectId;
    if (!id || !onTicket) return;
    const state = failed
      ? 'failed'
      : !scopeReady || !current || resume !== lastResume
        ? 'loading'
        : expired && (current.state === 'missing' || current.state === 'returned')
          ? 'closed'
          : current.state;
    onTicket(id, state, current?.until);
    return () => onTicket(id, 'unmounted');
  }, [current, failed, expired, onTicket, personId, resume, lastResume, scopeReady]);
  const peerName=peer?name:undefined;
  const accept = useEffectEvent((info: Status, subjectId: string) => {
    const changed = current &&
      (current.subjectId !== subjectId ||
        current.revision !== info.revision ||
        current.state !== info.state ||
        current.canConfirmPassport !== info.canConfirmPassport ||
        current.agentVersion !== info.agentVersion ||
        current.returnId !== info.returnId ||
        current.travelVersion !== info.travelVersion);
    if (changed) {
      setManual(undefined);
      setEditing(false);
      setFilling(false);
      showRechecked(true);
      setUpdated(false);
    }
    setBusy(false);
    setFailed(false);
    setExpired(!!info.until && !(Date.parse(info.until) > Date.now()));
    const next = {...info, subjectId};
    if (retryDocument && !changed && disclosure?.status === retryDocument) {
      setDisclosure({status: next, open: disclosure.open});
    }
    setRetryDocument(undefined);
    setCurrent(next);
    setVerified({auth, scopeVersion});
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
      if(peer&&(!peerTicket||!dependent))throw Error();
      const fresh=peer&&attempt>0?(await peer.people([subjectId],signal))[0].peerTicket:peerTicket;
      if(peer&&!fresh)throw Error();
      const info = peer ? {...fresh!,participant:peerName} : (await annualRequest(query, auth, signal)) as Status;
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
        setRetryDocument(undefined);
        setManual(undefined);
        setEditing(false);
        setFilling(false);
        setCurrent(undefined);
      }
    });
    return () => {
      controller.abort();
      if(!peer){
        pending.current?.abort();
        pending.current = null;
      }
    };
  }, [peer, peerTicket, peerName, dependent, eventId, entryId, auth, attempt, resume, rebook, masked, personId, scopeVersion]);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[peer]);
  const hidden = masked || !visible || !scopeReady || resume !== lastResume;
  const existing = !dependent && !peer && (current?.state === 'ready' || current?.state === 'review');
  const canView = !hidden && !summary && existing;
  // Prefetch is not disclosure. Closing the details clears the envelope and
  // suppresses another prefetch until a new review or a fresh expansion.
  const intent = canView && disclosure?.status === current ? disclosure : undefined;
  if (disclosure && !intent) setDisclosure(undefined);
  const requested = canView && (!!card || intent?.open === true);
  const view = useDocumentView(canView && intent?.open !== false && retryDocument !== current ? current : undefined, eventId, auth);
  const passport = requested ? view?.passport : undefined;
  const canChange = !readOnly && (!existing || !!passport);
  const version =
    current && [current.revision, current.agentVersion, current.returnId, current.travelVersion, current.state, current.canConfirmPassport].join('/');
  const editableVersion = !readOnly && !hidden && !summary && !expired ? version : undefined;
  useLayoutEffect(() => {
    onVersion?.(editableVersion);
    return () => onVersion?.(undefined);
  }, [onVersion, editableVersion]);
  const stale = !!card?.draft.version && card.draft.version !== version;
  const correction = card?.draft.passport;
  useImperativeHandle(card?.saveRef, () => ({
    ready:
      !!current &&
      canChange &&
      !busy &&
      !scanning &&
      !picking &&
      !expired &&
      !stale &&
      !hidden &&
       (correction ? complete(correction) : !!card?.draft.useSaved && !!current.travelVersion),
    submit: () => save(correction),
  }));
  async function save(manualValue = manual) {
    const manual = manualValue;
    if (
      document.hidden ||
      hidden ||
      picking ||
      scanning ||
      expired ||
      resume !== lastResume ||
      !current ||
      !canChange ||
      stale ||
      pending.current ||
      (current.until && !(Date.parse(current.until) > Date.now()))
    )
      return;
    const {subjectId, revision, travelVersion, canConfirmPassport} = current;
    if (current.state !== 'missing' && current.state !== 'returned' && !editing && !card?.editing) return;
    if (manual ? !complete(manual) || samePassport(manual, passport)
      : !validId(travelVersion) || (current.state !== 'missing' && current.state !== 'returned')) return;
    // A complete spelling without verified name components goes to the office.
    const confirmManual = canConfirmPassport && completeSplitPassport(manual);
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      if(peer&&(!manual||!dependent||travelVersion))throw Error();
      const result = peer ? await peer.passport(subjectId,{revision,returnId:current.returnId,passport:passportWire(manual)},controller.signal) : (await annualRequest(
        {
          eventId,
          entryId,
          subjectId,
          revision,
          ...(current.agentVersion ? {agentVersion: current.agentVersion} : {}),
          ...(current.returnId ? {returnId: current.returnId} : {}),
          delegateToOffice: true,
          ...(confirmManual ? {passportConfirmed: true} : {}),
          ...(manual
            ? {action: 'annual_ticket_manual', passport: passportWire(manual)}
            : {action: 'annual_ticket_amend', travelVersion}),
        },
        auth,
        controller.signal,
      )) as Status;
      if (
        result.entryId !== entryId ||
        !validId(result.revision) ||
        result.revision === revision ||
        (result.state !== 'review' && !(confirmManual && result.state === 'ready'))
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
        setUpdated(true);
        showRechecked(false);
        return true;
      }
    } catch {
      if (!controller.signal.aborted) {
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
  const isolatedPhoto = (photoPreview || photoSupplement) && <div className="flex flex-wrap items-center justify-between gap-2">
    <div className="flex items-center gap-2"><h4 className="text-lg font-bold">{t.passportTitle}</h4>{photoPreview}</div>{photoSupplement}
  </div>;
  if (failed)
    return (
      <>{isolatedPhoto}<div role="alert">
        {t.party.passportError}{' '}
        <button
          type="button"
          className="min-h-11 text-primary underline"
          onClick={() => {
            if(peer)refreshPeer?.();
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
      </div></>
    );
  if (!current || !scopeReady) return <>{isolatedPhoto}<p role="status">{t.loading}</p></>;
  const missing = current.state === 'missing' || current.state === 'returned';
  const returned = current.state === 'returned' && !awaitingPassport;
  const action = card ? (missing ? t.passportSupplement : t.passportChange) :
    missing ? (returned ? t.party.fix : t.party.fill) : t.party.edit;
  const show = filling || editing;
  const subject = name || current.participant;
  function open() {
    if (!editor.start() || show) return;
    setUpdated(false);
    showRechecked(false);
    if (missing) setFilling(true);
    else setEditing(true);
  }
  if (summary && !missing && !show && !updated && !rechecked && !photoPreview && !photoSupplement) return null;
  const disclosureButton = canView && (!card?.editing || !requested) && (
    <button type="button" className="min-h-11 font-semibold text-primary" aria-expanded={requested}
      onClick={() => setDisclosure({status: current, open: !requested})}>
      {requested ? t.concealPassport : t.revealPassport}
    </button>
  );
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
        card ? 'space-y-3' : onTicket ? 'space-y-2 border-t border-line py-2' : 'space-y-3 rounded-xl border border-line p-4'
      }
    >
      {!onTicket && current.participant && <h3 className="font-semibold">{current.participant}</h3>}
      {rechecked && <p role="alert">{t.party.reconnect}</p>}
      {updated && !card && <p role="status">{t.originalEntry}</p>}
      {card && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2"><h4 className="text-lg font-bold">{t.passportTitle}</h4>{photoPreview}</div>
          {photoSupplement}
          {card.editing && <strong className="text-primary">{t.editingCard}</strong>}
          {!readOnly && !expired && !card.editing && (missing || !summary && existing && !!passport) && (
            <button type="button" data-section-action
              className="min-h-11 min-w-12 font-semibold text-primary disabled:opacity-50"
              disabled={!summary && !canChange} onClick={card.open}
              aria-label={[action, subject, t.passportTitle].filter(Boolean).join(' · ')}>
              {action}
            </button>
          )}
        </div>
      )}
      {card && (missing || existing) && !expired && (
        <SectionDeadline labels={t} locale={locale} until={current.until} label={missing ? t.due : undefined} />
      )}
      {!card && disclosureButton}
      <div className={card?.editing && existing ? 'sr-only' : card && missing ? 'rounded-xl border border-amber-500 bg-amber-500/10 p-3' : ''}>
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
                ? t.passportOverdue
                : returned
                  ? t.party.returned
                  : t.passportPending
              : t.passportProvided}
          </p>
          {!card && current.until && !expired && (
            <p className="text-sm text-muted">
              {missing ? t.due : t.party.editUntil} ·{' '}
              {formatDeadlineDate(locale, Date.parse(current.until))}
            </p>
          )}
        </RegistrationField>
      </div>
      {existing && requested && !summary && !hidden && !passport && (
        view ? (
          <div role="alert">
            {view.restricted ? t.passportRestricted : t.passportUnavailable}{' '}
            <button type="button" className="min-h-11 font-semibold text-primary underline"
              onClick={() => {
                setRetryDocument(current);
                retry((n) => n + 1);
              }}>
              {t.retry}
            </button>
          </div>
        ) : <p role="status">{t.passportDetailsLoading}</p>
      )}
      {card && missing && !summary && !hidden && !card.editing && <PassportValues labels={t} locale={locale} />}
      {passport && ((!card?.editing && !editing) || expired || stale) && (
        <PassportValues value={passport} labels={t} locale={locale} />
      )}
      {expired && <p className="text-sm text-muted">{t.passportClosed}</p>}
      {dependent && !missing && !summary && <p className="text-sm text-muted">{t.familyPassportPrivate}</p>}
      {card?.editing && !expired && (
        <div className="space-y-3">
          {stale && <p role="alert">{t.party.reconnect}</p>}
          {canChange && !stale && (
            <strong className="sr-only">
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
                  {correction && <p className="text-sm text-muted">{t.passportSaveHint}</p>}
                  {correction && !complete(correction) && <p role="alert">{t.party.incomplete}</p>}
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
            {manual && <p className="w-full">{t.passportSaveHint}</p>}
            <button
              className="min-h-12 rounded-full bg-primary-solid px-4 text-primary-foreground disabled:opacity-50"
              disabled={!canChange || picking || scanning || (manual ? !complete(manual) : !missing || !current.travelVersion)}
            >
              {name && !onTicket && name + ' · '}
              {manual || !missing || !current.travelVersion ? t.emergency.save : t.usePassport + ' · ' + t.assisted}
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
