import {test} from 'vitest';
import {equal, throws} from 'node:assert/strict';
import {arrange, idOf, initialPlan, monday, saveDraft, weekSessions} from './planning';
import {assertOccurrenceWritable, getPublication} from './mock-publication';
import {acceptPlanPreview, beginPlanPreview, finishPlanPublication, publicationState} from './publication-integration';

test('preview and accepted lock survive serialization; completion saves the schedule and results together', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const row = weekSessions(monday(today),base,today).find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const plan = saveDraft(base,row,arrange(row.base,[]),{});
  const draft = weekSessions(monday(today),plan,today).find(item=>idOf(item.base)===idOf(row.base))!;
  const preview = beginPlanPreview({...plan,mockRevision:3},[draft],[],'2026-12-24T10:00','op','manager');
  let accepted = acceptPlanPreview(preview,'op');
  accepted = JSON.parse(JSON.stringify(accepted));
  throws(()=>assertOccurrenceWritable(publicationState(accepted),idOf(row.base)));
  const finished = finishPlanPublication(accepted,'op','2026-12-24T10:01');
  equal(finished.published.length,1);
  equal(getPublication(publicationState(finished.plan),'op')?.results[0].status,'published');
  equal(finished.plan.live[idOf(row.base)].positions.length,0);
  assertOccurrenceWritable(publicationState(finished.plan),idOf(row.base));
});

test('a changed draft is rejected and retained instead of publishing an obsolete preview', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const row = weekSessions(monday(today),base,today).find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const plan = saveDraft(base,row,arrange(row.base,[]),{});
  const draft = weekSessions(monday(today),plan,today).find(item=>idOf(item.base)===idOf(row.base))!;
  const accepted = acceptPlanPreview(beginPlanPreview(plan,[draft],[],today+'T10:00','op','manager'),'op');
  const changed = {...accepted,drafts:{...accepted.drafts,[idOf(row.base)]:arrange(row.base,[['音控']])}};
  const finished = finishPlanPublication(changed,'op',today+'T10:01');
  equal(getPublication(publicationState(finished.plan),'op')?.results[0].status,'rejected');
  equal(finished.plan.live[idOf(row.base)],undefined);
  equal(finished.plan.drafts[idOf(row.base)]?.positions.length,1);
});

test('a session ending after preview fails individually while another session publishes', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const week = monday(today);
  const friday = weekSessions(week,base,today).find(item=>item.base.occurrence.meetingName==='小組聚會')!;
  const saturday = weekSessions(week,base,today).find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const first = saveDraft(base,friday,arrange(friday.base,[]),{});
  const plan = saveDraft(first,saturday,arrange(saturday.base,[]),{});
  const rows = weekSessions(week,plan,today).filter(row=>[idOf(friday.base),idOf(saturday.base)].includes(idOf(row.base)));
  const accepted = acceptPlanPreview(beginPlanPreview(plan,rows,[],'2026-12-25T20:00','op','manager'),'op');
  const finished = finishPlanPublication(accepted,'op','2026-12-25T21:01');
  const results = getPublication(publicationState(finished.plan),'op')!.results;
  equal(results.find(result=>result.occurrenceId===idOf(friday.base))?.status,'rejected');
  equal(results.find(result=>result.occurrenceId===idOf(saturday.base))?.status,'published');
  equal(Boolean(finished.plan.drafts[idOf(friday.base)]),true);
  equal(Boolean(finished.plan.live[idOf(saturday.base)]),true);
});

test('recovery rejects a preview if eligibility changes with time', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const row = weekSessions(monday(today),base,today).find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const members = base.members!.map(member=>member.name==='林信宏'
    ? {...member,periods:member.periods.map(period=>({...period,until:'2026-12-26T09:10'}))} : member);
  const plan = saveDraft({...base,members},row,arrange(row.base,[['音控','林信宏']]),{});
  const draft = weekSessions(monday(today),plan,today).find(item=>idOf(item.base)===idOf(row.base))!;
  const accepted = acceptPlanPreview(beginPlanPreview(plan,[draft],[],'2026-12-26T09:00','op','manager'),'op');
  const reloaded = JSON.parse(JSON.stringify(accepted));
  const finished = finishPlanPublication(reloaded,'op','2026-12-26T09:15');
  equal(getPublication(publicationState(finished.plan),'op')?.results[0].status,'rejected');
  equal(finished.plan.live[idOf(row.base)],undefined);
  assertOccurrenceWritable(publicationState(finished.plan),idOf(row.base));
  equal(finishPlanPublication(finished.plan,'op','2026-12-26T09:16').published.length,0);
});

test('recovery rejects changed unavailability before publishing', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const row = weekSessions(monday(today),base,today).find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const plan = saveDraft(base,row,arrange(row.base,[['音控','林信宏']]),{});
  const draft = weekSessions(monday(today),plan,today).find(item=>idOf(item.base)===idOf(row.base))!;
  const accepted = acceptPlanPreview(beginPlanPreview(plan,[draft],[],today+'T10:00','op','manager'),'op');
  const changed = {...accepted,blocks:[...accepted.blocks,{id:'new',name:'林信宏',start:'2026-12-26T09:00',end:'2026-12-26T10:30'}]};
  const finished = finishPlanPublication(changed,'op',today+'T10:01');
  equal(getPublication(publicationState(finished.plan),'op')?.results[0].status,'rejected');
  equal(finished.plan.live[idOf(row.base)],undefined);
});

test('a preview mixing historical and future sessions cannot be accepted', () => {
  const today = '2026-12-24';
  const base = initialPlan(today);
  const rows = weekSessions(monday(today),base,today);
  const friday = rows.find(item=>item.base.occurrence.meetingName==='小組聚會')!;
  const saturday = rows.find(item=>item.base.occurrence.meetingName==='敬拜練習')!;
  const first = saveDraft(base,friday,arrange(friday.base,[]),{});
  const plan = saveDraft(first,saturday,arrange(saturday.base,[]),{});
  const drafts = weekSessions(monday(today),plan,today).filter(row=>[idOf(friday.base),idOf(saturday.base)].includes(idOf(row.base)));
  const preview = beginPlanPreview(plan,drafts,[],'2026-12-25T22:00','op','manager');
  throws(()=>acceptPlanPreview(preview,'op'),/須分批發布/);
  equal(Object.keys(publicationState(preview).locks).length,0);
});
