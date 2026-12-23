import {createContext, useContext, useLayoutEffect, useState, type Dispatch, type SetStateAction} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';
import type {FamilyAccess} from './household';

type Counts = {nextAt?: number; nextLabel?: string; total: number; waiting: number; uncertain: boolean};
type Entries = Record<string, Counts>;
export const FamilyReports = createContext<Dispatch<SetStateAction<Entries>> | undefined>(undefined);
export function useFamilyReports() {
  return useState<Entries>({});
}

// Keep names, contact details and task handlers inside their original receipt.
export function useReportCounts(entry: string, ready: boolean, {total, waiting, uncertain,nextAt,nextLabel}: Counts) {
  const report = useContext(FamilyReports);
  useLayoutEffect(() => {
    if (!report || !ready) return;
    report(old => ({...old, [entry]: {total, waiting, uncertain,nextAt,nextLabel}}));
    return () => report(old => {
      const next = {...old};
      delete next[entry];
      return next;
    });
  }, [report, ready, entry, total, waiting, uncertain,nextAt,nextLabel]);
}

export function FamilyProgress({family, entry, reports, labels: t, busy}: {
  family: FamilyAccess; entry: string; reports: Entries; labels: Labels; busy: boolean;
}) {
  const masked = useContext(RegistrationMasked);
  const active = family.data?.items.find(i => i.state === 'active');
  if (masked || !active?.entries?.length) return null;
  const entries = Array.from(new Set([entry, ...active.entries]));
  if (entries.some(id => !reports[id])) return null;
  const total = entries.reduce((sum, id) => sum + reports[id].total, 0);
  const waiting = entries.reduce((sum, id) => sum + reports[id].waiting, 0);
  const next = entries.filter(id => reports[id].waiting > 0)
    .sort((a,b) => (reports[a].nextAt ?? Infinity) - (reports[b].nextAt ?? Infinity))[0];
  return <section aria-label={t.co.progress} className="flex flex-wrap items-center justify-between gap-x-4 rounded-2xl bg-primary-soft px-4 py-3">
    <div aria-live="polite">
      <h2 className="text-lg font-bold">{t.co.progress} · {total} {t.party.count}</h2>
      {waiting > 0 && <p>{waiting} {t.party.count} {t.actionNeeded}</p>}
      {entries.some(id => reports[id].uncertain) && <p className="text-sm">{t.taskIssue}</p>}
    </div>
    {next && <button aria-label={t.pendingJump} aria-describedby={'next-' + entry} type="button" disabled={busy}
      className="min-h-11 min-w-0 cursor-pointer text-start font-bold text-primary wrap-anywhere hover:underline"
      onClick={() => document.getElementById('waiting-' + next)?.querySelector('button')?.click()}>
      <span id={'next-' + entry}>{reports[next].nextLabel || t.pendingJump}</span> <span aria-hidden="true">→</span>
    </button>}
  </section>;
}
