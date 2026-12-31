import type {Locale} from '@/i18n/locales';
import type {WeeklyBulletin, WeeklyIssue} from './types';

export function formatIssueNumber(locale: Locale, issueNumber?: number) {
  if (!issueNumber) return null;
  if (locale === 'en') return `Issue ${issueNumber}`;
  if (locale === 'ja') return `第${issueNumber}号`;
  if (locale === 'ko') return `제${issueNumber}호`;
  return `第 ${issueNumber} 期`;
}

export function resolveWeeklyCopy(issue: WeeklyIssue, locale: Locale) {
  const hasTitle = (version: WeeklyIssue['versions'][number]) => Boolean(version.title.trim());
  return issue.versions.find((version) => version.locale === locale && hasTitle(version))
    ?? issue.versions.find((version) => version.locale === 'zh-Hant' && hasTitle(version))
    ?? issue.versions.find(hasTitle)
    ?? null;
}

// These original Simplified PDFs were checked against their Traditional editions.
// Recheck the original and update this list whenever a PDF is replaced.
const mixedScriptOriginals = new Set([
  1668, 1665, 1662, 1631, 1467, 1463, 1461, 1446, 1415, 1372,
  1354, 1330, 1328, 1325, 1307, 1295, 1289, 1283, 1280, 1263,
  1254, 1253, 1250, 1246, 1236, 1231, 1222, 1218, 1207, 1203,
  1175, 1151, 1072, 1016, 1015, 1013, 997, 995, 978, 975, 940
]);

const originalNotices: Record<Locale, string> = {
  'zh-Hant': '原版部分內容為繁體',
  'zh-Hans': '原版部分内容为繁体',
  en: 'Parts of the original PDF use Traditional Chinese.',
  ja: '原版の一部に繁体字が使われています。',
  ko: '원본의 일부는 번체자로 작성되었습니다.'
};

const fourthHymnNotices: Record<Locale, string> = {
  'zh-Hant': '原版部分內容為繁體，第四首詩歌與繁體版不同。',
  'zh-Hans': '原版部分内容为繁体，第四首诗歌与繁体版不同。',
  en: 'Parts of the original PDF use Traditional Chinese. The fourth hymn differs from the Traditional Chinese edition.',
  ja: '原版の一部に繁体字が使われています。4曲目の賛美歌は繁体字版と異なります。',
  ko: '원본의 일부는 번체자로 작성되었습니다. 네 번째 찬양은 번체자판과 다릅니다.'
};

export function weeklyPdfNotice(version: WeeklyBulletin, locale: Locale) {
  if (version.series !== 'general' || version.locale !== 'zh-Hans' || !version.pdfPublished) return;
  if (version.issueNumber === 1581) return fourthHymnNotices[locale];
  if (version.issueNumber && mixedScriptOriginals.has(version.issueNumber)) return originalNotices[locale];
}
