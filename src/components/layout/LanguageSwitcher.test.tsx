import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';
import {getLocaleCookie} from '@/i18n/locales';
import {LanguageSwitcher} from './LanguageSwitcher';

describe('LanguageSwitcher', () => {
  it('selects once, closes, restores focus, and disables while navigating', async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    render(<LanguageSwitcher label="語言" locale="zh-Hant" pathname="/zh-Hant" navigate={navigate} />);

    const trigger = screen.getByRole('button', {name: /繁體中文/});
    await user.click(trigger);
    await user.click(screen.getByRole('option', {name: '日本語'}));
    await user.click(trigger);

    expect(trigger).toHaveTextContent('日本語');
    expect(trigger).toBeDisabled();
    expect(trigger.closest('[aria-busy="true"]')).not.toBeNull();
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/ja');
  });

  it.each([
    ['?t=37&state=fixture&token=private#sample', '?t=37'],
    ['?t=0#sample', '?t=0'],
    ['?t=604800', '?t=604800'],
    ['?t=37&t=37', ''],
    ['?t=604801', ''],
    ['?t=01', ''],
    ['?code=fixture#sample', ''],
    ['#sample', '']
  ])('sets the locale cookie and navigates to the short video with only a unique valid time for %s', async (suffix, expected) => {
    const user = userEvent.setup();
    const pathname = '/video/FA0AoBO02uU';
    const url = new URL(pathname + suffix, window.location.origin);
    const assign = vi.fn();
    const cookie = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {});
    vi.stubGlobal('location', Object.assign(url, {assign}));
    try {
      render(<LanguageSwitcher label="語言" locale="zh-Hant" pathname={pathname} />);
      await user.click(screen.getByRole('button', {name: /繁體中文/}));
      await user.click(screen.getByRole('option', {name: '日本語'}));
      expect(cookie).toHaveBeenCalledWith(getLocaleCookie('ja'));
      expect(cookie).toHaveBeenCalledBefore(assign);
      expect(assign).toHaveBeenCalledExactlyOnceWith(pathname + expected);
    } finally {
      cookie.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

it('restores the page language and re-enables switching on a back-forward cache return', async () => {
  const user = userEvent.setup();
  const navigate = vi.fn();
  render(<LanguageSwitcher label="語言" locale="zh-Hant" pathname="/zh-Hant/news" navigate={navigate} />);
  const trigger = screen.getByRole('button', {name: /繁體中文/});
  await user.click(trigger);
  await user.click(screen.getByRole('option', {name:'日本語'}));
  fireEvent(window, new PageTransitionEvent('pageshow', {persisted:true}));
  expect(trigger).toBeEnabled();
  expect(trigger).toHaveTextContent('繁中');
  await user.click(trigger);
  await user.click(screen.getByRole('option', {name:'日本語'}));
  expect(navigate).toHaveBeenCalledTimes(2);
});

it.each([
  ['/zh-Hant/literature-ministry', '?series=children&contentLocale=en&issueNumber=1300&mode=online&token=fixture', '/ja/literature-ministry?series=children&issueNumber=1300&contentLocale=en&mode=online'],
  ['/zh-Hant/literature-ministry', '?series=children&contentLocale=en&issueNumber=1300&issueNumber=1', '/ja/literature-ministry?issueNumber='],
  ['/zh-Hant/news', '?page=2&extra=1', '/ja/news?page=2']
])('retains only valid page state on %s%s', async (pathname, search, expected) => {
  const navigate = vi.fn();
  vi.stubGlobal('location', new URL(pathname+search,window.location.origin));
  try {
    render(<LanguageSwitcher label="語言" locale="zh-Hant" pathname={pathname} navigate={navigate}/>);
    await userEvent.click(screen.getByRole('button',{name:/繁體中文/}));
    await userEvent.click(screen.getByRole('option',{name:'日本語'}));
    expect(navigate).toHaveBeenCalledExactlyOnceWith(expected);
  } finally {vi.unstubAllGlobals();}
});
