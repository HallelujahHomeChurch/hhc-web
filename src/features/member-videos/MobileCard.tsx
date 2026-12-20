import {DiscussionSession} from './discussion-session';
import {useContext, useState} from 'react';
import Link from 'next/link';
import {Ellipsis, Play, ThumbsUp, MessageSquare} from 'lucide-react';
import {VideoShareDialog} from './VideoShareDialog';
import {videoWatchPath} from './share';
import {formatVideoViews, relativeVideoTime} from './video-format';
import {videoCountLabel, videoLabels} from './video-labels';
import styles from './MemberVideoZone.module.css';

export function CardStats({item, locale}: {item: object; locale: string}) {
  const views = 'totalViews' in item && typeof item.totalViews === 'number' ? item.totalViews : null;
  const date = 'uploadedAt' in item && typeof item.uploadedAt === 'string' ? item.uploadedAt : null;
  return (
    <>
      {views !== null && (
        <span className={styles.cardViews}>
          <Play size={13} aria-hidden="true" />
          <span aria-hidden="true">{formatVideoViews(views, locale)}</span>
          <span className="sr-only">
            {videoCountLabel(locale, 'viewsCount', views).replace('{count}', formatVideoViews(views, locale, true))}
          </span>
        </span>
      )}
      {date && (
        <time dateTime={date} title={new Date(date).toLocaleDateString(locale)}>
          {relativeVideoTime(date, locale)}
        </time>
      )}
    </>
  );
}

export function CardActions({
  item,
  locale,
  home,
  save,
  remember,
}: {
  item: {id: string; title: string; publicId?: string};
  locale: string;
  home: boolean;
  remember?: (href: string) => void;
  save: (id: string, input: {liked: boolean}) => Promise<{liked: boolean}>;
}) {
  const t = videoLabels(locale);
  const href = videoWatchPath(locale, item.id, item.publicId);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const session = useContext(DiscussionSession);
  const [saved, setSaved] = useState<boolean>();
  const liked =
    session?.likes.get(item.id) ??
    saved ??
    ('liked' in item && typeof item.liked === 'boolean' ? item.liked : undefined);
  async function toggle() {
    if (busy || liked === undefined) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await save(item.id, {liked: !liked});
      session?.likes.set(item.id, result.liked);
      setSaved(result.liked);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={styles.cardActions}>
      {home && liked !== undefined && (
        <button type="button" disabled={busy} aria-label={t.like} aria-pressed={liked} onClick={toggle}>
          <ThumbsUp size={21} fill={liked ? 'currentColor' : 'none'} />
        </button>
      )}
      {home && remember && session && (
        <Link
          href={href}
          prefetch={false}
          aria-label={t.comments + ' · ' + item.title}
          onNavigate={() => {
            session.panels.set('vod:' + item.id, {scroll: 0});
            remember(href);
          }}
        >
          <MessageSquare size={20} />
        </Link>
      )}
      <button
        type="button"
        aria-label={t.share + ' ' + item.title}
        aria-haspopup="dialog"
        onClick={() => setSharing(true)}
      >
        <Ellipsis size={22} />
      </button>
      {failed && (
        <span role="alert" className={styles.cardError}>
          {t.error} {t.retry}
        </span>
      )}
      {sharing && (
        <VideoShareDialog
          open
          onClose={() => setSharing(false)}
          locale={locale}
          title={item.title}
          watchUrl={new URL(href, window.location.origin).href}
        />
      )}
    </div>
  );
}
