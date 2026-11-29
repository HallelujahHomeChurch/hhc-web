import {act, render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {LiveChat} from './LiveChat';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows the official reply when a staff member opens the room during viewing', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({matches: true, addEventListener() {}, removeEventListener() {}}));
  const frame = 'id: room:1\ndata: ' + JSON.stringify({
    id: 'one', authorKind: 'official', text: '大家平安', displayName: '哈利路亞家教會', avatarUrl: '/assets/brand/logo.png',
  }) + '\n\n';
  const chatEvents = vi.fn().mockResolvedValueOnce(new Response(null, {status: 404}))
    .mockResolvedValueOnce(new Response(frame, {headers: {'Content-Type': 'text/event-stream'}}));
  const view = render(<LiveChat api={{chatEvents, postChat: vi.fn()}} room="room" locale="zh-Hant"/>);
  await act(async () => {});
  expect(screen.queryByRole('log')).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(25000); });
  expect(screen.getByText('哈利路亞家教會')).toBeVisible();
  expect(screen.getByText('大家平安')).toBeVisible();
  expect(chatEvents).toHaveBeenCalledTimes(2);
  view.unmount();
});
