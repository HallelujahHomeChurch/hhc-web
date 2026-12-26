'use client';

import {flushSync} from 'react-dom';
import {base64url} from 'jose';
import {PassportPhotoField, PassportScanReview} from '@hallelujahhomechurch/ui/passport';
import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {ProductLocale} from '@/i18n/locales';
import {keepScannedName, passportInputKeys, passportNameKeys, samePassport, type Passport} from './annual';
import type {Labels} from './PassportFields';
import {preparePassportPhoto} from '@hallelujahhomechurch/passport-scanner';
import {copy, partialCopy, retainedCopy} from './ocr/copy';
import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';

type Props = {
  locale: ProductLocale;
  value?: Passport;
  replaceable?: Passport;
  hidden?: boolean;
  disabled?: boolean;
  eventPhoto?: boolean;
  photoOnly?: boolean;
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
} & (
  | {
      local?: never;
      onPhoto: (photo: string | undefined, fields?: Passport) => void;
      onSelected: () => boolean;
      onRemoveFields?: (remaining: Passport) => void;
    }
  | {local: Labels['party']; onFields: (fields: Passport) => void}
);
type Job = {controller: AbortController; edited: Set<keyof Passport>; restoring: boolean};

async function recognize(file: File, controller: AbortController) {
  const {signal} = controller;
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const scan = import('./ocr/passport-scan').then(({scanPassport}) => scanPassport(file, signal));
    // Worker termination does not settle an outstanding recognize() promise.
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
  const memberCopy = memberPhotoCopy[props.locale];
  const [status, setStatus] = useState<'idle' | 'busy' | 'ready' | 'selected' | 'partial' | 'manual' | 'invalid' | 'retained' | 'unchanged'>('idle');
  if (props.photoOnly && (status === 'manual' || status === 'partial' || status === 'ready')) {
    setStatus('selected');
  }
  const compact = !!member?.selected || status === 'busy';
  const [proposal, propose] = useState<{before: Passport; changes: Passport}>();
  const t = props.labels;
  const visible = proposal && !props.hidden && samePassport(proposal.before, props.value);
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
    if (job && !latest.current.hidden && !props.hidden) {
      // Remember typed values even if the applicant clears them before OCR ends.
      for (const key of Object.keys(after) as (keyof Passport)[]) {
        // Removing the prior photo restores the member copy in the first render after replacement.
        if (job.restoring && after[key] === props.replaceable?.[key]) continue;
        if (after[key] !== before[key]) job.edited.add(key);
      }
      job.restoring = false;
    }
    latest.current = props;
  });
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
    if (!previous || current.local) return;
    attached.current = undefined;
    if (current.onRemoveFields) {
      const remaining = {...current.value};
      for (const key of passportInputKeys) {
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
    const job: Job = {controller: new AbortController(), edited: new Set(), restoring: false};
    active.current = job;
    latest.current.onBusy(true);
    setStatus('busy');
    try {
      const file = await preparePassportPhoto(source, job.controller.signal);
      if (active.current !== job) return;
      if (attached.current && !latest.current.local) {
        job.restoring = true;
        // Restore the original fields before a fast replacement can merge its suggestions.
        flushSync(detach);
        if (active.current !== job) return;
      }
      const result = latest.current.photoOnly ? undefined : await recognize(file, job.controller);
      if (active.current !== job) return;
      const outcome = result && (!result.family || !result.given) ? 'partial' : 'ready';
      const fields: Passport = {};
      if (result) {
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
      }
      // The pair belongs to the scanned passport. Keep both out of a form
      // whose printed name the applicant has already entered or edited.
      if (passportNameKeys.some(key => job.edited.has(key) ||
        (latest.current.value?.[key] !== undefined && latest.current.value[key] !== latest.current.replaceable?.[key]))) {
        for (const key of passportNameKeys) delete fields[key];
      }
      keepScannedName(fields, latest.current.local ? undefined : latest.current.replaceable);
      if (latest.current.local) {
        const {value = {}, replaceable, hidden, labels, onFields} = latest.current;
        if (!result || hidden) {
          setStatus('manual');
          return;
        }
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
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        if (active.current !== job) return;
        // Encoding is asynchronous, so also honor edits made after recognition.
        for (const key of job.edited) delete fields[key];
        keepScannedName(fields, latest.current.replaceable);
        latest.current.onPhoto(base64url.encode(bytes), result ? fields : undefined);
        attached.current = fields;
        setStatus(latest.current.photoOnly ? 'selected' : result ? outcome : 'manual');
      } finally {
        bytes.fill(0);
      }
    } catch {
      if (active.current === job) setStatus(attached.current ? 'retained' : 'invalid');
    } finally {
      if (active.current === job) {
        active.current = undefined;
        latest.current.onBusy(false);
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

  const removable = member ? !!member.selected || status === 'busy'
    : status === 'busy' || (!props.local && ['ready', 'selected', 'partial', 'manual', 'retained'].includes(status));
  const message = {
    idle: '',
    busy: props.photoOnly ? memberCopy.preparing : working,
    selected: member ? '' : photoCopy[props.locale][8],
    ready: member ? memberCopy.check : props.local?.checkScan ?? ready,
    unchanged: t?.scanUnchanged ?? props.local?.failedScan,
    partial: partialCopy[props.locale],
    manual: member ? memberCopy.manual : props.local?.failedScan ?? manual,
    invalid: '',
    retained: '',
  }[status];
  return (
    <div hidden={props.hidden} data-member-upload={member ? '' : undefined}
      data-registration-invalid={member?.required && !member.selected ? true : undefined} className="grid min-w-0 gap-2">
      <PassportPhotoField
        label={member ? memberCopy.title + (member.required ? ' · ' + memberCopy.required : '') : choose}
        description={member ? compact ? undefined : memberCopy.format
          : props.local && props.replaceable && t ? t.scanLocalHint : props.local?.localScan ?? (props.eventPhoto ? photoCopy[props.locale][2] : hint)}
        labels={{add: member ? memberCopy.choose : props.photoActions ? memberCopy.replace : choose, replace: memberCopy.replace,
          drop: memberCopy.drop, tooManyFiles: memberCopy.one, remove}}
        compact={!member || compact}
        selected={member?.selected === 'member' ? memberCopy.reused : member?.selected ? memberCopy.selected : undefined}
        actions={!props.hidden && status !== 'busy' ? member?.actions ?? props.photoActions : undefined}
        onRejected={rejectReplacement}
        isDisabled={props.disabled || member?.disabled}
        onFile={receive}
        onPicking={props.onPicking}
        pending={status === 'busy'}
        status={message}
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
            if (!props.local || props.hidden || !samePassport(proposal.before, props.value)) return;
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
