'use client';

import {base64url} from 'jose';
import {useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState} from 'react';
import type {ProductLocale} from '@/i18n/locales';
import {keepScannedName, passportInputKeys, passportNameKeys, samePassport, type Passport} from './annual';
import type {Labels} from './PassportFields';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import {copy} from './ocr/copy';
import {photoCopy} from './annualPhotoCopy';

type Props = {
  locale: ProductLocale;
  value?: Passport;
  replaceable?: Passport;
  hidden?: boolean;
  eventPhoto?: boolean;
  photoOnly?: boolean;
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
  const [status, setStatus] = useState<'idle' | 'busy' | 'ready' | 'manual' | 'invalid' | 'unchanged'>('idle');
  const [proposal, propose] = useState<{before: Passport; changes: Passport}>();
  const t = props.labels;
  const visible = proposal && !props.hidden && samePassport(proposal.before, props.value);
  if (proposal && !visible) propose(undefined);
  const hintId = useId();
  const latest = useRef(props);
  const active = useRef<Job | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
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
    const element = input.current!;
    function cancel() {
      if (picking.current) latest.current.onPicking(false);
      picking.current = false;
    }
    element.addEventListener('cancel', cancel);
    return () => {
      element.removeEventListener('cancel', cancel);
      cancel();
      if (active.current) {
        active.current.controller.abort();
        active.current = undefined;
        latest.current.onBusy(false);
      }
    };
  }, []);

  // A mobile camera may deliver its file before the resumed registration
  // has been checked. Changing the revision remounts this component.
  const resumePhoto = useEffectEvent((photo: File) => select(photo));
  useEffect(() => {
    if (props.hidden || !deferredPhoto.current) return;
    const photo = deferredPhoto.current;
    deferredPhoto.current = undefined;
    void resumePhoto(photo);
  }, [props.hidden]);

  function clear() {
    propose(undefined);
    active.current?.controller.abort();
    active.current = undefined;
    if (attached.current && !latest.current.local) latest.current.onPhoto(undefined);
    attached.current = false;
  }

  async function select(source: File) {
    if (!latest.current.local && !latest.current.onSelected()) return;
    const restoring = attached.current;
    clear();
    const job: Job = {controller: new AbortController(), edited: new Set(), restoring};
    active.current = job;
    latest.current.onBusy(true);
    setStatus('busy');
    try {
      const file = await preparePassportPhoto(source, job.controller.signal);
      if (active.current !== job) return;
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
        if (fields.passportFamilyName && fields.passportGivenName) {
          for (const key of ['passportName', 'passportNameBlank', 'passportUnsplitName'] as const)
            if (value[key]) fields[key] = '';
        }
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

  return (
    <div hidden={props.hidden} className="grid gap-1">
      <div className="flex flex-wrap gap-3">
        <label className="relative inline-flex min-h-11 items-center rounded-full border border-line px-4 font-semibold focus-within:outline-2 focus-within:outline-primary">
          {choose}
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png"
            aria-describedby={hintId}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            onClick={() => {
              picking.current = true;
              props.onPicking(true);
            }}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              picking.current = false;
              props.onPicking(false);
              if (file && props.hidden) deferredPhoto.current = file;
              else if (file) void select(file);
            }}
          />
        </label>
        {(!props.local || status === 'busy') && ['busy', 'ready', 'manual'].includes(status) && (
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
      <p className="text-sm text-muted" id={hintId}>
        {props.local && props.replaceable && t ? t.scanLocalHint : props.local?.localScan ?? (props.eventPhoto ? photoCopy[props.locale][2] : hint)}
      </p>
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
            busy: working,
            ready: props.photoOnly ? photoCopy[props.locale][8] : props.local?.checkScan ?? ready,
            unchanged: t?.scanUnchanged ?? props.local?.failedScan,
            manual: props.local?.failedScan ?? manual,
            invalid,
          }[status]
        }
      </p>
    </div>
  );
}
