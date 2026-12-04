import {act, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {LiveChat} from './LiveChat';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows the official reply when a staff member opens the room during viewing', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({matches: true, addEventListener() {}, removeEventListener() {}}));
  const frame =
    'id: room:1\ndata: ' +
    JSON.stringify({
      id: 'one',
      authorKind: 'official',
      text: '大家平安',
      displayName: '哈利路亞家教會',
      avatarUrl: '/assets/brand/logo.png',
    }) +
    '\n\n';
  const chatEvents = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, {status: 404}))
    .mockResolvedValueOnce(new Response(frame, {headers: {'Content-Type': 'text/event-stream'}}));
  const view = render(<LiveChat api={{chatEvents, postChat: vi.fn()}} room="room" locale="zh-Hant" />);
  await act(async () => {});
  expect(screen.queryByRole('log')).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(25000);
  });
  expect(screen.getByText('哈利路亞家教會')).toBeVisible();
  expect(screen.getByText('大家平安')).toBeVisible();
  expect(chatEvents).toHaveBeenCalledTimes(2);
  view.unmount();
});

it('opens by default on mobile, collapses to a preview teaser on close, and preserves the 16:9 player strip on keyboard open', async () => {
  vi.stubGlobal('matchMedia', () => ({matches: false, addEventListener() {}, removeEventListener() {}}));
  const listeners = new Set<() => void>();
  const mockViewport = {
    width: 390,
    height: 844,
    offsetTop: 0,
    offsetLeft: 0,
    addEventListener(_type: string, fn: () => void) {
      listeners.add(fn);
    },
    removeEventListener(_type: string, fn: () => void) {
      listeners.delete(fn);
    },
  };
  Object.defineProperty(window, 'innerHeight', {configurable: true, value: 844});
  Object.defineProperty(window, 'visualViewport', {configurable: true, value: mockViewport});

  const frame =
    'id: room:1\ndata: ' +
    JSON.stringify({
      id: 'm1',
      authorKind: 'member',
      text: '主日平安！',
      displayName: '王弟兄',
    }) +
    '\n\n';
  const chatEvents = vi
    .fn()
    .mockImplementation(() => Promise.resolve(new Response(frame, {headers: {'Content-Type': 'text/event-stream'}})));

  const view = render(<LiveChat api={{chatEvents, postChat: vi.fn()}} room="room" locale="zh-Hant" viewerCount={128} />);
  expect(await screen.findByRole('log')).toBeVisible();
  expect(screen.getByText('128')).toBeVisible();
  expect(view.container.querySelector('[data-live-chat]')).toHaveAttribute('data-open', 'true');

  const input = screen.getByLabelText('聊天…');
  input.focus();
  mockViewport.height = 500;
  act(() => {
    for (const fn of listeners) fn();
  });

  const panel = view.container.querySelector('.hhc-live-chat__panel') as HTMLElement;
  expect(panel).toHaveAttribute('data-keyboard');
  expect(panel.style.getPropertyValue('--chat-player-strip')).toBe('219px');

  fireEvent.click(screen.getByRole('button', {name: '關閉聊天室'}));
  expect(view.container.querySelector('[data-live-chat]')).toHaveAttribute('data-open', 'false');
  const reopen = screen.getByRole('button', {name: '顯示聊天室'});
  expect(reopen).toHaveTextContent('王弟兄: 主日平安！');

  fireEvent.click(reopen);
  expect(await screen.findByRole('log')).toBeVisible();
  view.unmount();
});
