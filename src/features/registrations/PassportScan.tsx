'use client';

import {base64url} from 'jose';
import {useId, useLayoutEffect, useRef, useState} from 'react';
import type {ProductLocale} from '@/i18n/locales';
import type {Passport} from './annual';
import type {Labels} from './PassportFields';
import {preparePassportPhoto} from './ocr/prepare-passport-photo';
import {copy} from './ocr/copy';

type Props = {
  locale: ProductLocale;
  value?: Passport;
  replaceable?: Passport;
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

// The two API keys represent a single edit. Do not combine manual and scanned names.
function keepNameTogether(fields: Passport) {
  if (!fields.passportFamilyName || !fields.passportGivenName) {
    delete fields.passportFamilyName;
    delete fields.passportGivenName;
  }
}

export function PassportScan(props: Props) {
  const [choose, hint, working, ready, manual, invalid, remove] = copy[props.locale];
  const [status, setStatus] = useState<'idle' | 'busy' | 'ready' | 'manual' | 'invalid'>('idle');
  const hintId = useId();
  const latest = useRef(props);
  const active = useRef<Job | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const attached = useRef(false);
  const picking = useRef(false);
  useLayoutEffect(() => {
    const before = latest.current.value ?? {};
    const after = props.value ?? {};
    const job = active.current;
    if (job) {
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

  function clear() {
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
      const result = await recognize(file, job.controller);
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
          if (values[key] && !job.edited.has(key) && (!current || current === latest.current.replaceable?.[key]))
            fields[key] = values[key];
        }
      }
      keepNameTogether(fields);
      if (latest.current.local) {
        if (Object.keys(fields).length) latest.current.onFields(fields);
        setStatus(result ? 'ready' : 'manual');
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        if (active.current !== job) return;
        // Encoding is asynchronous, so also honor edits made after recognition.
        for (const key of job.edited) delete fields[key];
        keepNameTogether(fields);
        latest.current.onPhoto(base64url.encode(bytes), result ? fields : undefined);
        attached.current = true;
        setStatus(result ? 'ready' : 'manual');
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
    <div className="grid gap-1">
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
              if (file) void select(file);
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
        {props.local?.localScan ?? hint}
      </p>
      <p role="status" className="text-sm">
        {
          {
            idle: '',
            busy: working,
            ready: props.local?.checkScan ?? ready,
            manual: props.local?.failedScan ?? manual,
            invalid,
          }[status]
        }
      </p>
    </div>
  );
}
