import {render, screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {UpcomingMeetings} from './UpcomingMeetings';
import {getMessages} from '@/i18n/messages';

afterEach(() => vi.unstubAllGlobals());
it('guides attendees to the main venue of the next occurrence after a one-week move', async () => {
  const meeting = {
    key: 'sunday',
    name: '主日',
    venueName: '台北會堂',
    nextOccurrence: {
      startsAt: '2026-12-06T06:00:00Z',
      endsAt: '2026-12-06T09:00:00Z',
      status: 'scheduled',
      venueName: '多功能教室',
    },
  };
  const fetcher = vi.fn().mockResolvedValue(Response.json([meeting]));
  vi.stubGlobal('fetch', fetcher);
  render(
    <UpcomingMeetings
      locale="zh-Hant"
      labels={getMessages('zh-Hant').meetings}
    />,
  );
  expect(await screen.findByText('多功能教室')).toBeVisible();
  expect(screen.queryByText('台北會堂')).not.toBeInTheDocument();
  expect(screen.getByText(/14:00/)).toHaveTextContent('17:00');
  expect(fetcher.mock.calls[0][0]).toBe('/api/meetings');
});
