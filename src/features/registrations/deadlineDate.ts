import type {Locale} from '@/i18n/locales';

export function formatDeadlineDate(locale: Locale, boundary: number) {
  // Display the last accepted day in Taiwan. The API still uses the exclusive cutoff.
  return taiwanDate(locale,boundary-1);
}

export function personalDeadline(locale: Locale, value: string) {
  const last = Date.parse(value) - 1;
  return taiwanDate(locale,last) + ' ' + new Date(last).toLocaleTimeString(locale,{
    timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  });
}

function taiwanDate(locale: Locale, instant: number) {
  return new Date(instant).toLocaleDateString(locale, {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  });
}

export function eventDates(locale: Locale, row?: {startsAt?: string; endsAt:string}) {
  if (!row?.startsAt) return;
  const start=Date.parse(row.startsAt), end=Date.parse(row.endsAt);
  if (!(start<end)) return;
  const first=taiwanDate(locale,start), last=formatDeadlineDate(locale,end);
  return first===last?first:`${first} – ${last}`;
}

// Account compares the event's Taipei calendar date, clamping to the last day of the target month.
export function minimumPassportExpiry(row: object) {
  if (!('startsAt' in row) || typeof row.startsAt !== 'string') return;
  const start = new Date(Date.parse(row.startsAt) + 8 * 3600000);
  if (!Number.isFinite(start.getTime())) return;
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 7, 0));
  last.setUTCDate(Math.min(last.getUTCDate(), start.getUTCDate()));
  return last.toISOString().slice(0, 10);
}
