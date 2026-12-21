import {useEffect, useRef, useState} from 'react';
import {Button} from '@hallelujahhomechurch/ui';
import type {createRegistrationWindowsClient} from '@hallelujahhomechurch/operations-client';
import type {Locale} from '@/i18n/locales';
import {validId} from './registrationId';
import {useStayDeadline} from './stayDeadline';
import type {Labels} from './PassportFields';

type Props = {
  api: ReturnType<typeof createRegistrationWindowsClient>['me'];
  locale: Locale;
  labels: Labels;
  onListed?: (found: boolean) => void;
};
type Notice = {
  eventId: string;
  title: string;
  publication: string;
  status: 'published' | 'closed';
  notified: boolean;
  publishedAt: string;
  expiresAt: string;
};
const amounts = ['other', 'received', 'share', 'personal', 'advanced', 'collected', 'refunded', 'balance'] as const;
type Detail = Omit<Notice, 'eventId' | 'notified'> & {
  row: Record<typeof amounts[number], number> & {
    fee: number | null; self: boolean; notified: boolean; code: string; mode: string; booking: string;
  };
  office: number;
};

// The published SDK forwards this mutually exclusive query body unchanged.
// Keep the additive response separate from ordinary registration windows.
async function query(api: Props['api'], signal: AbortSignal, item?: Notice, acknowledge = false) {
  const body = {annualSettlement: true, ...(item && {eventId: item.eventId, publication: item.publication}),
    ...(acknowledge && {acknowledge: true})};
  if (document.hidden || signal.aborted) throw Error();
  const data: unknown = await api.query(body as unknown as Parameters<Props['api']['query']>[0], signal);
  if (document.hidden || signal.aborted) throw Error();
  return data;
}

function validPublication(data: Omit<Notice, 'eventId' | 'notified'>) {
  return validId(data?.publication) && typeof data.title === 'string' && data.title.trim() &&
    (data.status === 'published' || data.status === 'closed') &&
    typeof data.expiresAt === 'string' && Date.parse(data.expiresAt) > Date.now() &&
    typeof data.publishedAt === 'string' && Date.parse(data.publishedAt) < Date.parse(data.expiresAt);
}

function formatDate(locale: Locale, value: string) {
  return new Date(value).toLocaleString(locale, {timeZone: 'Asia/Taipei', dateStyle: 'medium', timeStyle: 'short'});
}

export function SettlementNotices(props: Props) {
  const {api, labels: t, onListed} = props;
  const [items, set] = useState<Notice[]>();
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  function reload() {
    set(undefined);
    fail(false);
    retry((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function read() {
      const data = await query(api, signal) as {items: Notice[] | null};
      const items = data?.items === null ? [] : data?.items;
      if (!Array.isArray(items) || items.some(n => !validPublication(n) ||
          !validId(n.eventId) || typeof n.notified !== 'boolean')) throw Error();
      if (!signal.aborted) {
        set(items);
        onListed?.(items.length > 0);
      }
    }
    read().catch(() => { if (!signal.aborted) fail(true); });
    return () => controller.abort();
  }, [api, attempt, onListed]);
  if (failed) return (
    <p role="alert">{t.fees.unavailable} <Button variant="outline" onPress={reload}>{t.retry}</Button></p>
  );
  if (!items) return <p role="status">{t.fees.title} · {t.loading}</p>;
  if (!items.length) return null;
  return (
    <section className="space-y-3" data-sentry-block data-sentry-mask>
      <h2 className="text-xl font-bold">{t.fees.title}</h2>
      {items.map(item => <Statement key={item.publication} {...props} item={item} reload={reload}/>)}
    </section>
  );
}

function Statement({item, reload, api, labels: t, locale}: Props & {item: Notice; reload: () => void}) {
  const labels = t.fees;
  const [detail, set] = useState<Detail>();
  const [notified, mark] = useState(item.notified);
  const [busy, loading] = useState(false);
  const [error, fail] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const expired = useStayDeadline(item.expiresAt);
  useEffect(() => () => pending.current?.abort(), []);
  async function open(acknowledge: boolean) {
    if (pending.current || expired || document.hidden || (acknowledge && !detail)) return;
    const controller = new AbortController();
    pending.current = controller;
    loading(true);
    try {
      const data = await query(api, controller.signal, item, acknowledge) as Detail;
      const row = data?.row;
      if (!validPublication(data) || data.publication !== item.publication ||
          !Number.isSafeInteger(data.office) || data.office < 0 ||
          row?.self !== true || !['office', 'independent', 'cancelled'].includes(row.mode) ||
          typeof row.notified !== 'boolean' || (acknowledge && !row.notified) ||
          (row.fee !== null && !Number.isSafeInteger(row.fee)) ||
          amounts.some(key => !Number.isSafeInteger(row[key]))) throw Error();
      if (!controller.signal.aborted) {
        mark(row.notified);
        set(data);
      }
    } catch {
      if (controller.signal.aborted) return;
      set(undefined);
      fail(true);
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        loading(false);
      }
    }
  }
  if (expired) return <p role="status">{labels.expired}</p>;
  if (error) return (
    <p role="alert">{labels.changed} <Button variant="outline" onPress={reload}>{t.retry}</Button></p>
  );
  const row = detail?.row;
  const info = detail ?? item;
  const format = (n: number) => n.toLocaleString(locale);
  return (
    <article className="min-w-0 space-y-3 rounded-2xl border border-line bg-paper p-4 sm:p-6">
      <h3 className="text-lg font-semibold">{info.title}</h3>
      <div className="space-y-1 rounded-xl bg-primary-soft p-3">
        <p className="font-semibold">{info.status === 'closed' ? labels.closed : labels.published}</p>
        <p className="text-sm">{formatDate(locale, info.publishedAt)} (UTC+8)</p>
        <p role="status">{notified ? labels.notified : labels.review}</p>
      </div>
      {detail && row && (
        <div className="space-y-4">
          <div className="rounded-xl bg-cream p-4">
            <h4 className="font-bold">{labels.mine}</h4>
            <p>{row.balance > 0 ? labels.pay : row.balance < 0 ? labels.refund : labels.balanced}</p>
            <strong className="text-2xl tabular-nums">NT$ {format(Math.abs(row.balance))}</strong>
          </div>
          <dl className="divide-y divide-line">
            {(['fee', ...amounts] as const).map(key => {
              if (key === 'balance') return null;
              const value = row[key];
              const deduction = key === 'received' || key === 'advanced' || key === 'collected';
              return (
                <div key={key} className="flex flex-wrap justify-between gap-2 py-2">
                  <dt>{labels[key]}{key === 'share' && row.mode === 'office' && detail.office > 0 &&
                    ' · ' + labels.headcount.replace('{count}', format(detail.office))}</dt>
                  <dd className="font-semibold tabular-nums" dir="ltr">
                    {value === null ? labels.unassessed : format(deduction && value ? -value : value)}
                  </dd>
                </div>
              );
            })}
          </dl>
          <p className="text-sm text-muted">{labels.contact}</p>
          {!notified && <>
            <p>{labels.ackHint}</p>
            <Button className="w-full" isDisabled={busy} onPress={() => void open(true)}>{labels.ack}</Button>
          </>}
        </div>
      )}
      <Button variant="outline" isDisabled={busy}
        onPress={() => row ? set(undefined) : void open(false)}>
        {busy ? t.loading : row ? labels.hide : labels.show}
      </Button>
      <p className="text-sm text-muted">{labels.until} {formatDate(locale, info.expiresAt)} (UTC+8)</p>
    </article>
  );
}
