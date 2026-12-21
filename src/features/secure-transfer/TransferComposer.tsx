'use client';

import {flushSync} from 'react-dom';
import {KeyRound, Send, ShieldCheck} from 'lucide-react';
import {useEffect, useId, useState} from 'react';
import type {Locale} from '@/i18n/locales';
import {formatDays, labels, receipts} from './labels';

const durations = [1800, 3600, 10800, 86400, 259200, 604800] as const;
type Seconds = typeof durations[number];
type Props = {
  locale: Locale;
  binding: string;
  busy: boolean;
  masked?: boolean;
  refreshing?: boolean;
  /** Local encryption only. The parent handles submission of ciphertext. */
  seal: (draft: {text: string; seconds: Seconds; password: string}) => void;
};

export function TransferComposer(props: Props) {
  return props.binding ? <Draft key={props.binding} {...props}/> : null;
}

const field = 'w-full rounded-xl border border-[var(--hhc-control-border)] bg-paper p-3 text-base focus-visible:outline-2 focus-visible:outline-teal';

function Draft({locale, busy, masked, refreshing, seal}: Props) {
  const copy = labels[locale];
  const id = useId();
  const [away, setAway] = useState(false);
  const [text, setText] = useState('');
  const [seconds, setSeconds] = useState<Seconds>();
  const [password, setPassword] = useState('');
  const count = Array.from(text).length;
  const passwordLength = Array.from(password).length;
  const valid = passwordLength <= 128 && !busy && !refreshing && !!text.trim() && count <= 4000 && seconds !== undefined && !!password.trim();
  useEffect(() => {
    let deadline = 0;
    let timer: number | undefined;
    function clear() {
      setText('');
      setPassword('');
      setSeconds(undefined);
    }
    function leave() {
      flushSync(clear);
    }
    function visibility() {
      if (document.hidden) {
        if (deadline) return;
        deadline = Date.now() + 60_000;
        timer = window.setTimeout(clear, 60_000);
        flushSync(() => setAway(true));
      } else {
        // Mobile browsers can suspend timers while the app is backgrounded.
        window.clearTimeout(timer);
        if (deadline && Date.now() >= deadline) clear();
        deadline = 0;
        setAway(false);
      }
    }
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  // Keep the account-bound state, but remove private fields from the DOM.
  if (masked || away) return null;
  return <form autoComplete="off" className="grid gap-5 rounded-2xl border border-line bg-paper px-4 py-5 shadow-sm md:gap-6 md:px-8 md:py-7"
    onSubmit={event => {
      event.preventDefault();
      if (!valid || seconds === undefined) return;
      if (document.hidden) return;
      seal({text, seconds, password});
    }}>
    <div>
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold" htmlFor={id}>{copy.message} <span className="text-sm font-normal text-muted">{copy.required}</span></label>
        <span id={id+'-count'} className="text-sm text-muted">{count.toLocaleString(locale)} / 4,000</span>
      </div>
      <p id={id+'-warning'} className="mt-1 text-sm text-muted">{receipts[locale].draftNotice}</p>
      <textarea required id={id} className={field+' mt-3 block min-h-32 md:min-h-40'} disabled={busy}
        aria-describedby={id+'-warning '+id+'-count'} aria-invalid={count > 4000}
        value={text} onChange={event => setText(event.target.value)}
        placeholder={copy.hint} spellCheck={false} autoCapitalize="off" autoCorrect="off"/>
    </div>
    <fieldset disabled={busy} className="min-w-0">
      <legend className="mb-2 font-semibold">{copy.duration} <span className="text-sm font-normal text-muted">{copy.required}</span></legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {durations.map(value => <label key={value} className="relative cursor-pointer">
          <input type="radio" required value={value} className="peer sr-only" name={id+'-ttl'} checked={seconds === value} onChange={() => setSeconds(value)}/>
          <span className="grid min-h-11 place-items-center rounded-lg border border-[var(--hhc-control-border)] text-sm peer-checked:border-primary-solid peer-checked:bg-primary-soft peer-checked:font-bold peer-checked:text-primary-solid peer-focus-visible:outline-2 peer-focus-visible:outline-teal">
            {value > 86400 ? formatDays(locale, value/86400) : value < 3600 ? value/60 + copy.minutes : value/3600 + copy.hours}
          </span>
        </label>)}
      </div>
    </fieldset>
    <div>
      <div className="mb-2 flex items-center gap-2">
        <KeyRound size={18} aria-hidden="true"/>
        <label className="font-semibold" htmlFor={id+'-password'}>{copy.password}</label>
        <span className="text-sm text-muted">{copy.required}</span>
      </div>
      <input id={id+'-password'} required type="password" autoComplete="new-password"
        disabled={busy} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        aria-invalid={passwordLength > 128} aria-describedby={id+'-tell'} className={field}
        value={password} onChange={event => setPassword(event.target.value)}/>
      <div className="mt-2 flex justify-between gap-3 text-sm text-muted" id={id+'-tell'}>
        <p>{copy.tell}</p><span className="shrink-0">{passwordLength} / 128</span>
      </div>
    </div>
    <div className="flex flex-col items-center justify-between gap-4 border-t border-line pt-5 sm:flex-row">
      <span className="flex items-center gap-2 text-sm text-muted"><ShieldCheck size={18} aria-hidden="true"/>{copy.retention}</span>
      <button type="submit" aria-busy={refreshing} disabled={!valid} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary-solid px-6 font-semibold text-primary-foreground hover:bg-primary-solid-hover disabled:opacity-55 sm:w-auto">
        <Send size={18} aria-hidden="true"/>{busy ? copy.busy : copy.send}
      </button>
    </div>
  </form>;
}
