import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {passwordMemberTransfers, TransferState} from '@hallelujahhomechurch/operations-client/secure-transfer';
import type {Locale} from '@/i18n/locales';
import {ToastProvider, useToast} from '@hallelujahhomechurch/ui';
import {LoaderCircle} from 'lucide-react';
import styles from './MemberPanel.module.css';
import {SendNotStarted} from './post';
import {TransferComposer} from './TransferComposer';
import {labels, receipts} from './labels';
import {SentList,formatRemaining} from './SentList';
import {sentLabels} from './sentLabels';
import type {ReadSent} from './sent';

type Api = ReturnType<typeof passwordMemberTransfers> & {sent?:ReadSent};
type Receipt = {id:string; expiresAt:number; state:TransferState|'unknown'};
const button = 'rounded-xl border border-line px-5 py-3 font-semibold disabled:opacity-50';

type PanelProps = {checking?:boolean; refreshing?:boolean; api:Api; binding:string; locale:Locale};

export function MemberPanel(props:PanelProps) {
  const copy = receipts[props.locale];
  return <div className={styles.panel}>
    <ToastProvider key={props.binding} dismissLabel={copy.dismiss} regionLabel={labels[props.locale].title}>
      <Panel {...props}/>
    </ToastProvider>
  </div>;
}

function Panel({api, binding, locale, checking = false, refreshing = false}: PanelProps) {
  const toast = useToast();
  const lastNotice = useRef<number | undefined>(undefined);
  function notify(message:string) {
    if (lastNotice.current !== undefined) toast.dismiss(lastNotice.current);
    lastNotice.current = toast.add({tone:'success', message});
  }
  const copy = receipts[locale];
  const [receipt, setReceipt] = useState<Receipt>();
  const [failure, setFailure] = useState<'failed'|'notSent'|'rejected'|'sender_limit'|'site_limit'>();
  const [pendingAction, setAction] = useState<'send'|'status'|'revoke'>();
  const busy = !!pendingAction;
  const [draftVersion, setDraftVersion] = useState(0);
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => current.current?.abort(), [api]);

  // Replacing a tall form can otherwise leave the result under the sticky header.
  const result = useRef<HTMLDivElement>(null);
  const showResult = pendingAction === 'send' || !!receipt || !!failure;
  useLayoutEffect(() => {
    if (showResult && !document.hidden) result.current?.scrollIntoView({block:'center', behavior:'instant'});
  }, [showResult]);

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
      setAction(undefined);
      if (prepared) setReceipt(prepared);
      else setFailure('failed');
    };
    const hide = () => { if (document.hidden) cancel(); };
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', hide);
    setAction('send');
    try {
      const state = await api.send(draft, (id, expiresAt) => {
        if (request.signal.aborted) return;
        prepared = {id, expiresAt, state:'unknown'};
      }, request.signal);
      if (!request.signal.aborted && prepared) {
        setReceipt({...prepared, state});
        if (state === 'pending') notify(copy.sentToast);
      }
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
      if (!request.signal.aborted) setAction(undefined);
    }
  }

  async function check(action:'status'|'revoke') {
    if (busy || refreshing || !receipt) return;
    // Background tabs can suspend the countdown until after the local deadline.
    if (action === 'revoke' && Date.now() >= receipt.expiresAt) return;
    const request = new AbortController();
    current.current = request;
    setAction(action);
    try {
      const state = await api[action](receipt.id, request.signal);
      if (!request.signal.aborted) {
        setReceipt({...receipt, state});
        if (action === 'revoke' && state === 'revoked') notify(copy.revokedToast);
      }
    } catch {
      if (!request.signal.aborted) setReceipt({...receipt, state:'unknown'});
    } finally {
      if (!request.signal.aborted) setAction(undefined);
    }
  }

  return <>
    {!receipt && <TransferComposer key={draftVersion} masked={checking || !!failure || busy}
      locale={locale} refreshing={refreshing} busy={busy} binding={binding} seal={submit}/>}
    <div ref={result}>
      {checking || (refreshing && !!receipt) ? <p role="status">{copy.checking}</p> : content()}
    </div>
    {!checking && api.sent && <SentList onRevoked={() => notify(copy.revokedToast)} refreshing={refreshing} read={api.sent} locale={locale} revoke={api.revoke} onRemoved={retry} revision={receipt?.state === 'pending' ? receipt.id : undefined}/>}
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
        <p role="status">{pendingAction === 'revoke' ? copy.revoking : busy ? copy.loading : message}</p>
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
    return busy ? <p role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-paper p-6">
      <LoaderCircle className="motion-safe:animate-spin" size={18} aria-hidden="true"/>{labels[locale].busy}
    </p> : null;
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
