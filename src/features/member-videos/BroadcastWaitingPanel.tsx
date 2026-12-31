'use client';

import {useCallback, useEffect, useState, type ReactNode} from 'react';
import type {RecordingWatchView} from '@hallelujahhomechurch/hhc-web-client';
import type {Locale} from '@/i18n/locales';
import {usePrivateCover} from '@/lib/use-private-cover';
import type {createMemberVideoApi} from './api';
import {broadcastLabels, countdownSeconds} from './broadcast';
import {LiveChat} from './LiveChat';
import zoneStyles from './MemberVideoZone.module.css';
import {LiveCoverSurface} from './RecordingCover';
import {VideoInteractions} from './VideoInteractions';

export function BroadcastCover({
  api,
  id,
  title,
  revision,
  coverMode,
}: {
  api: ReturnType<typeof createMemberVideoApi>;
  id: string;
  title: string;
  revision: string | number;
  coverMode?: RecordingWatchView['coverMode'];
}) {
  const load = useCallback((signal: AbortSignal) => api.broadcastCover(id, signal), [api, id]);
  const url = usePrivateCover({
    scope: api,
    resource: `broadcast:${id}:${coverMode ?? 'unknown'}`,
    revision: String(revision),
    keepPrevious: true,
    retry: true,
    load,
  });
  return <LiveCoverSurface url={url ?? (coverMode === 'auto' ? '/assets/brand/church-live-v1.jpg' : undefined)} title={title} />;
}

export function BroadcastWaitingPanel({
  watch,
  locale,
  api,
  channelName,
  recommendations,
  expiredLabel,
}: {
  expiredLabel?: string;
  channelName?: string;
  recommendations?: ReactNode;
  watch: RecordingWatchView;
  locale: Locale;
  api: ReturnType<typeof createMemberVideoApi>;
}) {
  const labels = broadcastLabels[locale];
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState({serverNow: watch.serverNow, seconds: 0});
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(
      () => setElapsed({serverNow: watch.serverNow, seconds: (performance.now() - start) / 1000}),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [watch.serverNow]);
  const seconds = countdownSeconds(
    watch.scheduledAt,
    watch.serverNow,
    elapsed.serverNow === watch.serverNow ? elapsed.seconds : 0,
  );
  const clock = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');
  const message =
    watch.view === 'waiting'
      ? seconds > 0
        ? labels.startsIn.replace('{time}', clock)
        : labels.waiting
      : watch.view === 'processing'
        ? labels.processing
        : watch.view === 'cancelled'
          ? labels.cancelled
          : watch.view === 'expired'
            ? (expiredLabel ?? labels.unavailable)
            : labels.unavailable;
  const showChat = watch.view === 'waiting' || watch.view === 'processing';

  return (
    <div data-video-watch className={`${zoneStyles.video} grid min-w-0 gap-4`}>
      <div className="relative isolate grid aspect-video place-items-center overflow-hidden rounded-[14px] bg-neutral-950 text-white">
        <div className="absolute inset-0 -z-10" aria-hidden="true">
          <BroadcastCover
            key={watch.recordingId}
            coverMode={watch.coverMode}
            api={api}
            id={watch.recordingId}
            title={watch.title}
            revision={watch.cover ? `cover:${watch.cover.revision}` : `state:${watch.stateRevision}`}
          />
        </div>
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-black/70 px-4 py-2 text-center" role="status" aria-live={seconds > 0 ? 'off' : 'polite'}>
          {message}
        </p>
      </div>
      {showChat ? <LiveChat key={watch.recordingId} api={api} room={watch.recordingId} locale={locale} viewerCount={viewerCount} /> : null}
      <h1 className={zoneStyles.watchTitle}>{watch.title}</h1>
      <VideoInteractions
        recommendations={recommendations}
        api={api}
        id={watch.recordingId}
        publicId={watch.publicId}
        title={watch.title}
        channelName={channelName}
        locale={locale}
        live={true}
        liveMetrics={watch.view === 'waiting'}
        onViewerCount={setViewerCount}
        description={watch.description}
        date={watch.scheduledAt}
        dateKind="scheduled"
      />
    </div>
  );
}
