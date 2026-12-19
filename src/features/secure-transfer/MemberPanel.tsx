import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {memberTransfers, TransferState} from '@hallelujahhomechurch/operations-client/secure-transfer';
import type {Locale} from '@/i18n/locales';
import {SendNotStarted} from './post';
import {TransferComposer} from './TransferComposer';
import {labels, receipts} from './labels';

type Api = ReturnType<typeof memberTransfers>;
type Receipt = {id:string; expiresAt:number; state:TransferState|'unknown'};
const button = 'rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-50';

export function MemberPanel({api, binding, locale, checking = false}: {checking?:boolean; api:Api; binding:string; locale:Locale}) {
  const copy = receipts[locale];
  const [receipt, setReceipt] = useState<Receipt>();
  const [ready, setReady] = useState<'loading'|'ready'|'failed'|'notSent'|'rejected'|'unavailable'>('loading');
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const [revision, setRevision] = useState(0);
  const rejected = ready === 'rejected' || ready === 'notSent';
  useLayoutEffect(() => {
    if (checking || receipt || rejected) return;
    const request = new AbortController();
    void api.ready(request.signal).then(value => {
      if (!request.signal.aborted) setReady(value ? 'ready' : 'unavailable');
    }).catch(() => { if (!request.signal.aborted) setReady('failed'); });
    return () => request.abort();
  }, [api, revision, checking, receipt, rejected]);
  useLayoutEffect(() => () => current.current?.abort(), [api]);

  const remaining = useRemaining(receipt?.expiresAt);
  function retry() {
    setReceipt(undefined);
    setReady('loading');
    setRevision(n => n+1);
  }

  async function submit(draft:Parameters<Api['send']>[0]) {
    if (busy || document.hidden) return;
    const request = new AbortController();
    current.current = request;
    const cancel = () => { request.abort(); setBusy(false); setReady('failed'); };
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hide);
    setBusy(true);
    let prepared:Receipt | undefined;
    try {
      const state = await api.send(draft, (id, expiresAt) => {
        if (request.signal.aborted) return;
        prepared = {id, expiresAt, state:'unknown'};
        setReceipt(prepared);
      }, request.signal);
      if (!request.signal.aborted && prepared) setReceipt({...prepared, state});
    } catch (error) {
      if (request.signal.aborted) return;
      if (!prepared) setReady('failed');
      // These outcomes apply only to send. A failed lookup proves nothing.
      else if (error instanceof SendNotStarted || (error instanceof Error
        && 'status' in error && typeof error.status === 'number'
        && [400,401,403,404,405,409,410,413,415,429].includes(error.status))) {
        setReceipt(undefined);
        setReady(error instanceof SendNotStarted ? 'notSent' : 'rejected');
      }
    } finally {
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', hide);
      if (!request.signal.aborted) setBusy(false);
    }
  }

  async function check(action:'status'|'revoke') {
    if (busy || !receipt) return;
    const request = new AbortController();
    current.current = request;
    setBusy(true);
    try {
      const state = await api[action](receipt.id, request.signal);
      if (!request.signal.aborted) setReceipt({...receipt, state});
    } catch {
      if (!request.signal.aborted) setReceipt({...receipt, state:'unknown'});
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  if (checking) return <p role="status">{copy.loading}</p>;
  if (receipt) {
    const pending = receipt.state === 'pending';
    const active = pending || receipt.state === 'unknown';
    const elapsed = active && remaining === 0;
    const message = elapsed ? copy.unknownExpired : copy[receipt.state];
    return <section className="mx-auto grid max-w-lg gap-5 rounded-2xl border border-line bg-paper p-6">
      <h1 className="text-2xl font-bold">{labels[locale].title}</h1>
      <p role="status">{busy ? copy.loading : message}</p>
      {active && remaining > 0 && <time>{Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</time>}
      {active && <button disabled={busy} className={button} onClick={() => void check('status')}>{copy.status}</button>}
      {pending && remaining > 0 && <button disabled={busy} className={button} onClick={() => void check('revoke')}>{copy.revoke}</button>}
      {(!active || elapsed) && <button disabled={busy} className={button} onClick={retry}>{copy.another}</button>}
    </section>;
  }
  if (ready !== 'ready') return <>
    <p role="status">{ready === 'unavailable' ? labels[locale].unavailable : copy[ready]}</p>
    {ready !== 'loading' && <button className={button} onClick={retry}>{copy.retry}</button>}
  </>;
  return <TransferComposer ready locale={locale} busy={busy} binding={binding} seal={submit}
    passwordEnabled={process.env.NEXT_PUBLIC_SECURE_TRANSFER_PASSWORD === 'true'}/>;
}

function useRemaining(expiry?:number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiry) return;
    queueMicrotask(() => setNow(Date.now()));
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiry]);
  return Math.max(0, Math.ceil(((expiry ?? 0)-now)/1000));
}
