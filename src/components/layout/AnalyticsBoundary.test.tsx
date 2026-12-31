// @vitest-environment-options {"url":"https://www.alive.org.tw/en/news"}
import {fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {analyticsCookieName, analyticsMessages, readAnalyticsChoice} from '@hallelujahhomechurch/preferences';
import {AnalyticsBoundary} from './AnalyticsBoundary';

const markAnalyticsStarted = vi.fn();
vi.mock('./MediaDocument', () => ({useMediaDocument: () => ({analyticsAllowed: true, markAnalyticsStarted})}));
vi.mock('next/navigation', () => ({usePathname: () => '/en/news', useSearchParams: () => new URLSearchParams()}));
vi.mock('@hallelujahhomechurch/preferences', async importOriginal => ({
  ...await importOriginal<typeof import('@hallelujahhomechurch/preferences')>(),
  createAnalyticsController: () => ({sync: vi.fn(), dispose: vi.fn(), requiresDocumentNavigation: () => false})
}));

afterEach(() => {
  vi.unstubAllEnvs();
  document.cookie = analyticsCookieName + '=; Max-Age=0; Path=/; Domain=alive.org.tw; Secure';
});

it.each(['allow', 'deny'] as const)('returns focus to the new summary after %s', action => {
  vi.stubEnv('NEXT_PUBLIC_GA_MEASUREMENT_ID', 'G-TEST12345');
  render(<AnalyticsBoundary locale="en"><main /></AnalyticsBoundary>);
  const button = screen.getByRole('button', {name: analyticsMessages.en[action]});
  button.focus();
  fireEvent.click(button);
  expect(readAnalyticsChoice(document.cookie)).toBe(action === 'allow' ? 'granted' : 'denied');
  expect(screen.getByText(analyticsMessages.en.title)).toHaveFocus();
  expect(document.querySelector('details')).not.toHaveAttribute('open');
});
