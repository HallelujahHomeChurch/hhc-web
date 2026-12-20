'use client';

import {useEffect, useState} from 'react';
import type {components} from '@hallelujahhomechurch/operations-client';
import type {Locale} from '@/i18n/locales';

type Meeting = components['schemas']['PublicMeeting'];
type Labels = {
  empty: string;
  failed: string;
  retry: string;
  loading: string;
  timezone: string;
};

export function UpcomingMeetings({
  locale,
  labels,
}: {
  locale: Locale;
  labels: Labels;
}) {
  const [meetings, setMeetings] = useState<Meeting[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/meetings', {
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) throw Error('meetings unavailable');
        const rows: Meeting[] = await response.json();
        if (!Array.isArray(rows)) throw Error('invalid meeting list');
        if (!controller.signal.aborted) setMeetings(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  if (failed)
    return (
      <div role="alert">
        {labels.failed}{' '}
        <button
          type="button"
          className="min-h-11 underline"
          onClick={() => {
            setFailed(false);
            setAttempt((value) => value + 1);
          }}
        >
          {labels.retry}
        </button>
      </div>
    );
  if (!meetings) return <p role="status">{labels.loading}</p>;
  const upcoming = meetings
    .filter((row) => row.nextOccurrence?.status === 'scheduled')
    .sort(
      (a, b) =>
        Date.parse(a.nextOccurrence!.startsAt) -
        Date.parse(b.nextOccurrence!.startsAt),
    );
  if (!upcoming.length) return <p>{labels.empty}</p>;
  const formatter = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Taipei',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return (
    <>
      <p className="mb-3 text-sm text-muted">{labels.timezone}</p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-paper px-5">
        {upcoming.map((meeting) => {
          const occurrence = meeting.nextOccurrence!;
          return (
            <li className="py-4" key={meeting.key}>
              <h2 className="text-lg font-semibold">{meeting.name}</h2>
              <p>
                {formatter.formatRange(
                  new Date(occurrence.startsAt),
                  new Date(occurrence.endsAt),
                )}
              </p>
              {occurrence.venueName && (
                <p className="text-muted">{occurrence.venueName}</p>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
