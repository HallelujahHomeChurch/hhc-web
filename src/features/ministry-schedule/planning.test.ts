import {test} from 'vitest';
import {deepEqual, equal, ok, match} from 'node:assert/strict';
import {checklist, member, published} from './mock';
import {arrange, arrangePeople, bounds, equivalent, idOf, initialPlan, monday, overlaps, publish, review, saveDraft, status,
  validateBlock, weekSessions, withdraw} from './planning';

const today = '2026-12-24';
const now = today+'T10:00';
const first = monday(today);
const plan = initialPlan(today);
const rows = weekSessions(first,plan,today);
const sat = rows.find(row=>row.base.occurrence.meetingName==='敬拜練習')!;
const id = idOf(sat.base);
const draft = arrange(sat.base,[['音控',member],['招待',member]]);
const block = {id:'new',name:member,...bounds(draft)};

test('time boundaries allow adjacent blocks and lock elapsed time',()=>{
  equal(overlaps(block,{start:block.end,end:'2026-12-27T00:00'}),false);
  match(validateBlock({...block,id:'other'},[block],now)!,/重疊/);
  equal(withdraw(block,now),null);
  const during = '2026-12-26T10:00';
  equal(withdraw(block,during)?.end,during);
  match(validateBlock({...block,start:during},[block],during)!,/已開始/);
  equal(withdraw(block,block.end),block);
  match(validateBlock(block,[block],block.end)!,/已結束/);
});

test('draft stays private, published roles share a recipient and subsequent edits remain private',()=>{
  equal(status(sat),'尚未排班');
  const saved = saveDraft(plan,sat,draft,{});
  const row = weekSessions(first,saved,today).find(r=>idOf(r.base)===id)!;
  equal(status(row),'草稿');
  equal(published('2026-12','list',true,today,saved.live).some(s=>idOf(s)===id),false);
  const live = publish(saved,row,now);
  equal(live.history[0].recipients.length,1);
  equal(live.live[id].positions.length,2);
  const edited = saveDraft(live,{...row,live:draft},arrange(draft,[]),{});
  equal(edited.live[id].positions.length,2);
  equal(status(weekSessions(first,edited,today).find(r=>idOf(r.base)===id)!),'有待發布變更');
});

test('unavailability blocks new assignments but preserves existing ones',()=>{
  const conflict = {...plan,blocks:[block]};
  const row = {...sat,draft};
  equal(publish(conflict,row,now),conflict);
  const report = review({...row,live:draft,draft:arrange(draft,[['音控',member],['主領','周文傑']])},conflict,now);
  ok(report.warnings.length);
  equal(report.errors.length,0);
  const empty = {...row,draft:arrange(draft,[['音控']])};
  equal(publish(plan,empty,now),plan);
  equal(publish(plan,{...row,draft:arrange(draft,[])},now).live[id].positions.length,0);
});

test('historical overlapping assignments need individual reasons and create no personal tasks',()=>{
  const ended = '2026-12-28T10:00';
  const conflict = {...plan,blocks:[block]};
  const row = {...sat,draft};
  equal(review(row,conflict,ended).reasons.length,2);
  const reasons = {'音控/陳以恩':'實際出席','招待/陳以恩':'實際出席'};
  const result = publish(saveDraft(conflict,sat,draft,reasons),row,ended);
  equal(result.history[0].recipients.length,0);
  equal(checklist(result.live[id].positions[0]),undefined);
  deepEqual(result.history[0].reasons,reasons);
  deepEqual(result.history[0].after,result.live[id]);
});

test('editing another role retains the masked state of a deleted historical member',()=>{
  const existing = arrange(sat.base,[['主領','-']]);
  existing.positions[0].servants = [{status:'deleted_member',isMe:false}];
  const edited = arrange(existing,[['主領','-'],['音控',member]]);
  equal(edited.positions[0].servants[0].status,'deleted_member');
  equal(edited.positions[1].servants[0].status,'assigned');
});

test('overlapping different sessions warn with time and role without blocking',()=>{
  const other = {...draft,occurrence:{...draft.occurrence,occurrenceId:'other',meetingName:'小組聚會'}};
  const otherTwo = {...draft,occurrence:{...draft.occurrence,occurrenceId:'other-two',meetingName:'主日聚會'}};
  const report = review({...sat,draft},plan,now,[other,otherTwo]);
  match(report.warnings.join(' '),/小組聚會.*09:30.*音控/);
  match(report.warnings.join(' '),/主日聚會.*09:30.*音控/);
  equal(report.errors.length,0);
});

test('new weeks contain unassigned occurrences, not copies of sample drafts or publications',()=>{
  const nextWeek = '2027-01-04';
  const future = weekSessions(nextWeek,plan,today);
  ok(future.some(row => row.base.occurrence.meetingName === '主日聚會'));
  ok(future.some(row => row.base.occurrence.meetingName === '小組聚會'));
  ok(future.every(row => status(row) === '尚未排班'));
  equal(published('2027-01','list',false,today,plan.live,plan.catalog,plan.seedThrough).length,0);
  // Advancing the clock does not manufacture new published example schedules.
  equal(published('2027-01','list',false,'2027-01-12',plan.live,plan.catalog,plan.seedThrough).length,0);
  const sunday = future.find(row=>row.base.occurrence.meetingName === '主日聚會')!;
  const saved = saveDraft(plan,sunday,arrange(sunday.base,[['招待',member]]),{});
  const row = weekSessions(nextWeek,saved,today).find(item=>idOf(item.base)===idOf(sunday.base))!;
  const live = publish(saved,row,today+'T10:00');
  equal(published('2027-01','list',false,today,live.live,live.catalog,live.seedThrough).length,1);
  equal(status(weekSessions(nextWeek,live,today).find(item=>idOf(item.base)===idOf(sunday.base))!),'已發布');
});

test('same-name members stay distinct through draft, comparison and published assignments',()=>{
  const sameOne = {status:'assigned' as const, displayName:'王小明',memberId:'same-1',isMe:false};
  const sameTwo = {status:'assigned' as const, displayName:'王小明',memberId:'same-2',isMe:false};
  const first = arrangePeople(sat.base,[{role:'音控',people:[sameOne]}]);
  const second = arrangePeople(sat.base,[{role:'音控',people:[sameTwo]}]);
  equal(equivalent(first,second),false);
  const both = arrangePeople(sat.base,[{role:'音控',people:[sameOne,sameTwo]}]);
  const reviewed = review({...sat,draft:both},{...plan,blocks:[]},now);
  equal(reviewed.errors.length,0);
  equal(reviewed.recipients.length,2);
  ok(reviewed.recipients[0]!==reviewed.recipients[1]);
  const result = publish({...plan,blocks:[]},{...sat,draft:both},now);
  deepEqual(result.live[id].positions[0].servants.map(person=>person.status==='assigned' && person.memberId),['same-1','same-2']);
  const other = {...first,occurrence:{...first.occurrence,occurrenceId:'other'}};
  equal(review({...sat,draft:second},{...plan,blocks:[]},now,[other]).warnings.length,0);
  const blocked = {...plan,blocks:[{id:'same-block',name:'王小明',memberId:'same-1',...bounds(first)}]};
  ok(review({...sat,draft:first},blocked,now).errors.some(text=>text.includes('不可服事')));
  equal(review({...sat,draft:second},blocked,now).errors.length,0);
  const interval = {id:'another-block',name:'王小明',memberId:'same-2',...bounds(first)};
  equal(validateBlock(interval,blocked.blocks,now),undefined);
  ok(validateBlock({...interval,memberId:'same-1'},blocked.blocks,now));
  ok(validateBlock({...interval,memberId:undefined},blocked.blocks,now));
});

test('new assignments validate current or occurrence-start membership and retain prior invalid assignments',()=>{
  const former = {status:'assigned' as const,displayName:'李柏翰',memberId:'member-11',isMe:false};
  const unknown = {status:'assigned' as const,displayName:'王俊翔',memberId:'member-9',isMe:false};
  const other = {status:'assigned' as const,displayName:'陳外區',memberId:'other-church',isMe:false};
  const assign = (person: typeof former) => arrangePeople(sat.base,[{role:'音控',people:[person]}]);
  const clean = {...plan,blocks:[]};
  ok(review({...sat,draft:assign(former)},clean,now).errors.some(text=>text.includes('會籍')));
  ok(review({...sat,draft:assign(other)},clean,now).errors.some(text=>text.includes('會籍')));
  equal(review({...sat,live:assign(former),draft:assign(former)},clean,now).errors.length,0);
  const historical = {...sat.base,occurrence:{...sat.base.occurrence,
    occurrenceId:'2026-12-16-6',startsAt:'2026-12-16T09:30:00+08:00',endsAt:'2026-12-16T11:30:00+08:00'}};
  const ended = {base:historical,draft:arrangePeople(historical,[{role:'音控',people:[former]}])};
  equal(review(ended,clean,now).errors.length,0);
  const missing = {...ended,draft:arrangePeople(historical,[{role:'音控',people:[unknown]}])};
  ok(review(missing,clean,now).errors.some(text=>text.includes('歷史資格')));
  equal(publish(clean,missing,now),clean);
});
