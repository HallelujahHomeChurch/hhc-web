'use client';

import {ReportScan} from './RegistrationFeedback';
import {flushSync} from 'react-dom';
import {base64url} from 'jose';
import {PassportPhotoField, PassportScanReview} from '@hallelujahhomechurch/ui/passport';
import {useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {ProductLocale} from '@/i18n/locales';
import {keepScannedName, passportInputKeys, passportNameKeys, samePassport, type Passport} from './passport';
import type {Labels} from './PassportFields';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import type {PassportLighting, ScanScope} from './ocr/passport-scan';
import {copy, lightingCopy, partialCopy, retainedCopy, scanCopy} from './ocr/copy';
import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';

type Props = {
  locale: ProductLocale;
  value?: Passport;
  replaceable?: Passport;
  hidden?: boolean;
  disabled?: boolean;
  eventPhoto?: boolean;
  scanConsent?: boolean;
  onBehalf?: boolean;
  photoActions?: ReactNode;
  memberUpload?: {
    required: boolean;
    disabled: boolean;
    selected?: 'file' | 'member';
    actions: ReactNode;
    removeMemberPhoto: () => void;
  };
  labels?: Labels;
  onBusy: (busy: boolean) => void;
  onPicking: (picking: boolean) => void;
} & ({photoOnly: true; scope?: ScanScope} | {scope: ScanScope; photoOnly?: boolean}) & (
  | {
      local?: never;
      onPhoto: (photo: string | undefined, fields?: Passport) => void;
      onSelected: () => boolean;
      onRead?: (values: Passport) => void;
      onRemoveFields?: (remaining: Passport) => void;
    }
  | {local: Labels['party']; onFields: (fields: Passport) => void}
);
type Job = {controller: AbortController; edited: Set<keyof Passport>; restoring: boolean; reading: boolean; start?: () => void; automatic?: boolean};

async function recognize(file: File, controller: AbortController, onUnreadable: (issue: PassportLighting) => void,
  scope: ScanScope, image?: string) {
  const {signal} = controller;
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    const scan = import('./ocr/passport-scan').then(({scanPassport}) => scanPassport(file, signal, onUnreadable, scope, image));
    // A token refresh may still be pending when the scan deadline expires.
    const stopped = new Promise<undefined>((resolve) => {
      signal.addEventListener('abort', () => resolve(undefined), {once: true});
    });
    return await Promise.race([scan, stopped]);
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

export function PassportScan(props: Props) {
  const [choose, hint, working, ready, manual, invalid, remove] = copy[props.locale];
  const member = props.memberUpload;
  const scan = scanCopy[props.locale];
  const permission = useId();
  // Only the overseas checkbox explicitly covers acting for another person.
  const automatic = !props.local && props.scanConsent === true &&
    (!props.onBehalf || !!props.scope && 'Group' in props.scope);
  const memberCopy = memberPhotoCopy[props.locale];
  const [status, setStatus] = useState<PassportLighting | 'idle' | 'busy' | 'offer' | 'reading' | 'ready' | 'selected' | 'partial' | 'manual' | 'invalid' | 'retained' | 'unchanged'>('idle');
  if (props.photoOnly && (status === 'glare' || status === 'shadow' || status === 'manual' || status === 'partial' || status === 'ready')) {
    setStatus('selected');
  }
  const stopReading = props.photoOnly || props.hidden || props.disabled || member?.disabled;
  if ((status === 'reading' || status === 'offer') && stopReading) setStatus(props.local ? 'idle' : 'selected');
  const showNotice = !props.photoOnly && status !== 'offer' && status !== 'reading' && status !== 'busy';
  const compact = !!member?.selected || status === 'busy';
  const [proposal, propose] = useState<{before: Passport; changes: Passport}>();
  const t = props.labels;
  const visible = proposal && !stopReading && samePassport(proposal.before, props.value);
  if (proposal && !visible) propose(undefined);
  const latest = useRef(props);
  const active = useRef<Job | undefined>(undefined);
  const deferredPhoto = useRef<File | undefined>(undefined);
  const attached = useRef<Passport | undefined>(undefined);
  useLayoutEffect(() => {
    const before = latest.current.value ?? {};
    const after = props.value ?? {};
    // Deferring passport entry discards the suggestions but keeps the photo.
    if (props.photoOnly && attached.current && !latest.current.photoOnly) attached.current = {};
    const job = active.current;
    const revoked = latest.current.scanConsent && !props.scanConsent;
    if (job && revoked) job.automatic = false;
    // The unpressed offer is still local. Cancel any request already started,
    // including an explicit scan that was authorized separately.
    if (job?.reading && (stopReading || (revoked && !job.start))) {
      active.current = undefined;
      job.controller.abort();
      if (revoked) setStatus(props.local ? 'idle' : 'selected');
    } else if (job && !latest.current.hidden && !props.hidden) {
      // Remember typed values even if the applicant clears them before OCR ends.
      for (const key of Object.keys(after) as (keyof Passport)[]) {
        // Removing the prior photo restores the member copy in the first render after replacement.
        if (job.restoring && after[key] === props.replaceable?.[key]) continue;
        if (after[key] !== before[key]) job.edited.add(key);
      }
      job.restoring = false;
    }
    latest.current = props;
  }, [props, stopReading]);
  useLayoutEffect(() => {
    return () => {
      if (active.current) {
        active.current.controller.abort();
        active.current = undefined;
        latest.current.onBusy(false);
      }
    };
  }, []);

  function detach() {
    const current = latest.current;
    const previous = attached.current;
    if (current.local) return;
    // After a retry the form still owns the file, but this scanner has remounted.
    if (!previous) {
      if (current.memberUpload?.selected === 'file') current.onPhoto(undefined);
      return;
    }
    attached.current = undefined;
    if (current.onRemoveFields) {
      const remaining = {...current.value};
      const nameEdited = passportNameKeys.some(key => remaining[key] !== previous[key]);
      for (const key of passportInputKeys) {
        if (nameEdited && passportNameKeys.some(part => part === key)) continue;
        if (previous[key] && previous[key] === remaining[key]) delete remaining[key];
      }
      current.onRemoveFields(remaining);
    }
    current.onPhoto(undefined);
  }

  function cancelReading() {
    propose(undefined);
    deferredPhoto.current = undefined;
    active.current?.controller.abort();
    active.current = undefined;
    latest.current.onBusy(false);
  }

  function rejectReplacement() {
    if (!props.local && !props.onSelected()) return;
    cancelReading();
    setStatus(attached.current ? 'retained' : 'idle');
  }

  function receive(file: File) {
    if (latest.current.hidden) deferredPhoto.current = file;
    else void select(file);
  }

  async function select(source: File) {
    if (!latest.current.local && !latest.current.onSelected()) return;
    active.current?.controller.abort();
    propose(undefined);
    const job: Job = {controller: new AbortController(), edited: new Set(), restoring: false, reading: false,
      automatic: showNotice && automatic};
    active.current = job;
    latest.current.onBusy(true);
    setStatus('busy');
    try {
      const file = await preparePassportPhoto(source, job.controller.signal);
      if (active.current !== job) return;
      // Only photo preparation blocks submission. OCR may finish after the user submits.
      let image: string | undefined;
      if (!latest.current.local) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        try {
          if (active.current !== job) return;
          image = base64url.encode(bytes);
        } finally {
          bytes.fill(0);
        }
        if (attached.current) {
          job.restoring = true;
          flushSync(detach);
          if (active.current !== job) return;
        }
        latest.current.onPhoto(image, undefined);
        attached.current = {};
        if (latest.current.photoOnly) {
          setStatus('selected');
          return;
        }
      }
      const scope = latest.current.scope;
      if (!scope || latest.current.hidden || latest.current.disabled || latest.current.memberUpload?.disabled) {
        setStatus(latest.current.local ? 'idle' : 'selected');
        return;
      }
      job.reading = true;
      latest.current.onBusy(false);
      // Consent must already have been visible at selection. A later checkbox
      // change alone must never send a previously selected photo.
      if (!job.automatic || !latest.current.scanConsent) {
        setStatus('offer');
        await new Promise<void>((resolve) => {
          job.start = () => { job.start = undefined; resolve(); };
          job.controller.signal.addEventListener('abort', () => resolve(), {once: true});
        });
        if (active.current !== job) return;
      }
      setStatus('reading');
      let failure: PassportLighting | 'manual' = 'manual';
      const result = await recognize(file, job.controller, issue => { failure = issue; }, scope, image);
      if (active.current !== job) return;
      if (!result) {
        setStatus(failure);
        return;
      }
      const outcome = (!result.family || !result.given) ? 'partial' : 'ready';
      const fields: Passport = {};
      const values: Passport = {
        passportFamilyName: result.family,
        passportGivenName: result.given,
        passportNumber: result.number,
        passportExpiry: result.expiry,
        nationality: result.nationality,
        issuingCountry: result.issuer,
      };
      for (const key of Object.keys(values) as (keyof Passport)[]) {
        const current = latest.current.value?.[key];
        // A manually cleared field is also an edit to an existing document.
        if (latest.current.local && latest.current.replaceable &&
            current !== latest.current.replaceable[key]) continue;
        if (values[key] && !job.edited.has(key) && (current === undefined || current === latest.current.replaceable?.[key]))
          fields[key] = values[key];
      }
      // The pair belongs to the scanned passport. Keep both out of a form
      // whose printed name the applicant has already entered or edited.
      if (passportNameKeys.some(key => job.edited.has(key) ||
        (latest.current.value?.[key] !== undefined && latest.current.value[key] !== latest.current.replaceable?.[key]))) {
        for (const key of passportNameKeys) delete fields[key];
      }
      keepScannedName(fields, latest.current.local ? undefined : latest.current.replaceable);
      if (latest.current.local) {
        const {value = {}, replaceable, labels, onFields} = latest.current;
        // Keep the pair intact in the proposal, even if one part is unchanged.
        if (fields.passportFamilyName === value.passportFamilyName && fields.passportGivenName === value.passportGivenName)
          for (const key of passportNameKeys) delete fields[key];
        if (fields.passportFamilyName && fields.passportGivenName && value.passportNameBlank)
          fields.passportNameBlank = '';
        for (const key of passportInputKeys)
          if (key !== 'passportFamilyName' && key !== 'passportGivenName' && fields[key] === value[key]) delete fields[key];
        if (!Object.keys(fields).length) {
          setStatus('unchanged');
        } else if (replaceable && labels) {
          propose({before: value, changes: fields});
          setStatus(outcome === 'partial' ? 'partial' : 'idle');
        } else {
          onFields(fields);
          setStatus(outcome);
        }
        return;
      }
      if (image && Object.keys(fields).length) latest.current.onPhoto(image, fields);
      latest.current.onRead?.(values);
      attached.current = fields;
      setStatus(outcome);
    } catch {
      if (active.current === job) setStatus(attached.current ? 'retained' : 'invalid');
    } finally {
      if (active.current === job) {
        active.current = undefined;
        if (!job.reading) latest.current.onBusy(false);
      }
    }
  }

  // A mobile camera may deliver its file before the resumed registration
  // has been checked. Changing the revision remounts this component.
  const resumePhoto = useEffectEvent((photo: File) => select(photo));
  useEffect(() => {
    if (props.hidden || !deferredPhoto.current) return;
    const photo = deferredPhoto.current;
    deferredPhoto.current = undefined;
    void resumePhoto(photo);
  }, [props.hidden]);

  const report = useContext(ReportScan);
  const stage = status === 'reading' || status === 'busy' ? 'reading'
    : status === 'partial' || status === 'ready' || status === 'unchanged' ? 'review' : 'idle';
  useLayoutEffect(() => {
    if (props.photoOnly) return;
    report(stage);
    return () => report('idle');
  }, [report, stage, props.photoOnly]);

  const removable = member ? !!member.selected || status === 'busy'
    : status === 'busy' || status === 'offer' || status === 'reading' || (!props.local && ['ready', 'selected', 'partial', 'manual', 'glare', 'shadow', 'retained'].includes(status));
  const message = {
    idle: '',
    busy: memberCopy.preparing,
    offer: '',
    reading: '',
    selected: member ? '' : photoCopy[props.locale][8],
    ready: member ? memberCopy.check : props.local?.checkScan ?? ready,
    unchanged: t?.scanUnchanged ?? props.local?.failedScan,
    partial: partialCopy[props.locale],
    ...lightingCopy[props.locale],
    manual: member ? memberCopy.manual : props.local?.failedScan ?? manual,
    invalid: '',
    retained: '',
  }[status];
  return (
    <div hidden={props.hidden}
      data-member-upload={member ? '' : undefined}
      data-registration-invalid={member?.required && !member.selected ? true : undefined} className="grid min-w-0 gap-2">
      {!props.photoOnly && status === 'offer' && (
        <div className="flex flex-wrap items-center gap-2">
          {props.onBehalf && <span id={permission} className="text-sm">{scan.permission}</span>}
          <button type="button" aria-describedby={props.onBehalf ? permission : undefined}
            className="min-h-11 rounded-full bg-primary-solid px-4 font-semibold text-primary-foreground"
            onClick={() => active.current?.start?.()}>{scan.send}</button>
        </div>
      )}
      {showNotice && (automatic || (status === 'idle' && !member?.selected)) && (
        <p className="text-sm text-muted">{props.local ? props.replaceable && t ? t.scanLocalHint : props.local.localScan
          : automatic ? scan.auto : scan.optional}</p>
      )}
      {status === 'reading' && (
        <p role="status" className="reg-callout reg-callout--info flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className="size-4 shrink-0 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
          {working}
        </p>
      )}
      <PassportPhotoField
        label={member ? memberCopy.title + (member.required ? ' · ' + memberCopy.required : '') : choose}
        description={member ? compact ? undefined : memberCopy.format
          : props.local ? undefined : props.eventPhoto ? photoCopy[props.locale][2] : hint}
        labels={{add: member ? memberCopy.choose : props.photoActions ? memberCopy.replace : choose, replace: memberCopy.replace,
          drop: memberCopy.drop, tooManyFiles: memberCopy.one, remove}}
        compact={!member || compact}
        selected={member?.selected === 'member' ? memberCopy.reused : member?.selected ? memberCopy.selected : undefined}
        actions={!props.hidden && status !== 'busy' ? member?.actions ?? props.photoActions : undefined}
        onRejected={rejectReplacement}
        isDisabled={props.disabled || member?.disabled}
        onFile={receive}
        onPicking={props.onPicking}
        pending={status === 'busy' || status === 'reading'}
        status={!member && !props.local && (status === 'glare' || status === 'shadow')
          ? photoCopy[props.locale][8] + ' · ' + message : message}
        error={status === 'retained' ? retainedCopy[props.locale] : status === 'invalid' ? invalid : undefined}
        onRemove={removable ? () => {
          cancelReading();
          detach();
          if (member?.selected === 'member') member.removeMemberPhoto();
          setStatus('idle');
        } : undefined}
      />
      {proposal && visible && t && (
        <PassportScanReview title={t.scanCompare} applyLabel={t.applyScan} skipLabel={t.skipScan}
          rows={passportInputKeys.map(key => ({label: t[key], before: proposal.before[key], value: proposal.changes[key]}))}
          onApply={() => {
            if (!props.local || stopReading || !samePassport(proposal.before, props.value)) return;
            props.onFields(proposal.changes);
            propose(undefined);
            setStatus('ready');
          }}
          onSkip={() => {propose(undefined); setStatus('idle');}}
        />
      )}
    </div>
  );
}
