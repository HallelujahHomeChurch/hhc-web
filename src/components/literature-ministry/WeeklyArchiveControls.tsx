import {Select} from '@hallelujahhomechurch/ui';
import {useRef} from 'react';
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
  const options = year && !years?.includes(year) ? [year, ...(years ?? [])] : years ?? [];
  const issueInput = useRef<HTMLInputElement>(null);
  function apply(selectedYear?: number) {
    if (issueInput.current?.reportValidity()) {
      onApply({year: selectedYear, issue: Number(issueInput.current.value) || undefined});
    }
  }
  return (
    <form role="search" aria-label={messages.searchIssues} className={styles.filters} onSubmit={event => {
      event.preventDefault();
      apply(year);
    }}>
      <div className={styles.scope}>
        <Select hideLabel className={styles.year} label={messages.filterYear}
          isDisabled={!options.length} selectedKey={year ? String(year) : 'all'}
          items={[{id: 'all', label: messages.allYears}, ...options.map(value => ({id: String(value), label: String(value)}))]}
          onSelectionChange={key => apply(key === 'all' ? undefined : Number(key))}/>
        {year || issue ? <button className={styles.clear} type="button" onClick={() => onApply({})}>{messages.clearFilters}</button> : null}
      </div>
      <div className={styles.search}>
        <input ref={issueInput} name="issue" type="search" inputMode="numeric" placeholder={messages.filterIssue} aria-label={messages.filterIssue}
          defaultValue={issue ?? ''} onChange={event => {
            const input = event.currentTarget;
            input.setCustomValidity(input.value && !validIssueNumber(input.value) ? messages.invalidIssue : '');
          }}/>
        <button type="submit">{messages.searchIssues}</button>
      </div>
    </form>
  );
}
