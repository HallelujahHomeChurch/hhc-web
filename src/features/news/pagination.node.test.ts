import {expect, it} from 'vitest';
import {newsPageNumber, newsDetailHref} from './pagination';

it('only accepts one bounded positive page number', () => {
  for (const value of [null, undefined, '0', '01', '2abc', ['2', '3'], '9'.repeat(100)]) {
    expect(newsPageNumber(value)).toBe(1);
  }
  expect(newsPageNumber('2')).toBe(2);
});

it('does not attach local list state to external links or custom URLs', () => {
  for (const href of ['https://example.org/story', '//example.org', '/en/news/story?source=event', '/en/other']) {
    expect(newsDetailHref(href, 2)).toBe(href);
  }
});
