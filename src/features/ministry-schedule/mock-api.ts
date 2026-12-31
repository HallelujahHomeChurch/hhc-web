import {initialPlan, seedEnd, type Plan} from './planning';

// This browser-local adapter is deliberately isolated from the production API.
// Its data is a preview only and does not provide server-side authorization.
const planKey = 'hhc:mock:planning:v1';
const editorsKey = 'hhc:mock:editors:v1';
const checklistKey = (id: string) => 'hhc:mock:checklist:' + id;

export type PreviewRole = 'manager' | 'editor' | 'member';
export type VersionedPlan = Plan & {mockRevision?: number};

export class MockConflictError extends Error {
  readonly currentRevision: number;
  constructor(currentRevision: number) {
    super('預覽資料已在其他頁籤更新，請重新載入後再試。');
    this.name = 'MockConflictError';
    this.currentRevision = currentRevision;
  }
}

function revision(plan: VersionedPlan): number {
  const value = plan.mockRevision ?? 0;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('預覽資料的版本無效。');
  return value;
}

export const mockApi = {
  loadPlan(today: string): VersionedPlan {
    const saved = localStorage.getItem(planKey);
    if (!saved) {
      const initial = {...initialPlan(today), mockRevision: 0};
      localStorage.setItem(planKey, JSON.stringify(initial));
      return initial;
    }
    const plan = JSON.parse(saved) as VersionedPlan;
    revision(plan);
    if (!plan.seedThrough) {
      plan.seedThrough = seedEnd(today);
    }
    return plan;
  },
  savePlan(plan: VersionedPlan): VersionedPlan {
    const stored = localStorage.getItem(planKey);
    const current = stored ? revision(JSON.parse(stored) as VersionedPlan) : 0;
    if (revision(plan) !== current) throw new MockConflictError(current);
    const next = {...plan, mockRevision: current + 1};
    localStorage.setItem(planKey, JSON.stringify(next));
    return next;
  },
  loadChecklist(id: string): string[] {
    const saved = JSON.parse(localStorage.getItem(checklistKey(id)) || '[]');
    return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [];
  },
  saveChecklist(id: string, checks: string[]) { localStorage.setItem(checklistKey(id), JSON.stringify(checks)); },
  loadEditors(): string[] {
    const saved = JSON.parse(localStorage.getItem(editorsKey) || '[]');
    return Array.isArray(saved) ? saved.filter((value): value is string => typeof value === 'string') : [];
  },
  saveEditors(editors: string[]) { localStorage.setItem(editorsKey, JSON.stringify(editors)); }
};
