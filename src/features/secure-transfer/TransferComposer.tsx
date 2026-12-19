'use client';

import {flushSync} from 'react-dom';
import {KeyRound, Send, ShieldCheck} from 'lucide-react';
import {useEffect, useId, useState} from 'react';
import type {Locale} from '@/i18n/locales';
import {labels} from './labels';

const durations = [300, 600, 1800, 3600, 10800, 86400] as const;
type Seconds = typeof durations[number];
type Props = {
  locale: Locale;
  binding: string;
  ready: boolean;
  busy: boolean;
  passwordEnabled?: boolean;
  /** Local encryption only. The parent handles submission of ciphertext. */
  seal: (draft: {text: string; seconds: Seconds; password?: string}) => void;
};

export function TransferComposer(props: Props) {
  const copy = labels[props.locale];
  return <div className="mx-auto max-w-[748px] py-6 md:py-10">
    <div className="mb-5 flex items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-wide md:text-[32px]">{copy.title}</h1>
        <p className="mt-1 text-sm text-muted md:text-base">{copy.intro}</p>
      </div>
      <svg aria-hidden="true" viewBox="0 0 210 80" className="hidden w-44 shrink-0 md:block">
        <path d="M4 63 Q59 78 81 45 C100 14 49 28 81 54 Q101 71 143 40" fill="none" stroke="currentColor" className="text-teal" strokeWidth="2" strokeDasharray="5 5"/>
        <path d="M121 29L202 4 174 65 154 43 145 57 144 38Z" fill="#e78b75"/>
        <path d="M121 29L202 4 144 38Z" fill="#f4b69a"/>
        <path d="M144 38L202 4 154 43 145 57Z" fill="#ac4338"/>
      </svg>
    </div>
    {props.ready && props.binding
      ? <Draft key={props.binding + (props.passwordEnabled ? ':enabled' : ':disabled')} {...props}/>
      : <p role="status">{copy.unavailable}</p>}
  </div>;
}

const field = 'w-full rounded-xl border border-[var(--hhc-control-border)] bg-paper p-3 text-base focus-visible:outline-2 focus-visible:outline-teal';

function Draft({locale, busy, seal, passwordEnabled}: Props) {
  const copy = labels[locale];
  const id = useId();
  const [text, setText] = useState('');
  const [seconds, setSeconds] = useState<Seconds>(600);
  const [password, setPassword] = useState<string>();
  const count = Array.from(text).length;
  const passwordLength = Array.from(password ?? '').length;
  const valid = passwordLength <= 128 && !busy && !!text.trim() && count <= 4000 && (password === undefined || !!password.trim());
  useEffect(() => {
    function clear() {
      flushSync(() => {setText(''); setPassword(undefined);});
    }
    function hide() { if (document.hidden) clear(); }
    window.addEventListener('pagehide', clear);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  return <form autoComplete="off" className="grid gap-5 rounded-2xl border border-line bg-paper px-4 py-5 shadow-sm md:gap-6 md:px-8 md:py-7"
    onSubmit={event => {
      event.preventDefault();
      if (!valid) return;
      setText('');
      setPassword(undefined);
      seal({text, seconds, ...(password === undefined ? {} : {password})});
    }}>
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold" htmlFor={id}>{copy.message}</label>
        <span id={id+'-count'} className="text-sm text-muted">{count.toLocaleString(locale)} / 4,000</span>
      </div>
      <p id={id+'-warning'} className="mt-1 text-sm text-muted">{copy.warning}</p>
      <textarea id={id} className={field+' mt-3 block min-h-32 md:min-h-40'} disabled={busy}
        aria-describedby={id+'-warning '+id+'-count'} aria-invalid={count > 4000}
        value={text} onChange={event => setText(event.target.value)}
        placeholder={copy.hint} spellCheck={false} autoCapitalize="off" autoCorrect="off"/>
    </div>
    <fieldset disabled={busy} className="min-w-0">
      <legend className="mb-2 font-semibold">{copy.duration}</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {durations.map(value => <label key={value} className="relative cursor-pointer">
          <input type="radio" className="peer sr-only" name={id+'-ttl'} checked={seconds === value} onChange={() => setSeconds(value)}/>
          <span className="grid min-h-11 place-items-center rounded-lg border border-[var(--hhc-control-border)] text-sm peer-checked:border-primary-solid peer-checked:bg-primary-soft peer-checked:font-bold peer-checked:text-primary-solid peer-focus-visible:outline-2 peer-focus-visible:outline-teal">
            {value < 3600 ? value/60 + copy.minutes : value/3600 + copy.hours}
          </span>
        </label>)}
      </div>
    </fieldset>
    {passwordEnabled && <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
        <KeyRound size={18} aria-hidden="true"/>{copy.extra}
        <input type="checkbox" role="switch" checked={password !== undefined} disabled={busy}
          onChange={event => setPassword(event.target.checked ? '' : undefined)}
          className="ms-auto h-6 w-11 shrink-0 appearance-none rounded-full bg-muted p-1 before:block before:size-4 before:rounded-full before:bg-white checked:bg-primary-solid checked:before:translate-x-5 focus-visible:outline-2 focus-visible:outline-teal"/>
      </label>
      {password !== undefined && <>
        <input type="password" autoComplete="off" aria-label={copy.password} disabled={busy} placeholder={copy.password}
          aria-invalid={passwordLength > 128} aria-describedby={id+'-tell'} className={field} value={password} onChange={event => setPassword(event.target.value)}/>
        <p id={id+'-tell'} className="mt-1 text-sm text-muted">{copy.tell} {passwordLength} / 128</p>
      </>}
    </div>}
    <div className="flex flex-col items-center justify-between gap-4 border-t border-line pt-5 sm:flex-row">
      <span className="flex items-center gap-2 text-sm text-muted"><ShieldCheck size={18} aria-hidden="true"/>{copy.once}</span>
      <button type="submit" disabled={!valid} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-solid px-6 font-semibold text-primary-foreground hover:bg-primary-solid-hover disabled:opacity-55 sm:w-auto">
        <Send size={18} aria-hidden="true"/>{busy ? copy.busy : copy.send}
      </button>
    </div>
  </form>;
}
