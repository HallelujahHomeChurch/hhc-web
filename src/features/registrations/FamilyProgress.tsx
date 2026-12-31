import {createContext, useContext, useLayoutEffect, useState, type Dispatch, type SetStateAction} from 'react';
import {RegistrationMasked} from './RegistrationControls';
import type {Labels} from './PassportFields';
import type {FamilyAccess} from './household';

type Counts = {ownerFollowUp?: boolean; nextAt?: number; nextLabel?: string; total: number; waiting: number; uncertain: boolean};
type Entries = Record<string, Counts>;
export const FamilyReports = createContext<Dispatch<SetStateAction<Entries>> | undefined>(undefined);
export function useFamilyReports() {
  return useState<Entries>({});
}

// Keep names, contact details and task handlers inside their original receipt.
export function useReportCounts(entry: string, ready: boolean, {total, waiting, uncertain,nextAt,nextLabel,ownerFollowUp}: Counts) {
  const report = useContext(FamilyReports);
  useLayoutEffect(() => {
    if (!report || !ready) return;
    report(old => ({...old, [entry]: {total, waiting, uncertain,nextAt,nextLabel,ownerFollowUp}}));
    return () => report(old => {
      const next = {...old};
      delete next[entry];
      return next;
    });
  }, [report, ready, entry, total, waiting, uncertain,nextAt,nextLabel,ownerFollowUp]);
}

export function FamilyProgress({family, entry, reports, labels: t, busy}: {
  family: FamilyAccess; entry: string; reports: Entries; labels: Labels; busy: boolean;
}) {
  const masked = useContext(RegistrationMasked);
  const shared = family.data?.items.flatMap(i => i.state === 'active'
    ? i.entries?.filter(id=>id!==entry).map(id=>i.dependentOnly?i.scopeId+'/'+id:id) ?? [] : []);
  if (masked || !shared?.length) return null;
  const entries = Array.from(new Set([entry, ...shared]));
  if (entries.some(id => !reports[id])) return null;
  const total = entries.reduce((sum, id) => sum + reports[id].total, 0);
  const waiting = entries.reduce((sum, id) => sum + reports[id].waiting, 0);
  const owners = entries.filter(id => reports[id].ownerFollowUp).length;
  const next = entries.filter(id => reports[id].waiting > 0)
    .sort((a,b) => (reports[a].nextAt ?? Infinity) - (reports[b].nextAt ?? Infinity))[0];
  return <section aria-label={t.co.progress} className="reg-callout reg-callout--primary flex flex-wrap items-center justify-between gap-3">
    <div aria-live="polite" className="space-y-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">{t.co.progress} · {total} {t.party.count}</h2>
        {waiting > 0 && <span className="reg-pill reg-pill--primary">{waiting} {t.party.count} {t.actionNeeded}</span>}
      </div>
      {owners > 0 && <p className="text-sm">{owners} {t.party.count} · {t.co.ownerFollowUp}</p>}
      {entries.some(id => reports[id].uncertain) && <p className="text-xs text-muted">{t.taskIssue}</p>}
    </div>
    {next && <button aria-label={t.pendingJump} aria-describedby={'next-' + entry} type="button" disabled={busy}
      className="reg-btn-outline min-h-9 min-w-0 text-start text-xs font-bold text-primary wrap-anywhere sm:text-sm"
      onClick={() => document.getElementById('waiting-' + next)?.querySelector('button')?.click()}>
      <span id={'next-' + entry}>{reports[next].nextLabel || t.pendingJump}</span> <span aria-hidden="true">→</span>
    </button>}
  </section>;
}
