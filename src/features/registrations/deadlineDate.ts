import type {Locale} from '@/i18n/locales';

export function formatDeadlineDate(locale: Locale, boundary: number) {
  // Display the last accepted day in Taiwan. The API still uses the exclusive cutoff.
  return new Date(boundary - 1).toLocaleDateString(locale, {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  });
}
