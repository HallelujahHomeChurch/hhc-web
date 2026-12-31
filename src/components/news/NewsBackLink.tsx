'use client';

import {useEffect} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {newsPageNumber} from '@/features/news/pagination';

export function NewsBackLink({href, id, label}: {href: string; id: string; label: string}) {
  const source = useSearchParams()?.getAll('fromPage');
  const page = newsPageNumber(source?.length === 1 ? source[0] : null);
  const target = source?.length === 1 && String(page) === source[0]
    ? `${href}${page === 1 ? '' : `?page=${page}`}#news-${encodeURIComponent(id)}`
    : href;
  return <Link href={target} className="mb-6 inline-flex min-h-11 items-center font-semibold text-primary">← {label}</Link>;
}

/** A story can leave the original page between opening it and returning. */
export function NewsListReturn({page}: {page: number}) {
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith('#news-')) return;
    let id: string;
    try { id = decodeURIComponent(hash.slice(1)); } catch { return; }
    const target = document.getElementById(id) ?? document.getElementById('news-list-title');
    target?.focus({preventScroll: true});
    target?.scrollIntoView?.({block: 'start'});
  }, [page]);
  return null;
}
