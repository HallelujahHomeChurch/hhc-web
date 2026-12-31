import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {expect, it, vi} from 'vitest';
import {locales} from '@/i18n/locales';
import {getMessages} from '@/i18n/messages';
import {PassportCountrySelect} from './PassportCountrySelect';

it.each(locales)('orders passport countries by displayed name without selecting one in %s', async locale => {
  const labels = getMessages(locale).registrations;
  const onChange = vi.fn();
  render(<PassportCountrySelect locale={locale} labels={labels} label={labels.nationality}
    invalid={false} onChange={onChange} />);
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent(labels.passportCountry.choose);
  await userEvent.click(button);
  const list = await screen.findByRole('listbox');
  const [unset, ...names] = Array.from(list.querySelectorAll('[role="option"]'), row => row.textContent ?? '');
  expect(unset).toBe(labels.unspecified);
  expect(names).toContain({'zh-Hant':'中華民國','zh-Hans':'中华民国',en:'Republic of China',ja:'中華民国',ko:'중화민국'}[locale]);
  expect(names).toEqual([...names].sort(new Intl.Collator(locale).compare));
  expect(onChange).not.toHaveBeenCalled();
});

it('preserves an existing issuer during alias searches until an explicit choice', async () => {
  const labels = getMessages('en').registrations;
  const onChange = vi.fn();
  render(<PassportCountrySelect locale="en" labels={labels} label={labels.issuingCountry}
    value="JP" invalid={false} onChange={onChange} />);
  const button = screen.getByRole('button');
  expect(button).toHaveTextContent('Japan');
  await userEvent.click(button);
  const search = await screen.findByRole('searchbox');
  for (const value of ['台灣', '臺灣', '台湾', '中華民國', 'Taiwan', 'ＴＷＮ']) {
    fireEvent.change(search, {target: {value}});
    expect(await screen.findByRole('option', {name: 'Republic of China'})).toBeVisible();
  }
  fireEvent.change(search, {target: {value: 'MYS'}});
  const option = await screen.findByRole('option', {name: 'Malaysia'});
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(option);
  expect(onChange).toHaveBeenCalledExactlyOnceWith('MY');
});
