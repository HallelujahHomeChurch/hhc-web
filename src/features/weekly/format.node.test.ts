import {describe, expect, it} from 'vitest';
import {resolveWeeklyCopy, weeklyPdfNotice} from './format';
import type {WeeklyIssue} from './types';

const issue: WeeklyIssue = {
  id: 'issue-1',
  date: '2026-08-10',
  versions: [
    {issueId: 'issue-1', series: 'general', locale: 'zh-Hant', date: '2026-08-10', title: '繁中標題', subtitle: '繁中副標', downloadName: 'zh-Hant.pdf'},
    {issueId: 'issue-1', series: 'general', locale: 'zh-Hans', date: '2026-08-10', title: '', subtitle: '', downloadName: 'zh-Hans.pdf'},
    {issueId: 'issue-1', series: 'general', locale: 'en', date: '2026-08-10', title: 'English title', subtitle: '', downloadName: 'en.pdf'}
  ]
};

describe('resolveWeeklyCopy', () => {
  it('uses exact edition copy, then Traditional Chinese fallback', () => {
    expect(resolveWeeklyCopy(issue, 'en')?.locale).toBe('en');
    expect(resolveWeeklyCopy(issue, 'zh-Hans')?.locale).toBe('zh-Hant');
    expect(resolveWeeklyCopy(issue, 'ja')?.locale).toBe('zh-Hant');
    expect(resolveWeeklyCopy(issue, 'ko')?.locale).toBe('zh-Hant');
  });
});

describe('weeklyPdfNotice', () => {
  const edition = {...issue.versions[1], issueNumber: 1668, pdfPublished: true};

  it('only annotates published general Simplified PDFs from the verified set', () => {
    for (const issueNumber of [1668, 1253, 997, 940]) {
      expect(weeklyPdfNotice({...edition, issueNumber}, 'zh-Hant')).toBe('原版部分內容為繁體');
    }
    const special = {...edition, issueNumber: 1581};
    expect(weeklyPdfNotice(special, 'zh-Hant')).toBe('原版部分內容為繁體，第四首詩歌與繁體版不同。');
    expect(weeklyPdfNotice(special, 'zh-Hans')).toBe('原版部分内容为繁体，第四首诗歌与繁体版不同。');
    expect(weeklyPdfNotice({...special, pdfPublished: false}, 'zh-Hant')).toBeUndefined();
    expect(weeklyPdfNotice({...special, locale: 'zh-Hant'}, 'zh-Hant')).toBeUndefined();
    for (const issueNumber of [undefined, 1737, 1649, 1320]) {
      expect(weeklyPdfNotice({...edition, issueNumber}, 'zh-Hant')).toBeUndefined();
    }
    expect(weeklyPdfNotice({...edition, series: 'children'}, 'zh-Hant')).toBeUndefined();
    expect(weeklyPdfNotice({...edition, locale: 'zh-Hant'}, 'zh-Hant')).toBeUndefined();
    expect(weeklyPdfNotice({...edition, locale: 'en'}, 'zh-Hans')).toBeUndefined();
    expect(weeklyPdfNotice({...edition, pdfPublished: false, onlineRevision: 2}, 'zh-Hans')).toBeUndefined();
    expect(weeklyPdfNotice({...edition, pdfPublished: undefined}, 'zh-Hans')).toBeUndefined();
  });
});
