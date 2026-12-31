import {test} from 'vitest';
import {deepEqual, equal, ok, throws} from 'node:assert/strict';
import {deleteMockMember} from './delete-member';
import {statistics} from './counts';
import {schedule} from './mock';
import {initialPlan} from './planning';

test('account deletion erases personal data while retaining anonymous historical counts',()=>{
  const now='2026-12-24T12:00';
  const plan={...initialPlan('2026-12-24'),seedThrough:'1900-01-01'};
  const past=schedule('2026-12-20',0,'10:00','12:00',[['招待','陳以恩'],['音控','陳以恩']]);
  const future=schedule('2026-12-27',0,'10:00','12:00',[['招待','陳以恩','林信宏']]);
  const draft=schedule('2026-12-28',2,'10:00','12:00',[['音控','陳以恩','林信宏']]);
  plan.live={[past.occurrence.occurrenceId]:past,[future.occurrence.occurrenceId]:future};
  plan.drafts={[draft.occurrence.occurrenceId]:draft};
  plan.reasons={[draft.occurrence.occurrenceId]:{'音控/陳以恩':'陳以恩 實際服事'}};
  plan.history=[{time:now,label:'排班',recipients:['陳以恩 · M001'],changes:['新增 招待 · 陳以恩'],before:past,after:future}];
  const checks={'2026-12-20-0':['role:0'],'2026-12-27-0':['role:1']};
  const result=deleteMockMember(plan,'member-1',now,'anonymous-unique-1',checks);
  const all=JSON.stringify(result.plan);
  ok(!all.includes('陳以恩'));
  ok(!all.includes('"member-1"'));
  ok(!all.includes('M001'));
  ok(!result.plan.blocks.some(block=>block.name==='陳以恩'));
  deepEqual(result.personalChecklists,{});
  deepEqual(result.purgedChecklistIds,Object.keys(checks));
  equal(result.plan.live[future.occurrence.occurrenceId].positions[0].servants[0].status,'to_be_rearranged');
  equal(result.plan.live[past.occurrence.occurrenceId].positions[0].servants[0].status,'deleted_member');
  equal(result.plan.drafts[draft.occurrence.occurrenceId]?.positions[0].servants.length,1);
  const anonymous=statistics(result.plan,now,'2026-12-01','2026-12-24').find(row=>row.memberId==='anonymous-unique-1')!;
  equal(anonymous.name,'已刪除的會員');
  equal(anonymous.count,2);
  equal(anonymous.pending,0);
  const repeat=deleteMockMember(result.plan,'member-1',now,'another-opaque-id',result.personalChecklists);
  deepEqual(repeat.plan,result.plan);
  deepEqual(repeat.purgedChecklistIds,[]);
});

test('unknown historical qualification remains pending after anonymization',()=>{
  const plan={...initialPlan('2026-12-24'),seedThrough:'1900-01-01'};
  const past=schedule('2026-12-10',0,'10:00','12:00',[['音控','王俊翔']]);
  plan.live={[past.occurrence.occurrenceId]:past};
  const result=deleteMockMember(plan,'member-9','2026-12-24T12:00','anonymous-unique-9');
  const anonymous=statistics(result.plan,'2026-12-24T12:00','2026-12-01','2026-12-24').find(row=>row.memberId==='anonymous-unique-9')!;
  equal(anonymous.count,0);
  equal(anonymous.pending,1);
  equal(anonymous.membershipUnknown,true);
});

test('ambiguous same-name legacy data must be resolved before deletion',()=>{
  const plan=initialPlan('2026-12-24');
  const future=schedule('2026-12-27',0,'10:00','12:00',[['音控','王小明']]);
  plan.live={[future.occurrence.occurrenceId]:future};
  throws(()=>deleteMockMember(plan,'same-1','2026-12-24T12:00','anonymous-1'),/同名舊資料/);
  equal(plan.live[future.occurrence.occurrenceId].positions[0].servants[0].status,'assigned');
});
