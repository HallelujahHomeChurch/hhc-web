import {bulletinEditions} from '@hallelujahhomechurch/preferences';
import {validIssueNumber, weeklyEntryTarget} from '@/features/weekly/entry-target';

/** Selectors identify content only; no identity, tokens or arbitrary redirects survive. */
export function legalReturnURL(value: string): string | undefined {
  if (value.length > 2048 || /[\\\r\n]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.origin !== 'https://www.alive.org.tw' || url.username || url.password || url.hash) return undefined;
    if (/^\/video\/[A-Za-z0-9_-]{11}$/.test(url.pathname)) {
      if (url.search && (!/^\?t=(0|[1-9]\d{0,5})$/.test(url.search) || Number(url.searchParams.get('t')) > 604800)) return undefined;
      return url.href;
    }
    const route = url.pathname.match(/^\/(zh-Hant|zh-Hans|en|ja|ko)\/(literature-ministry|member-videos|privacy-policy|terms-of-use)(.*)$/);
    if (!route) return undefined;
    if (route[2] !== 'literature-ministry') return !route[3] && !url.search ? url.href : undefined;
    if (route[3]) {
      const reader = route[3].match(/^\/([1-9]\d{0,9})\/read\/(general|children)\/(zh-Hant|zh-Hans|en)$/);
      return !url.search && reader && validIssueNumber(reader[1]) && bulletinEditions.some(edition => edition.series === reader[2] && edition.locale === reader[3]) ? url.href : undefined;
    }
    const allowed: Record<string, (value: string) => boolean> = {
      series: value => value === 'general' || value === 'children',
      contentLocale: value => ['zh-Hant', 'zh-Hans', 'en'].includes(value),
      issueNumber: validIssueNumber,
      issue: validIssueNumber,
      year: value => /^[1-9]\d{3}$/.test(value),
      page: value => /^[1-9]\d{0,5}$/.test(value),
      mode: value => value === 'online' || value === 'pdf'
    };
    for (const [key, entry] of url.searchParams) {
      if (!Object.hasOwn(allowed, key) || url.searchParams.getAll(key).length !== 1 || !allowed[key](entry)) return undefined;
    }
    const target = weeklyEntryTarget(url.searchParams);
    if (target === null || (target && (url.searchParams.has('year') || url.searchParams.has('issue')))) return undefined;
    return url.href;
  } catch { return undefined; }
}
