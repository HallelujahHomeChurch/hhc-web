'use client';

import {base64url} from 'jose';
import {Button, FileUploadField} from '@hallelujahhomechurch/ui';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import type {ProductLocale} from '@/i18n/locales';
import {keepScannedName, passportInputKeys, passportNameKeys, samePassport, type Passport} from './annual';
import type {Labels} from './PassportFields';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import {copy} from './ocr/copy';
import {memberPhotoCopy, photoCopy} from './annualPhotoCopy';

type Props = {
  locale: ProductLocale;
  value?: Passport;
  replaceable?: Passport;
  hidden?: boolean;
  eventPhoto?: boolean;
  photoOnly?: boolean;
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
  const [status, setStatus] = useState<'idle' | 'busy' | 'ready' | 'manual' | 'invalid' | 'unchanged'>('idle');
  const compact = !!member?.selected || status === 'busy';
  const [proposal, propose] = useState<{before: Passport; changes: Passport}>();
  const t = props.labels;
  const visible = proposal && !props.hidden && samePassport(proposal.before, props.value);
  if (proposal && !visible) propose(undefined);
  const hintId = useId();
  const latest = useRef(props);
  const active = useRef<Job | undefined>(undefined);
  const picker = useRef<HTMLDivElement>(null);
  const deferredPhoto = useRef<File | undefined>(undefined);
  const attached = useRef(false);
  const picking = useRef(false);
  useLayoutEffect(() => {
    const before = latest.current.value ?? {};
    const after = props.value ?? {};
    const job = active.current;
    if (job && !latest.current.hidden && !props.hidden) {
      // Remember typed values even if the applicant clears them before OCR ends.
      for (const key of Object.keys(after) as (keyof Passport)[]) {
        // clear() restores the member copy in the first render after replacement.
        if (job.restoring && after[key] === props.replaceable?.[key]) continue;
        if (after[key] !== before[key]) job.edited.add(key);
      }
      job.restoring = false;
    }
    latest.current = props;
  });
  useLayoutEffect(() => {
    const element = picker.current;
    function cancel() {
      if (picking.current) latest.current.onPicking(false);
      picking.current = false;
    }
    // FileUploadField opens a native input. Capture its cancel event even on
    // browsers that don't bubble it, and keep the picker mounted on resume.
    element?.addEventListener('cancel', cancel, true);
    return () => {
      element?.removeEventListener('cancel', cancel, true);
      cancel();
      if (active.current) {
        active.current.controller.abort();
        active.current = undefined;
        latest.current.onBusy(false);
      }
    };
  }, []);

  function clear() {
    propose(undefined);
    active.current?.controller.abort();
    active.current = undefined;
    if (attached.current && !latest.current.local) latest.current.onPhoto(undefined);
    attached.current = false;
  }

  function receive(file?: File) {
    if (picking.current) latest.current.onPicking(false);
    picking.current = false;
    if (!file) return;
    if (latest.current.hidden) deferredPhoto.current = file;
    else void select(file);
  }

  async function select(source: File) {
    if (!latest.current.local && !latest.current.onSelected()) return;
    const restoring = attached.current;
    if (latest.current.memberUpload) active.current?.controller.abort();
    else clear();
    const job: Job = {controller: new AbortController(), edited: new Set(), restoring};
    active.current = job;
    latest.current.onBusy(true);
    setStatus('busy');
    try {
      const file = await preparePassportPhoto(source, job.controller.signal);
      if (active.current !== job) return;
      if (latest.current.memberUpload && attached.current && !latest.current.local) {
        latest.current.onPhoto(undefined);
        attached.current = false;
      }
      const result = latest.current.photoOnly ? undefined : await recognize(file, job.controller);
      if (active.current !== job) return;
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
          if (values[key] && !job.edited.has(key) && (!current || current === latest.current.replaceable?.[key]))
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
          setStatus('idle');
        } else {
          onFields(fields);
          setStatus('ready');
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
        attached.current = true;
        setStatus(result || latest.current.photoOnly ? 'ready' : 'manual');
      } finally {
        bytes.fill(0);
      }
    } catch {
      if (active.current === job) setStatus('invalid');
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

  return (
    <div hidden={props.hidden} data-member-upload={member ? '' : undefined}
      data-registration-invalid={member?.required && !member.selected ? true : undefined} className="grid min-w-0 gap-2">
      {member && compact && <p className="text-sm">
        <strong>{memberCopy.title}{member.required && ` · ${memberCopy.required}`}</strong>
        {member.selected && <> · <span role="status">{member.selected === 'member' ? memberCopy.reused : memberCopy.selected}</span></>}
      </p>}
      <div className={member && !compact ? 'grid min-w-0 gap-2' : 'flex flex-wrap items-center gap-x-2'}>
        <div ref={picker} onClickCapture={event => {
          if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'file' || picking.current) return;
          picking.current = true;
          props.onPicking(true);
        }} data-member-upload-compact={member && compact ? '' : undefined}>
        {member ? (
          <FileUploadField label={memberCopy.title + (member.required ? ` · ${memberCopy.required}` : '')}
            description={compact ? undefined : memberCopy.format}
            accept="image/jpeg,image/png" maxFiles={1} items={[]} isDisabled={member.disabled}
            error={status === 'invalid' ? invalid : undefined}
            labels={{add: member.selected ? memberCopy.replace : memberCopy.choose, drop: memberCopy.drop,
              selectedFiles: memberCopy.title, tooManyFiles: memberCopy.one, totalSizeExceeded: memberCopy.format,
              filesAdded: () => '', fileRemoved: () => ''}}
            removeLabel={() => remove} onFilesAdded={files => receive(files[0])} onRemove={() => {}} />
        ) : <label className="relative inline-flex min-h-11 items-center rounded-full border border-line px-4 font-semibold focus-within:outline-2 focus-within:outline-primary">
          {choose}
          <input
            type="file"
            accept="image/jpeg,image/png"
            aria-describedby={hintId}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              receive(file);
            }}
          />
        </label>}
        </div>
        {member?.actions}
        {member ? (member.selected || status === 'busy') && (
          <Button variant="ghost" type="button" isDisabled={member.disabled} onPress={() => {
            clear();
            if (member.selected === 'member') member.removeMemberPhoto();
            props.onBusy(false);
            setStatus('idle');
            picker.current?.querySelector('button')?.focus();
          }}>{remove}</Button>
        ) : (!props.local || status === 'busy') && ['busy', 'ready', 'manual'].includes(status) && (
          <button
            type="button"
            className="min-h-11 underline"
            onClick={() => {
              clear();
              props.onBusy(false);
              setStatus('idle');
            }}
          >
            {remove}
          </button>
        )}
      </div>
      {!member && <p className="text-sm text-muted" id={hintId}>
        {props.local && props.replaceable && t ? t.scanLocalHint : props.local?.localScan ?? (props.eventPhoto ? photoCopy[props.locale][2] : hint)}
      </p>}
      {proposal && visible && t && (
        <div data-sentry-block data-sentry-mask className="space-y-2 rounded-lg border border-line p-3">
          <strong role="status">{t.scanCompare}</strong>
          <dl className="wrap-anywhere">
            {passportInputKeys.map((key) => proposal.changes[key] && (
              <div key={key} className="py-1">
                <dt>{t[key]}</dt>
                <dd>{proposal.before[key]} → <strong>{proposal.changes[key]}</strong></dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-x-4">
            <button type="button" className="min-h-11 font-semibold text-primary underline"
              onClick={() => {
                if (!props.local || props.hidden || !samePassport(proposal.before, props.value)) return;
                props.onFields(proposal.changes);
                propose(undefined);
                setStatus('ready');
              }}>
              {t.applyScan}
            </button>
            <button type="button" className="min-h-11 underline" onClick={() => propose(undefined)}>
              {t.skipScan}
            </button>
          </div>
        </div>
      )}
      <p role="status" className="text-sm">
        {
          {
            idle: '',
            busy: member && props.photoOnly ? memberCopy.preparing : working,
            ready: member ? props.photoOnly ? '' : memberCopy.check : props.photoOnly ? photoCopy[props.locale][8] : props.local?.checkScan ?? ready,
            unchanged: t?.scanUnchanged ?? props.local?.failedScan,
            manual: member ? memberCopy.manual : props.local?.failedScan ?? manual,
            invalid: member ? '' : invalid,
          }[status]
        }
      </p>
    </div>
  );
}
