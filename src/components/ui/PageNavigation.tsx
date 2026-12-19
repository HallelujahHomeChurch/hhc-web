'use client';

import {Select} from '@hallelujahhomechurch/ui';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {NavigationPendingIndicator} from './NavigationPendingIndicator';
import styles from './PageNavigation.module.css';

type PageNavigationProps = {
  page: number;
  totalPages: number;
  labels: {navigation: string; previous: string; next: string; pageLabel: string; jumpToPage: string};
} & (
  | {basePath: string; href?: never; onNavigate?: never; onJump?: never}
  | {basePath?: never; href: (page: number) => string; onNavigate: (label: string) => void; onJump: (page: number) => void}
);

// Reserve seven slots so the arrows stay put while the active page changes.
function pageSlots(page: number, total: number) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, total];
  if (page >= total - 3) return [1, null, total - 4, total - 3, total - 2, total - 1, total];
  return [1, null, page - 1, page, page + 1, null, total];
}

export function PageNavigation({page, totalPages: total, labels, basePath, href: customHref, onNavigate, onJump}: PageNavigationProps) {
  const router = useRouter();
  if (total <= 1) return null;
  function href(value: number) {
    if (customHref) return customHref(value);
    return value === 1 ? basePath : `${basePath}?page=${value}`;
  }
  const scroll = !onNavigate;
  const direction = (previous: boolean) => {
    const dest = page + (previous ? -1 : 1);
    const label = previous ? labels.previous : labels.next;
    const Icon = previous ? ChevronLeft : ChevronRight;
    const content = <><Icon aria-hidden size={20}/><span>{label}</span></>;
    return dest < 1 || dest > total
      ? <button type="button" className={styles.direction} aria-label={label} disabled>{content}</button>
      : <Link href={href(dest)} scroll={scroll} onNavigate={onNavigate ? () => onNavigate(label) : undefined} className={styles.direction} aria-label={label}>{content}<NavigationPendingIndicator/></Link>;
  };
  return (
    <nav aria-label={labels.navigation} className={styles.pagination}>
      {direction(true)}
      <div className={styles.numbers}>
        {pageSlots(page, total).map((value, index) => {
          if (!value) return <span key={'gap' + index} aria-hidden>…</span>;
          const label = labels.pageLabel.replace('{page}', String(value));
          return <Link key={value} aria-label={label} aria-current={value === page ? 'page' : undefined}
            href={href(value)} scroll={scroll} onNavigate={value !== page && onNavigate ? () => onNavigate(label) : undefined}>{value}<NavigationPendingIndicator/></Link>;
        })}
      </div>
      <Select hideLabel className={styles.jump} label={labels.jumpToPage} selectedKey={String(page)}
        items={Array.from({length: total}, (_, i) => ({id: String(i + 1), label: `${i + 1} / ${total}`}))}
        onSelectionChange={key => {
          const value = Number(key);
          if (value === page) return;
          if (onJump) onJump(value);
          else router.push(href(value));
        }}/>
      {direction(false)}
    </nav>
  );
}
