import {Suspense} from 'react';
import {NewsBackLink} from './NewsBackLink';
import {NewsPoster} from './NewsPoster';
import styles from './NewsDetailArticle.module.css';
import Link from 'next/link';
import {formatContentTimestamp} from '@/features/content/locale';
import type {NewsDetail} from '@/features/news/types';

type Props = {
  news: NewsDetail;
  backHref: string;
  backLabel: string;
  activityDateLabel: string;
  authorLabel: string;
  publishedAtLabel: string;
  updatedAtLabel: string;
  organizationName: string;
};

export function NewsDetailArticle({news, backHref, backLabel, activityDateLabel, authorLabel, publishedAtLabel, updatedAtLabel, organizationName}: Props) {
  const sideLayout = news.imageSrc && news.layout !== 'top';
  const publishedAt = news.firstPublishedAt ? formatContentTimestamp(news.firstPublishedAt, news.resolvedLocale) : '';
  const updatedAt = news.firstPublishedAt && news.lastPublishedAt && Date.parse(news.lastPublishedAt) > Date.parse(news.firstPublishedAt)
    ? formatContentTimestamp(news.lastPublishedAt, news.resolvedLocale)
    : '';
  const media = news.imageSrc ? <NewsPoster src={news.imageSrc} alt={news.imageAlt} lang={news.resolvedLocale}/> : null;
  const copy = <div data-news-copy className="min-w-0 [overflow-wrap:anywhere]">
    <header className="mb-8 border-b border-line pb-7">
      <h1 lang={news.resolvedLocale} className="text-[clamp(30px,5vw,48px)] font-semibold leading-tight text-ink">{news.title}</h1>
      {news.date ? <p className="mt-4 text-sm font-semibold text-muted"><span>{activityDateLabel}</span> · <time dateTime={news.displayDate} lang={news.resolvedLocale}>{news.date}</time></p> : null}
    </header>
    {!sideLayout && media}
    {news.body ? <div lang={news.resolvedLocale} className="whitespace-pre-line text-[17px] leading-[1.9] text-ink">{news.body}</div> : null}
    <footer className="mt-12 border-t border-line pt-5 text-sm leading-7 text-muted">
      <p><span>{authorLabel}</span> · <span lang={news.resolvedLocale}>{news.authorName || organizationName}</span></p>
      {publishedAt ? <p><span>{publishedAtLabel}</span> · <time dateTime={news.firstPublishedAt} lang={news.resolvedLocale}>{publishedAt}</time></p> : null}
      {updatedAt ? <p><span>{updatedAtLabel}</span> · <time dateTime={news.lastPublishedAt} lang={news.resolvedLocale}>{updatedAt}</time></p> : null}
    </footer>
  </div>;

  return <article className="shell max-w-[1120px]" data-layout={news.layout}>
    <Suspense fallback={<Link href={backHref} className="mb-6 inline-flex min-h-11 items-center font-semibold text-primary">← {backLabel}</Link>}>
      <NewsBackLink id={news.id} href={backHref} label={backLabel}/>
    </Suspense>
    {sideLayout ? (
      <div className={news.layout === 'right' ? styles.right : styles.left}>
        {copy}
        {media}
      </div>
    ) : copy}
  </article>;
}
