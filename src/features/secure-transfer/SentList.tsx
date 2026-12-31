import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {passwordMemberTransfers} from '@hallelujahhomechurch/operations-client/secure-transfer';
import type {Locale} from '@/i18n/locales';
import {LoaderCircle} from 'lucide-react';
import {receipts,formatDays} from './labels';
import type {ReadSent,SentRow} from './sent';
import {sentLabels} from './sentLabels';

const button = 'min-h-11 rounded-xl border border-line px-4 py-2 text-sm font-semibold disabled:opacity-50';
type Props = {
  locale:Locale;
  read:ReadSent;
  revoke:ReturnType<typeof passwordMemberTransfers>['revoke'];
  revision?:string;
  refreshing?:boolean;
  onRemoved:()=>void;
  onRevoked:()=>void;
};

export function SentList({locale,read,revoke,revision,onRemoved,onRevoked,refreshing}:Props) {
  const copy = sentLabels[locale];
  const [updating,setUpdating] = useState(false);
  const [loadedRevision,setLoadedRevision] = useState<string>();
  const [rows,setRows] = useState<SentRow[]>();
  const [failed,setFailed] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const [confirm,setConfirm] = useState<string>();
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [now,setNow] = useState(() => Date.now());
  const mutation = useRef<AbortController | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const format = new Intl.DateTimeFormat(locale,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  useLayoutEffect(() => () => {mutation.current?.abort();lookup.current?.abort();},[read]);
  useEffect(() => {
    let timer:number | undefined;
    function stop() {
      lookup.current?.abort();
      window.clearTimeout(timer);
    }
    async function load() {
      stop();
      if (document.hidden || mutation.current) return;
      const controller = new AbortController();
      lookup.current = controller;
      setNow(Date.now());
      try {
        const data = await read(controller.signal);
        if (controller.signal.aborted) return;
        setRows(data);
        setConfirm(id => data.some(row => row.id === id) ? id : undefined);
        setFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        const status = (error as {status?:number} | null)?.status;
        if (status === 401 || status === 403) setRows(undefined);
        setFailed(true);
      }
      setUpdating(false);
      setLoadedRevision(revision);
      timer = window.setTimeout(load, 60000);
    }
    function resume() {void load();}
    resume();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pageshow',resume);
    window.addEventListener('pagehide',stop);
    return () => {
      stop();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('pageshow',resume);
      window.removeEventListener('pagehide',stop);
    };
  },[read,revision,refresh]);
  useEffect(() => {
    if (!rows?.length) return;
    const timer = window.setInterval(() => {if (!document.hidden) setNow(Date.now());},1000);
    return () => window.clearInterval(timer);
  },[rows]);

  async function withdraw(row:SentRow, clickedAt:number) {
    if (refreshing || mutation.current || document.hidden || clickedAt >= row.expiresAt) return;
    lookup.current?.abort();
    const request = new AbortController();
    mutation.current = request;
    setBusy(true);
    setNotice('');
    try {
      const result = await revoke(row.id,request.signal);
      if (request.signal.aborted) return;
      if (result !== 'revoked') throw Error();
      setRows(items => items?.filter(item => item.id !== row.id));
      if (revision === row.id) onRemoved();
      onRevoked();
    } catch {
      if (!request.signal.aborted) setNotice(copy.unknown);
    } finally {
      mutation.current = null;
      if (!request.signal.aborted) {
        setConfirm(undefined);
        setBusy(false);
        setRefresh(n => n+1);
      }
    }
  }

  const loading = updating || (!!revision && revision !== loadedRevision);
  const active = rows?.filter(row => row.expiresAt > now);
  return <section inert={refreshing} aria-label={copy.title} className="mt-8 grid gap-3">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xl font-bold">{copy.title} {active && <span className="text-base text-muted">{active.length} / 10</span>}</h2>
      <button className={button} aria-busy={loading} disabled={busy || loading} onClick={() => {setNotice('');setUpdating(true);setRefresh(n=>n+1);}}>
        {loading && <LoaderCircle className="me-2 inline motion-safe:animate-spin" size={16} aria-hidden="true"/>}{copy.refresh}
      </button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {failed && <p role="alert">{copy.failed}</p>}
    {!failed && (!rows || (loading && !active?.length)) && <p role="status">{receipts[locale].loading}</p>}
    {!loading && !failed && active?.length === 0 && <p className="text-muted">{copy.empty}</p>}
    {active?.map(row => {
      const short = '#'+row.id.slice(0,8).toUpperCase();
      return <article key={row.id} aria-label={short} className="rounded-2xl border border-line bg-paper p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong>{format.format(row.sentAt)} <span className="font-mono text-sm text-muted">{short}</span></strong>
          <span className="text-sm font-semibold">{row.firstOpenedAt ? copy.opened+' '+format.format(row.firstOpenedAt) : copy.waiting}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-muted">
            {!row.reusable && <p>{copy.once}</p>}
            <p>{copy.until} {format.format(row.expiresAt)}</p>
            <p className="tabular-nums">{copy.left} {formatRemaining(locale,Math.ceil((row.expiresAt-now)/1000))}</p>
          </div>
          {confirm !== row.id && <button className={button} disabled={busy || loading} onClick={()=>setConfirm(row.id)}>{receipts[locale].revoke}</button>}
        </div>
        {confirm === row.id && <div className="mt-3 grid gap-3 border-t border-line pt-3">
          <p>{copy.confirm}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button disabled={busy} className={button} onClick={()=>setConfirm(undefined)}>{copy.cancel}</button>
            <button disabled={busy || loading} aria-busy={busy} className={button} onClick={()=>void withdraw(row,Date.now())}>
              {busy && <LoaderCircle className="me-2 inline motion-safe:animate-spin" size={16} aria-hidden="true"/>}
              <span aria-live="polite">{busy ? receipts[locale].revoking : copy.yes}</span>
            </button>
          </div>
        </div>}
      </article>;
    })}
  </section>;
}

export function formatRemaining(locale:Locale, seconds:number) {
  const days = Math.floor(seconds/86400);
  const clock = [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
    .slice(seconds >= 3600 ? 0 : 1).map(n => String(n).padStart(2,'0')).join(':');
  return days ? formatDays(locale, days) + ' ' + clock : clock;
}
