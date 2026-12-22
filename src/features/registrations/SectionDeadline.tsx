import type {Locale} from '@/i18n/locales';
import type {Labels} from './PassportFields';
import {useStayDeadline} from './stayDeadline';

const warningWindow = 24 * 60 * 60 * 1000;

export function SectionDeadline({
  until, labels: t, locale, signup, label, closedLabel,
}: {
  until?: string;
  labels: Labels;
  locale: Locale;
  signup?: boolean;
  label?: string;
  closedLabel?: string;
}) {
  const boundary = Date.parse(until ?? '');
  const expired = useStayDeadline(until);
  const soon = useStayDeadline(Number.isFinite(boundary)
    ? new Date(boundary - warningWindow).toISOString() : undefined);
  if (!Number.isFinite(boundary)) return null;
  if (expired) return <p className="text-sm text-muted">{closedLabel ?? t.closed}</p>;

  // The server's exclusive cutoff remains authoritative, even for individual extensions.
  const last = new Date(boundary - 1);
  const display = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(last).replace(/\s+/g, ' ');
  const prefix = label ?? (signup ? t.sectionDates.signup : t.sectionDates.edit);
  return (
    <p className={`flex items-center gap-1.5 text-sm ${soon ? 'font-semibold text-amber-800 dark:text-amber-300' : 'text-muted'}`}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true" className="shrink-0">
        <circle cx="8" cy="8" r="7" /><path d="M8 3.5V8l3 2" />
      </svg>
      <time dateTime={last.toISOString()} title={t.annualDates.title}>
        {soon && t.sectionDates.soon + ' · '}{prefix} {display}
      </time>
    </p>
  );
}
