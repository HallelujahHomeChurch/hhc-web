import Link from 'next/link';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {validIssueNumber} from '@/features/weekly/entry-target';
import styles from './WeeklyArchiveControls.module.css';

export type ArchiveFilters = {year?: number; issue?: number};
export type ArchiveControlsMessages = {
  filterYear: string;
  allYears: string;
  filterIssue: string;
  searchIssues: string;
  clearFilters: string;
  invalidIssue: string;
  noResults: string;
  paginationLabel: string;
  previousPage: string;
  nextPage: string;
  pageLabel: string;
  jumpToPage: string;
};

export function WeeklyFilters({filters, years, messages, onApply}: {
  filters: ArchiveFilters;
  years?: number[];
  messages: ArchiveControlsMessages;
  onApply: (value: ArchiveFilters) => void;
}) {
  const {year, issue} = filters;
  const options = years ?? [];
  return (
    <form role="search" aria-label={messages.searchIssues} className={styles.filters} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      onApply({year: Number(data.get('year')) || undefined, issue: Number(data.get('issue')) || undefined});
    }}>
      <div className={styles.scope}>
        <select name="year" disabled={!year && !options.length} aria-label={messages.filterYear} value={year ?? ''} onChange={event => event.currentTarget.form?.requestSubmit()}>
          <option value="">{messages.allYears}</option>
          {year && !options.includes(year) ? <option value={year}>{year}</option> : null}
          {options.map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        {year || issue ? <button type="button" onClick={() => onApply({})}>{messages.clearFilters}</button> : null}
      </div>
      <div className={styles.search}>
        <input name="issue" type="search" inputMode="numeric" placeholder={messages.filterIssue} aria-label={messages.filterIssue}
          defaultValue={issue ?? ''} onChange={event => {
            const input = event.currentTarget;
            input.setCustomValidity(input.value && !validIssueNumber(input.value) ? messages.invalidIssue : '');
          }}/>
        <button type="submit">{messages.searchIssues}</button>
      </div>
    </form>
  );
}

// Reserve seven slots so the arrows stay put while the active page changes.
function pageSlots(page: number, total: number) {
  if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, total];
  if (page >= total - 3) return [1, null, total - 4, total - 3, total - 2, total - 1, total];
  return [1, null, page - 1, page, page + 1, null, total];
}

export function WeeklyPagination({page, total, messages, href, onNavigate, onJump}: {
  page: number;
  total: number;
  messages: ArchiveControlsMessages;
  href: (page: number) => string;
  onNavigate: () => void;
  onJump: (page: number) => void;
}) {
  if (total <= 1) return null;
  const direction = (previous: boolean) => {
    const dest = page + (previous ? -1 : 1);
    const label = previous ? messages.previousPage : messages.nextPage;
    const Icon = previous ? ChevronLeft : ChevronRight;
    const content = <><Icon aria-hidden size={20}/><span>{label}</span></>;
    return dest < 1 || dest > total
      ? <button type="button" className={styles.direction} aria-label={label} disabled>{content}</button>
      : <Link href={href(dest)} scroll={false} onNavigate={onNavigate} className={styles.direction} aria-label={label}>{content}</Link>;
  };
  return (
    <nav aria-label={messages.paginationLabel} className={styles.pagination}>
      {direction(true)}
      <div className={styles.numbers}>
        {pageSlots(page, total).map((value, index) => {
          if (!value) return <span key={'gap' + index} aria-hidden>…</span>;
          const label = messages.pageLabel.replace('{page}', String(value));
          return <Link key={value} aria-label={label} aria-current={value === page ? 'page' : undefined}
            href={href(value)} scroll={false} onNavigate={value === page ? undefined : onNavigate}>{value}</Link>;
        })}
      </div>
      <select value={page} aria-label={messages.jumpToPage} onChange={event => onJump(Number(event.target.value))}>
        {Array.from({length: total}, (_, i) => <option key={i} value={i + 1}>{i + 1} / {total}</option>)}
      </select>
      {direction(false)}
    </nav>
  );
}
