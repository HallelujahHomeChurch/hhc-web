'use client';
import {useState} from 'react';
import {MediaDescriptionCard} from '@hallelujahhomechurch/ui/player';
import type {RecordingMemberMetrics} from '@hallelujahhomechurch/hhc-web-client';
import {videoCountLabel, videoLabels} from './video-labels';
import styles from './VideoInteractions.module.css';
import {LoadingBlock, LoadingStatus} from '@/components/ui/ContentLoading';
import {formatVideoViews, relativeVideoTime} from './video-format';

export function VideoInformation({
  description = '',
  date,
  dateKind = 'uploaded',
  metrics,
  locale,
  live = false,
  loadingMetrics = false,
  mobileSummary,
}: {
  description?: string;
  date?: string | null;
  dateKind?: 'uploaded' | 'live' | 'scheduled';
  metrics: RecordingMemberMetrics | null;
  locale: string;
  live?: boolean;
  loadingMetrics?: boolean;
  mobileSummary?: {channel: string;likes?:number};
}) {
  const [expanded, setExpanded] = useState(false);
  const t = videoLabels(locale);
  const stats =
    metrics?.status === 'not_started'
      ? t.notStarted
      : metrics
        ? live
          ? `${new Intl.NumberFormat(locale).format(metrics.currentViewers)} ${t.watching}`
          : `${t.viewPrefix}${formatVideoViews(metrics.totalViews, locale, expanded)}${t.viewSeparator}${videoCountLabel(locale, 'views', metrics.totalViews)}`
        : t.unavailable;
  const dateLabel = dateKind === 'uploaded' ? t.uploaded : dateKind === 'scheduled' ? t.scheduled : t.liveDate;
  const validDate = date && Number.isFinite(Date.parse(date)) ? date : null;
  const exactDate = validDate
    ? new Intl.DateTimeFormat(locale, {
        timeZone: 'Asia/Taipei',
        year: 'numeric',
        month: expanded ? 'long' : 'short',
        day: 'numeric',
        ...(dateKind === 'scheduled' ? ({hour: '2-digit', minute: '2-digit'} as const) : {}),
      }).format(new Date(validDate))
    : '';

  const age = validDate ? relativeVideoTime(validDate, locale) : '';
  const dateText = dateKind === 'scheduled' ? `${dateLabel} · ${exactDate}` : expanded ? exactDate :
    mobileSummary && live && dateKind === 'live' ? t.startedAgo.replace('{time}', age) : age;
  const views = mobileSummary && metrics && metrics.status !== 'not_started' && !live
    ? videoCountLabel(locale, 'viewsCount', metrics.totalViews).replace('{count}', formatVideoViews(metrics.totalViews, locale, expanded)) : stats;

  return (
    <MediaDescriptionCard
      className={mobileSummary ? styles.mobileSummary : undefined}
      expanded={expanded}
      onExpandedChange={setExpanded}
      canExpand={Boolean(description || validDate)}
      description={description}
      moreLabel={t.more}
      lessLabel={t.less}
      metadata={
        <>
          {mobileSummary && <strong>{mobileSummary.channel}</strong>}
          {mobileSummary?.likes!==undefined && <span>{videoCountLabel(locale, 'likesCount', mobileSummary.likes).replace('{count}',new Intl.NumberFormat(locale).format(mobileSummary.likes))}</span>}
          {loadingMetrics ? (
            <>
              <LoadingStatus label={t.loadingMetrics} />
              <div aria-busy="true">
                <LoadingBlock className={styles.metricsSkeleton} />
              </div>
            </>
          ) : (
            <span>{views}</span>
          )}
          {validDate ? (
            <time dateTime={validDate} title={`${dateLabel} · ${exactDate}`}>
              {dateText}
            </time>
          ) : null}
        </>
      }
    />
  );
}
