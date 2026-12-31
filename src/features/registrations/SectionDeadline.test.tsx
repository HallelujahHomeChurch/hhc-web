import {expect, it, vi} from 'vitest';
import {act, render, screen} from '@testing-library/react';
import {getMessages} from '@/i18n/messages';
import {SectionDeadline} from './SectionDeadline';

const labels = getMessages('zh-Hant').registrations;

it('switches to a warning exactly 24 hours before a Taiwan cutoff and closes at the exclusive boundary', () => {
  vi.useFakeTimers();
  try {
    const until = '2027-01-31T16:00:00Z';
    vi.setSystemTime(Date.parse(until) - 86400001);
    const page = render(<SectionDeadline labels={labels} locale="zh-Hant" until={until} />);
    expect(screen.getByText('可修改至 2027/01/31')).toHaveAttribute('datetime', '2027-01-31T15:59:59.999Z');
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('即將截止 · 可修改至 2027/01/31')).toBeVisible();
    act(() => vi.advanceTimersByTime(86399999));
    expect(screen.getByText(/即將截止/)).toBeVisible();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText(labels.closed)).toBeVisible();
    expect(page.container.querySelector('time')).toBeNull();
    page.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it.each([undefined, 'invalid'])('omits a missing or invalid deadline (%s)', until => {
  const page = render(<SectionDeadline labels={labels} locale="zh-Hant" until={until} />);
  expect(page.container).toBeEmptyDOMElement();
});
