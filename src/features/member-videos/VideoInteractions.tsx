'use client';
import {useContext} from 'react';
import {DiscussionSession} from './discussion-session';
import {videoWatchPath} from './share';
import {useEffect, useEffectEvent, useRef, useState, type ReactNode} from 'react';
import {Share2, ThumbsUp} from 'lucide-react';
import {MediaActionPill, MediaChannelBar} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import type {RecordingInteractionSummary, RecordingMemberMetrics} from '@hallelujahhomechurch/hhc-web-client';
import type {createMemberVideoApi} from './api';
import {VideoShareDialog} from './VideoShareDialog';
import {VideoComments} from './VideoComments';
import {VideoInformation} from './VideoInformation';
import {useMediaQuery} from '@/lib/use-media-query';
import {videoLabels} from './video-labels';
import styles from './VideoInteractions.module.css';
import {LoadingBlock, LoadingStatus} from '@/components/ui/ContentLoading';

type Api = ReturnType<typeof createMemberVideoApi>;

export function VideoInteractions({
  api,
  id,
  publicId,
  title,
  channelName,
  locale,
  live,
  liveMetrics,
  onViewerCount,
  currentTime,
  children,
  recommendations,
  description,
  date,
  dateKind,
  durationSeconds,
}: {
  api: Api;
  id: string;
  publicId?: string;
  title: string;
  channelName?: string;
  locale: string;
  live: boolean;
  liveMetrics?: boolean;
  onViewerCount?: (count: number | null) => void;
  currentTime?: () => number;
  children?: ReactNode;
  recommendations?: ReactNode;
  description?: string;
  date?: string | null;
  dateKind?: 'uploaded' | 'live' | 'scheduled';
  durationSeconds?: number;
}) {
  const t = videoLabels(locale);
  const mobile = useMediaQuery('(max-width:767px)');
  const channel = channelName ?? t.channelName;
  const session=useContext(DiscussionSession);
  const [summary, setSummary] = useState<RecordingInteractionSummary | null>(null);
  const [metrics, setMetrics] = useState<RecordingMemberMetrics | null>(null);
  const [error, setError] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [metricsPending, setMetricsPending] = useState(true);
  const desired = useRef<boolean | null>(null);
  const likeVersion = useRef(0);
  const [shareTime, setShareTime] = useState<number | undefined>();
  const [sharing, setSharing] = useState(false);

  const reportViewerCount = useEffectEvent((count: number | null) => onViewerCount?.(count));

  useEffect(() => {
    const abort = new AbortController();
    let timer = 0;
    const load = async () => {
      const version = likeVersion.current;
      await Promise.allSettled([
        api.interactions(id, abort.signal).then(
          (value) => {
            if (abort.signal.aborted || version !== likeVersion.current || desired.current !== null) return;
            session?.likes.set(id,value.liked);
            setSummary(value);
            setError(false);
            setDisabled(false);
          },
          (reason) => {
            if (abort.signal.aborted || version !== likeVersion.current || desired.current !== null) return;
            if (reason?.code === 'recording_interactions_unavailable') {
              setDisabled(true);
              setError(false);
            } else {
              setError(true);
            }
          },
        ),
        api
          .metrics(id, abort.signal)
          .then(
            (value) => {
              if (!abort.signal.aborted) {
                setMetrics(value);
                reportViewerCount(value.status === 'not_started' ? null : value.currentViewers);
              }
            },
            () => {
              // Keep the last known statistics during a transient polling failure.
            },
          )
          .finally(() => {
            if (!abort.signal.aborted) setMetricsPending(false);
          }),
      ]);
      if (!abort.signal.aborted) timer = window.setTimeout(() => void load(), 30000);
    };
    void load();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [api, id, revision,session]);

  const like = async () => {
    if (!summary || busy) return;
    setBusy(true);
    setError(false);
    likeVersion.current++;
    desired.current ??= !summary.liked;
    try {
      const result=await api.setLike(id, {liked: desired.current});
      session?.likes.set(id,result.liked);
      setSummary(result);
      desired.current = null;
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const share = () => {
    setShareTime(!live && currentTime ? currentTime() : undefined);
    setSharing(true);
  };

  const information = (
    <div className={styles.informationGroup} data-information-group>
      <VideoInformation description={description} date={date} dateKind={dateKind} metrics={metrics}
        loadingMetrics={metricsPending} locale={locale} live={liveMetrics ?? live}
        mobileSummary={mobile ? {channel,likes:disabled?undefined:summary?.likes} : undefined}/>
      {children}
    </div>
  );

  return (
    <div className={styles.panel} data-video-interactions>
      {mobile && information}
      <MediaChannelBar
        className={mobile ? styles.mobileActions : undefined}
        channelName={channel}
        channelAvatar={
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src="/assets/brand/logo.png" alt="" width={36} height={36} className={styles.channelLogo} />
        }
        actions={
          <>
            {!disabled ? (
              <MediaActionPill disabled={!summary || busy} pressed={summary?.liked ?? false} onClick={() => void like()}>
                <ThumbsUp size={mobile?22:18} aria-hidden="true" />
                {!mobile && (summary ? <span>{new Intl.NumberFormat(locale).format(summary.likes)}</span> : t.like)}
                <span className="sr-only">{t.like}</span>
              </MediaActionPill>
            ) : null}
            <MediaActionPill onClick={() => void share()}>
              <Share2 size={mobile?22:18} aria-hidden="true" />
              <span className={mobile ? 'sr-only' : undefined}>{t.share}</span>
            </MediaActionPill>
          </>
        }
      />
      {sharing ? (
        <VideoShareDialog
          open
          onClose={() => setSharing(false)}
          title={title}
          watchUrl={new URL(videoWatchPath(locale, id, publicId), window.location.origin).href}
          currentTime={shareTime}
          durationSeconds={durationSeconds}
          locale={locale}
        />
      ) : null}
      {!mobile && information}
      {error ? (
        <p role="status">
          {t.error}{' '}
          <button type="button" onClick={() => (desired.current !== null ? void like() : setRevision((v) => v + 1))}>
            {t.retry}
          </button>
        </p>
      ) : null}
      {/* Live broadcasts use LiveChat exclusively; never show VOD Comments or their skeleton during live/waiting states. */}
      {!live && !disabled && !summary && !error ? (
        <div data-loading-layout="video-interactions">
          <LoadingStatus label={t.loading} />
          <div aria-busy="true" className={styles.interactionSkeleton}>
            <LoadingBlock className={styles.commentHeading} />
            <LoadingBlock className={styles.commentPreview} />
          </div>
        </div>
      ) : null}
      {!live && !disabled && summary ? (
        <VideoComments
          recommendations={recommendations}
          key={id}
          api={api}
          id={id}
          locale={locale}
          count={summary.commentCount}
          enabled={summary.commentsEnabled}
          onChanged={() => setRevision((v) => v + 1)}
        />
      ) : (
        recommendations
      )}
    </div>
  );
}
