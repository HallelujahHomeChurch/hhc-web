import {createTranslator} from 'next-intl';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {productLocales} from '@/i18n/locales';
import {messagesByLocale} from '@/i18n/messages';
import {MinistryApiError} from './api';
import {errorMessageKey} from './errors';

function flatten(value: object, path = ''): [string, string][] {
  return Object.entries(value).flatMap(([key, item]) => typeof item === 'string' ? [[path + key, item] as [string, string]] : flatten(item, `${path}${key}.`));
}
const catalog = (locale: keyof typeof messagesByLocale) => flatten(messagesByLocale[locale].ministrySchedule);
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map(match => match[1]))].sort();
const base = new Map(catalog('zh-Hant'));
const draft = readFileSync('docs/work/ministry-schedule/openapi-draft.yaml', 'utf8');

describe('ministry schedule messages', () => {
  it.each(productLocales)('has every message, with the same values and valid syntax, in %s', locale => {
    const entries = catalog(locale);
    expect(entries.map(([key]) => key)).toEqual([...base.keys()]);
    const translate = createTranslator({locale, messages: messagesByLocale[locale], namespace: 'ministrySchedule', onError: error => { throw error; }}) as unknown as
      (key: string, values: Record<string, string | number>) => string;
    for (const [key, text] of entries) {
      const names = placeholders(text);
      expect(names, key).toEqual(placeholders(base.get(key)!));
      const result = translate(key, Object.fromEntries(names.map(name => [name, 2])));
      expect(result, key).not.toMatch(/[{}]/);
      expect(result.trim(), key).not.toBe('');
    }
  });

  it('covers every code the contract draft can return', () => {
    const listed = [...draft.matchAll(/enum: \[([^\]]+)\]/g)].map(match => match[1].split(',').map(code => code.trim()));
    const has = (group: string, first: string) => {
      const codes = listed.find(items => items[0] === first)!;
      for (const code of codes) expect(base.has(`${group}.${code}`), `${group}.${code}`).toBe(true);
    };
    has('status', 'unscheduled');
    has('issue', 'servant_time_conflict');
    has('repreview', 'preview_expired');
    has('publication', 'awaiting_confirmation');
    has('editor', 'member_unavailable');
    const conflicts = [...draft.slice(draft.indexOf('    Conflict:'), draft.indexOf('    PreconditionFailed:')).matchAll(/^ +- (\w+)：/gm)].map(match => match[1]);
    expect(conflicts).toHaveLength(10);
    for (const code of [...conflicts, ...[...draft.matchAll(/代碼 (\w+)/g)].map(match => match[1])]) {
      expect(errorMessageKey(new MinistryApiError(418, code)), code).toBe(code);
    }
  });
});

describe('error messages', () => {
  it('separates a missing version from an account that needs attention', () => {
    expect(errorMessageKey(new MinistryApiError(428, 'precondition_required'))).toBe('precondition_required');
    expect(errorMessageKey(new MinistryApiError(428, 'legal_acceptance_required'))).toBe('account_action_required');
  });

  it('falls back to the status, then to a general message', () => {
    expect(errorMessageKey(new MinistryApiError(503, 'unknown'))).toBe('dependency_unavailable');
    expect(errorMessageKey(new MinistryApiError(200, 'invalid_response'))).toBe('unknown');
    expect(errorMessageKey(new MinistryApiError(500, 'toString'))).toBe('unknown');
    expect(errorMessageKey(new TypeError('Failed to fetch'))).toBe('network');
  });
});
