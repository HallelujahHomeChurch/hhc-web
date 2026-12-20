import type {NewsItem} from '@/features/news/types';
import {newsDetailHref} from '@/features/news/pagination';
import {NewsListReturn} from '@/components/news/NewsBackLink';
import {NewsThumbnail} from '@/components/news/NewsPoster';
import Link from 'next/link';
import {NavigationPendingIndicator} from '@/components/ui/NavigationPendingIndicator';

type NewsSectionProps = {
  title: string;
  moreHref?: string;
  moreLabel?: string;
  items: NewsItem[];
  errorMessage?: string;
  fillSpace?: boolean;
  listPage?: number;
};

export function NewsSection({title, moreHref, moreLabel, items, errorMessage, listPage, fillSpace = false}: NewsSectionProps) {
  return (
    <div className={fillSpace ? "flex min-w-0 flex-col" : "min-w-0"}>
      <div className="mb-5 max-[375px]:mb-2 flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        {listPage && <NewsListReturn page={listPage}/>}
        <h2 id={listPage ? 'news-list-title' : undefined} tabIndex={listPage ? -1 : undefined} className="m-0 text-2xl font-semibold tracking-[0.03em] text-ink">{title}</h2>
        {moreHref && moreLabel ? (
          <Link className="relative inline-flex min-h-11 items-center text-sm font-extrabold text-rose" href={moreHref}>
            {moreLabel}
            {moreHref.startsWith('/')&&!moreHref.startsWith('//')?<NavigationPendingIndicator/>:null}
          </Link>
        ) : null}
      </div>
      {errorMessage ? <p role="status" className="rounded-lg border border-line bg-panel p-4 text-sm text-muted">{errorMessage}</p> : <ul className={`m-0 grid list-none gap-3 p-0${fillSpace ? " flex-1 auto-rows-fr" : ""}`}>
        {items.map((item) => {
          const href = newsDetailHref(item.href, listPage);
          const row = (
            <>
              {item.imageSrc && <NewsThumbnail src={item.imageSrc} alt={item.imageAlt === item.title ? '' : item.imageAlt}/>}
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <h3 className="mb-1 text-base font-semibold leading-[1.45]">{item.title}</h3>
                {item.date && <time lang={item.resolvedLocale} className="text-[13px] font-bold text-muted">{item.date}</time>}
              </span>
            </>
          );
          const className = `relative flex min-h-[82px] items-center gap-4 max-[620px]:gap-2${fillSpace ? ' h-full' : ''}`;
          return (
            <li key={item.id} id={listPage ? `news-${item.id}` : undefined} tabIndex={listPage ? -1 : undefined} lang={item.resolvedLocale}>
              {href && href !== '#' ? (
                <Link className={className} href={href}>
                  {row}
                  {href.startsWith('/') && !href.startsWith('//') && <NavigationPendingIndicator/>}
                </Link>
              ) : <div className={className}>{row}</div>}
            </li>
          );
        })}
      </ul>}
    </div>
  );
}
