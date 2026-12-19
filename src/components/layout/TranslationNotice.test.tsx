import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {TranslationNotice} from './TranslationNotice';

afterEach(() => {vi.useRealTimers(); vi.restoreAllMocks(); sessionStorage.clear();});

function renderNotice(locale: 'zh-Hant' | 'zh-Hans' | 'en' | 'ja' | 'ko', message = 'AI notice') {
  return render(<TranslationNotice locale={locale} message={message} dismissLabel="Dismiss" regionLabel="Translation notice" />);
}

describe('TranslationNotice', () => {
  it.each(['getItem', 'setItem'] as const)('does not crash or repeat the notice if %s fails', method => {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('blocked'); });
    const locale = method === 'getItem' ? 'ja' : 'ko';
    const first = renderNotice(locale);
    expect(screen.getByRole('status')).toBeInTheDocument();
    first.unmount();
    renderNotice(locale);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the shared toast dismissible during focus and waits the full duration after blur', async () => {
    vi.useFakeTimers();
    renderNotice('en');
    const dismiss = screen.getByRole('button', {name: 'Dismiss'});
    act(() => dismiss.focus());
    await act(async () => vi.advanceTimersByTimeAsync(9000));
    expect(dismiss).toHaveFocus();
    act(() => dismiss.blur());
    await act(async () => vi.advanceTimersByTimeAsync(7999));
    expect(screen.getByRole('status')).toHaveAttribute('data-state', 'visible');
    await act(async () => vi.advanceTimersByTimeAsync(1));
    await act(async () => vi.advanceTimersByTimeAsync(150));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('honors manual dismissal while hovered', async () => {
    vi.useFakeTimers();
    renderNotice('en');
    fireEvent.pointerEnter(screen.getByRole('status'));
    await act(async () => vi.advanceTimersByTimeAsync(9000));
    fireEvent.click(screen.getByRole('button', {name: 'Dismiss'}));
    await act(async () => vi.advanceTimersByTimeAsync(150));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each(['en', 'ja', 'ko'] as const)('shows once per session for %s', async (locale) => {
    const first = renderNotice(locale);
    expect(await screen.findByRole('status')).toHaveTextContent('AI notice');
    first.unmount();

    renderNotice(locale);
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });

  it.each(['zh-Hant', 'zh-Hans'] as const)('does not show for %s', async locale => {
    renderNotice(locale);
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  });
});
