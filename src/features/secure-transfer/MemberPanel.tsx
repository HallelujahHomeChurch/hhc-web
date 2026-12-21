import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {passwordMemberTransfers, TransferState} from '@hallelujahhomechurch/operations-client/secure-transfer';
import type {Locale} from '@/i18n/locales';
import {SendNotStarted} from './post';
import {TransferComposer} from './TransferComposer';
import {receipts} from './labels';
import {SentList,formatRemaining} from './SentList';
import {sentLabels} from './sentLabels';
import type {ReadSent} from './sent';

type Api = ReturnType<typeof passwordMemberTransfers> & {sent?:ReadSent};
type Receipt = {id:string; expiresAt:number; state:TransferState|'unknown'};
const button = 'rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-50';

export function MemberPanel({api, binding, locale, checking = false, refreshing = false}: {checking?:boolean; refreshing?:boolean; api:Api; binding:string; locale:Locale}) {
  const copy = receipts[locale];
  const [receipt, setReceipt] = useState<Receipt>();
  const [failure, setFailure] = useState<'failed'|'notSent'|'rejected'|'sender_limit'|'site_limit'>();
  const [busy, setBusy] = useState(false);
  const [draftVersion, setDraftVersion] = useState(0);
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => current.current?.abort(), [api]);

  const remaining = useRemaining(receipt?.expiresAt);
  function retry() {
    setReceipt(undefined);
    setFailure(undefined);
  }

  async function submit(draft:Parameters<Api['send']>[0]) {
    if (busy || checking || refreshing || document.hidden) return;
    const request = new AbortController();
    current.current = request;
    let prepared:Receipt | undefined;
    const cancel = () => {
      request.abort();
      setBusy(false);
      if (prepared) setReceipt(prepared);
      else setFailure('failed');
    };
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hide);
    setBusy(true);
    try {
      const state = await api.send(draft, (id, expiresAt) => {
        if (request.signal.aborted) return;
        prepared = {id, expiresAt, state:'unknown'};
      }, request.signal);
      if (!request.signal.aborted && prepared) setReceipt({...prepared, state});
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof Error && 'status' in error && (error.status === 401 || error.status === 403)) {
        setDraftVersion(value => value + 1);
      }
      if (!prepared) setFailure('failed');
      // These outcomes apply only to send. A failed lookup proves nothing.
      else if (error instanceof SendNotStarted || (error instanceof Error
        && 'status' in error && typeof error.status === 'number'
        && [400,401,403,404,405,409,410,413,415,429].includes(error.status))) {
        const reason = 'reason' in error ? error.reason : undefined;
        setFailure(reason === 'sender_limit' || reason === 'site_limit' ? reason : error instanceof SendNotStarted ? 'notSent' : 'rejected');
      } else setReceipt(prepared);
    } finally {
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', hide);
      if (!request.signal.aborted) setBusy(false);
    }
  }

  async function check(action:'status'|'revoke') {
    if (busy || refreshing || !receipt) return;
    // Background tabs can suspend the countdown until after the local deadline.
    if (action === 'revoke' && Date.now() >= receipt.expiresAt) return;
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

  return <>
    {!receipt && <TransferComposer key={draftVersion} masked={checking || !!failure || busy}
      locale={locale} refreshing={refreshing} busy={busy} binding={binding} seal={submit}/>}
    {checking || (refreshing && !!receipt) ? <p role="status">{copy.checking}</p> : content()}
    {!checking && api.sent && <SentList refreshing={refreshing} read={api.sent} locale={locale} revoke={api.revoke} onRemoved={retry} revision={receipt?.state === 'pending' ? receipt.id : undefined}/>}
  </>;

  function content() {
    if (receipt) {
      const pending = receipt.state === 'pending';
      if (api.sent && pending) return <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-5">
        <p role="status">{copy.pending}</p>
        <button className={button} onClick={retry}>{copy.another}</button>
      </div>;
      const active = pending || receipt.state === 'unknown';
      const elapsed = active && remaining === 0;
      const message = elapsed ? copy.unknownExpired : copy[receipt.state];
      return <section className="grid gap-5 rounded-2xl border border-line bg-paper p-6">
        <p role="status">{busy ? copy.loading : message}</p>
        {active && remaining > 0 && <time>{formatRemaining(locale, remaining)}</time>}
        {active && <button disabled={busy} className={button} onClick={() => void check('status')}>{copy.status}</button>}
        {pending && remaining > 0 && <button disabled={busy} className={button} onClick={() => void check('revoke')}>{copy.revoke}</button>}
        {(!active || elapsed) && <button disabled={busy} className={button} onClick={retry}>{copy.another}</button>}
      </section>;
    }
    if (failure) return <>
      <p role="status">{failure === 'sender_limit' || failure === 'site_limit' ? sentLabels[locale][failure] : copy[failure]}</p>
      <button className={button} onClick={retry}>{copy.retry}</button>
    </>;
    return busy ? <p role="status">{copy.loading}</p> : null;
  }
}

function useRemaining(expiry?:number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiry) return;
    const update = () => setNow(Date.now());
    queueMicrotask(update);
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 1000);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.clearInterval(timer);
    };
  }, [expiry]);
  return Math.max(0, Math.ceil(((expiry ?? 0)-now)/1000));
}
