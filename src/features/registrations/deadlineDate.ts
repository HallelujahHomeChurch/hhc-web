import type {Locale} from '@/i18n/locales';

export function formatDeadlineDate(locale: Locale, boundary: number) {
  // Display the last accepted day in Taiwan. The API still uses the exclusive cutoff.
  return taiwanDate(locale,boundary-1);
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
