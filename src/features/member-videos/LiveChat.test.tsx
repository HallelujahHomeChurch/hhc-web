import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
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
  vi.stubGlobal('innerHeight', 844);
  vi.stubGlobal('visualViewport', mockViewport);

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

  await waitFor(() => expect(listeners.size).toBeGreaterThan(0));
  expect(await screen.findByText('主日平安！')).toBeVisible();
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

it('announces an initial outage, clears it on 404 and probes once when the room reopens', async () => {
  vi.useFakeTimers();
  const chatEvents = vi.fn()
    .mockResolvedValueOnce(new Response(null, {status: 503}))
    .mockResolvedValueOnce(new Response(null, {status: 404}))
    .mockResolvedValueOnce(new Response(new ReadableStream(), {headers: {'Content-Type': 'text/event-stream'}}));
  const postChat = vi.fn();
  const view = render(<LiveChat api={{chatEvents, postChat}} room="room" locale="en" />);
  await act(async () => {});
  expect(screen.getByRole('status')).toHaveTextContent('Reconnecting…');
  expect(screen.queryByRole('textbox')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(400));
  expect(screen.queryByText('Reconnecting…')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(25000));
  expect(screen.getByRole('log')).toBeVisible();
  expect(chatEvents).toHaveBeenCalledTimes(3);
  expect(postChat).not.toHaveBeenCalled();
  view.unmount();
});

it('holds older messages while reconnecting, resumes only on jump and resets an expired cursor without resending', async () => {
  vi.useFakeTimers();
  const stream = (id: string) => new Response(
    'id: room:'+id+'\ndata: '+JSON.stringify({id, text: 'Message '+id})+'\n\n',
    {headers: {'Content-Type': 'text/event-stream'}},
  );
  const chatEvents = vi.fn()
    .mockResolvedValueOnce(stream('one'))
    .mockResolvedValueOnce(stream('two'))
    .mockResolvedValueOnce(new Response(null, {status: 409}))
    .mockResolvedValueOnce(stream('fresh'))
    .mockResolvedValueOnce(new Response(null, {status: 403}));
  const postChat = vi.fn();
  const view = render(<LiveChat api={{chatEvents, postChat}} room="room" locale="en" />);
  await act(async () => {});
  const log=screen.getByRole('log');
  const field=screen.getByRole('textbox');
  field.focus();
  fireEvent.change(field,{target:{value:'Draft'}});
  Object.defineProperties(log,{scrollHeight:{value:900},clientHeight:{value:200}});
  log.scrollTop=240;
  fireEvent.scroll(log);
  await act(async () => vi.advanceTimersByTimeAsync(400));
  expect(screen.queryByText('Message two')).toBeNull();
  expect(log.scrollTop).toBe(240);
  expect(field).toHaveFocus();
  expect(field).toHaveValue('Draft');
  fireEvent.click(screen.getByRole('button',{name:'Jump to latest'}));
  expect(screen.getByText('Message two')).toBeVisible();
  expect(log.scrollTop).toBe(900);
  await act(async () => vi.advanceTimersByTimeAsync(1200));
  expect(screen.getByText('Message fresh')).toBeVisible();
  expect(screen.queryByText('Message two')).toBeNull();
  expect(chatEvents.mock.calls.map(call=>call[1])).toEqual(['','room:one','room:two','']);
  await act(async () => vi.advanceTimersByTimeAsync(30000));
  expect(screen.queryByRole('log')).toBeNull();
  expect(screen.queryByText('Reconnecting…')).toBeNull();
  expect(chatEvents).toHaveBeenCalledTimes(5);
  expect(postChat).not.toHaveBeenCalled();
  view.unmount();
});
