'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import {LoadMoreTrigger} from '@hallelujahhomechurch/ui';
import {CardActions} from './MobileCard';
import {MediaCard} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import type {RecordingWatchView} from '@hallelujahhomechurch/hhc-web-client';
import type {Locale} from '@/i18n/locales';
import type {createMemberVideoApi} from './api';
import {BroadcastCover} from './BroadcastWaitingPanel';
import {broadcastLabels, broadcastPollDelay} from './broadcast';
import styles from './MemberVideoZone.module.css';
import {videoWatchPath} from './share';
import {catalogLabels} from './catalog-labels';
import {videoLabels} from './video-labels';

export function UpcomingBroadcasts({
  mobileCard,
  videosFilter,
  onSourceItems,
  onNavigate,
  active = true,
  visible = true,
  variant = 'grid',
  channelName,
  api,
  locale,
  query = '',
  excludeIds = [],
  onPageState,
  loading,
  retry,
  loadMoreLabel = 'Load more',
  onPresenceChange,
}: {
  mobileCard?:boolean;
  videosFilter?: string;
  onSourceItems?: (items: import('./PlaybackProvider').SourceItem[]) => void;
  onNavigate?: (href: string) => void;
  active?: boolean;
  visible?: boolean;
  variant?: 'grid' | 'responsive-recommendation';
  channelName?: string;
  api: ReturnType<typeof createMemberVideoApi>;
  locale: Locale;
  query?: string;
  excludeIds?: string[];
  onPageState?: (state: {ids: string[]; complete: boolean; initialState: 'loading' | 'ready' | 'error'}) => void;
  loading: string;
  retry: string;
  loadMoreLabel?: string;
  onPresenceChange?: (present: boolean) => void;
}) {
  const [items, setItems] = useState<RecordingWatchView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const excludedKey = excludeIds.join(',');
  const visibleItems = useMemo(() => {
    const excluded = new Set(excludedKey.split(','));
    return items.filter((item) => !excluded.has(item.recordingId));
  }, [items, excludedKey]);

  useEffect(() => {
    onSourceItems?.(
      visibleItems.map((item) => ({
        id: item.recordingId,
        href: videoWatchPath(locale, item.recordingId, item.publicId),
        title: item.title,
      })),
    );
  }, [visibleItems, locale, onSourceItems]);

  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const loadedOnce = useRef(false);
  const more = useRef<AbortController | null>(null);
  const pages = useRef(1);
  const busy = useRef(false);
  const labels = broadcastLabels[locale];
  const catalog = catalogLabels[locale];
  const resolvedChannelName = channelName ?? videoLabels(locale).channelName;

  useEffect(() => {
    if (!active && loadedOnce.current) return;
    const controller = new AbortController();
    let timer = 0;
    let inFlight = false;
    let failures = 0;
    const load = async () => {
      if (inFlight) return;
      if (busy.current) {
        timer = window.setTimeout(() => void load(), 15000);
        return;
      }
      inFlight = true;
      busy.current = true;
      try {
        let page = await api.upcoming({limit: 12, q: query || undefined, signal: controller.signal});
        const refreshed = [...page.items];
        for (let n = 1; n < pages.current && page.nextCursor; n++) {
          const previous = page.nextCursor;
          page = await api.upcoming({limit: 12, q: query || undefined, cursor: previous, signal: controller.signal});
          if (page.nextCursor === previous) throw new Error('Broadcast cursor did not advance');
          refreshed.push(...page.items);
        }
        if (controller.signal.aborted) return;
        setItems([...new Map(refreshed.map((item) => [item.recordingId, item])).values()]);
        setCursor(page.nextCursor);
        setError(false);
        setLoaded(true);
        loadedOnce.current = true;
        failures = 0;
      } catch {
        if (!controller.signal.aborted) {
          setError(true);
          failures++;
        }
      } finally {
        inFlight = false;
        busy.current = false;
        if (!controller.signal.aborted && active) {
          timer = window.setTimeout(() => void load(), broadcastPollDelay('waiting', document.hidden, failures));
        }
      }
    };
    const foreground = () => {
      if (!document.hidden) {
        window.clearTimeout(timer);
        void load();
      }
    };
    void load();
    if (active) document.addEventListener('visibilitychange', foreground);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [api, query, refresh, active]);

  useEffect(() => {
    if (loaded) onPresenceChange?.(visibleItems.length > 0);
  }, [loaded, onPresenceChange, visibleItems]);

  useEffect(() => () => more.current?.abort(), [api, query]);

  const loadMore = async () => {
    if (!cursor || busy.current) return;
    busy.current = true;
    setPending(true);
    const controller = new AbortController();
    more.current = controller;
    try {
      const page = await api.upcoming({limit: 12, q: query || undefined, cursor, signal: controller.signal});
      if (controller.signal.aborted) return;
      if (page.nextCursor === cursor) throw new Error('Broadcast cursor did not advance');
      setItems((current) => {
        const map = new Map(current.map((item) => [item.recordingId, item]));
        for (const item of page.items) map.set(item.recordingId, item);
        return [...map.values()];
      });
      pages.current++;
      setCursor(page.nextCursor);
      setError(false);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      busy.current = false;
      if (!controller.signal.aborted) setPending(false);
    }
  };

  useEffect(() => {
    onPageState?.({
      ids: items.map((item) => item.recordingId),
      complete: loaded && cursor === null,
      initialState: loaded ? 'ready' : error ? 'error' : 'loading',
    });
  }, [items, cursor, loaded, error, onPageState]);

  if (!visible) return null;

  return (
    <>
      {visibleItems.map((item) => {
        const href = videoWatchPath(locale, item.recordingId, item.publicId);
        return (
          <MediaCard
            className={mobileCard?(variant==='grid'?styles.homeItem:styles.watchItem):undefined}
            action={mobileCard?<CardActions home={false} item={{id:item.recordingId,publicId:item.publicId,title:item.title}} locale={locale} save={api.setLike}/>:undefined}
            key={item.recordingId}
            variant={variant}
            thumbnail={
              <Link
                onNavigate={() => onNavigate?.(href)}
                href={href}
                className={styles.thumbnailLink}
                aria-label={`${labels.upcoming}: ${item.title}`}
                tabIndex={-1}
              >
                <BroadcastCover
                  coverMode={item.coverMode}
                  api={api}
                  id={item.recordingId}
                  title={item.title}
                  revision={item.cover ? `cover:${item.cover.revision}` : `state:${item.stateRevision}`}
                />
              </Link>
            }
            badge={labels.upcoming}
            badgeTone="state"
            channelAvatar={
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src="/assets/brand/logo.png" alt="" width={36} height={36} />
            }
            channelName={resolvedChannelName}
            title={
              <Link onNavigate={() => onNavigate?.(href)} href={href}>
                {item.title}
              </Link>
            }
            meta={<>{mobileCard&&variant!=='grid'&&<span>{resolvedChannelName}</span>}
              {item.scheduledAt ? (
                <time dateTime={item.scheduledAt}>
                  {new Intl.DateTimeFormat(locale, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Taipei',
                  }).format(new Date(item.scheduledAt))}
                </time>
              ) : null}</>
            }
          />
        );
      })}
      {error && (
        <p className="col-span-full px-3 text-center text-muted" role="status">
          {cursor ? catalog.moreUpcoming : catalog.upcoming}
          {videosFilter && (!loaded || cursor) ? ' ' + catalog.switchToVideos.replace('{videos}', videosFilter) : null}
        </p>
      )}
      {active && cursor ? (
        <div className="col-span-full">
          <LoadMoreTrigger
            hasMore
            loading={pending}
            error={error}
            onLoadMore={loadMore}
            labels={{loadMore: loadMoreLabel, loading, retry}}
          />
        </div>
      ) : null}
      {error && !cursor ? (
        <button
          type="button"
          className="col-span-full min-h-11 cursor-pointer text-primary underline"
          onClick={() => setRefresh((n) => n + 1)}
        >
          {retry}
        </button>
      ) : null}
    </>
  );
}
