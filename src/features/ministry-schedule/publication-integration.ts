import {acceptPublication, initialPublicationState, previewPublication, resolvePublicationItem,
  type JsonValue, type PublicationItem, type PublicationState} from './mock-publication';
import {idOf, monday, publish, review, weekSessions, type Plan, type Session} from './planning';
import type {Schedule} from './mock';

// Stored inside the same revisioned Plan as drafts and live schedules.
export type PublicationPlan = Plan & {publication?: PublicationState; mockRevision?: number};
export const publicationState = (plan: PublicationPlan) => plan.publication ?? initialPublicationState();

function clean(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

export function publicationSnapshot(plan: PublicationPlan, row: Session, others: Schedule[], time: string): JsonValue {
  return clean({row, blocks:plan.blocks, catalog:plan.catalog, members:plan.members,
    reasons:plan.reasons, drafts:plan.drafts, live:plan.live, seedThrough:plan.seedThrough,
    others, previewTime:time, preview:review(row,plan,time,others), previewEnded:review(row,plan,time,others).ended});
}

export function beginPlanPreview(plan: PublicationPlan, rows: Session[], others: Schedule[], time: string, operationId: string, actor: string): PublicationPlan {
  const items: PublicationItem[] = rows.map(row => ({occurrenceId:idOf(row.base), version:String(plan.mockRevision ?? 0),
    snapshot:publicationSnapshot(plan,row,others,time)}));
  return {...plan, publication:previewPublication(publicationState(plan),operationId,actor,items)};
}

export function acceptPlanPreview(plan: PublicationPlan, operationId: string): PublicationPlan {
  const op = publicationState(plan).operations[operationId];
  if (!op) throw new Error('找不到發布預覽。');
  const ends = new Set(op.items.map(item=>(item.snapshot as unknown as {previewEnded: boolean}).previewEnded));
  if (ends.size > 1) throw new Error('歷史補登和未結束場次須分批發布。');
  return {...plan, publication:acceptPublication(publicationState(plan),operationId,op.actorId,operationId,op.items)};
}

/** Finish pending items using the last committed plan; unresolved items stay locked. */
export function finishPlanPublication(plan: PublicationPlan, operationId: string, now: string): {plan: PublicationPlan; published: Session[]} {
  const op = publicationState(plan).operations[operationId];
  if (!op || op.phase === 'preview') throw new Error('發布尚未受理。');
  let next = plan;
  const published: Session[] = [];
  for (const item of op.items) {
    if (publicationState(next).operations[operationId].results.find(result=>result.occurrenceId===item.occurrenceId)?.status !== 'pending') continue;
    const saved = item.snapshot as unknown as {row: Session; previewEnded: boolean; previewTime: string; others: Schedule[]; preview: ReturnType<typeof review>};
    // Compare every item against the same accepted-plan baseline, so a
    // successful earlier item cannot invalidate the rest of its own batch.
    const row = weekSessions(monday(item.occurrenceId.slice(0,10)),plan,now.slice(0,10)).find(candidate=>idOf(candidate.base)===item.occurrenceId);
    let reason = '';
    if (!row?.draft) reason = '草稿不存在，請重新預覽。';
    else if (review(row,plan,now,saved.others).ended !== saved.previewEnded) reason = '場次已結束，請依歷史補登規則重新預覽。';
    else if (JSON.stringify(clean(row)) !== JSON.stringify(clean(saved.row))) reason = '草稿或場次已變更，請重新預覽。';
    else if (JSON.stringify(publicationSnapshot(plan,row,saved.others,saved.previewTime)) !== JSON.stringify(item.snapshot)) {
      reason = '相關資料已變更，請重新預覽。';
    }
    else if (JSON.stringify(clean(review(row,plan,now,saved.others))) !== JSON.stringify(saved.preview)) {
      reason = '收件人、衝突或清單結果已變更，請重新預覽。';
    }
    if (reason || !row) {
      next = {...next,publication:resolvePublicationItem(publicationState(next),operationId,{occurrenceId:item.occurrenceId,status:'rejected',reason})};
      continue;
    }
    const result = publish(next,row,now,saved.others);
    if (result === next) {
      const errors = review(row,next,now,saved.others).errors;
      next = {...next,publication:resolvePublicationItem(publicationState(next),operationId,{occurrenceId:item.occurrenceId,status:'rejected',reason:errors.join(' ') || '未通過發布檢查。'})};
      continue;
    }
    published.push(row);
    next = {...result,publication:resolvePublicationItem(publicationState(next),operationId,
      {occurrenceId:item.occurrenceId,status:'published',publishedRevision:operationId+':'+item.occurrenceId})};
  }
  return {plan:next,published};
}
