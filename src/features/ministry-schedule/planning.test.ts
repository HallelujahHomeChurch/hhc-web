import {test} from 'vitest';
import {equal, ok, match} from 'node:assert/strict';
import {checklist, member, published} from './mock';
import {arrange, bounds, idOf, initialPlan, monday, overlaps, publish, review, saveDraft, status,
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
});
