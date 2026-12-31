import {test} from 'vitest';
import {deepEqual, equal, ok} from 'node:assert/strict';
import {statistics} from './counts';
import {schedule} from './mock';
import {initialPlan, type Plan} from './planning';
import type {MockMember} from './members';

const now='2026-12-24T12:00';
const profile=(memberId:string,name:string,from='2020-01-01T00:00'):MockMember=>({memberId,name,
  group:'同組',shortCode:memberId,periods:[{churchId:'taipei',from}]});
function fixture(): Plan {
  const one=profile('one','王小明');
  const two=profile('two','王小明');
  const unknown={...profile('unknown','待確認','2026-12-17T00:00'),historyKnownSince:'2026-12-17T00:00'};
  const lapse={...profile('lapse','復會會員'),periods:[
    {churchId:'taipei',from:'2020-01-01T00:00',until:'2026-12-12T00:00'},
    {churchId:'taipei',from:'2026-12-20T00:00'}]};
  const old={...profile('old','離會會員'),periods:[{churchId:'taipei',from:'2020-01-01T00:00',until:'2026-12-12T00:00'}]};
  const unavailable={...profile('never','其他教會'),periods:[{churchId:'other',from:'2020-01-01T00:00'}]};
  const plan={...initialPlan('2026-12-24'),seedThrough:'1900-01-01',members:[one,two,unknown,lapse,old,unavailable]};
  const make=(day:string,who:MockMember,number:number,roles=['音控'])=>{
    const item=schedule(day,number,'09:00','10:00',roles.map(role=>[role,who.name]));
    item.positions.forEach(p=>{p.servants=[{status:'assigned',displayName:who.name,memberId:who.memberId,isMe:false}];});
    return item;
  };
  const events=[make('2026-12-10',one,0,['音控','招待']),make('2026-12-11',two,1),
    make('2026-12-10',unknown,2),make('2026-12-13',lapse,3),make('2026-12-21',lapse,4),
    make('2026-12-11',old,5),make('2026-12-22',old,6)];
  plan.live=Object.fromEntries(events.map(item=>[item.occurrence.occurrenceId,item]));
  return plan;
}

test('statistics count same-name members separately by member ID and each role',()=>{
  const rows=statistics(fixture(),now,'2026-12-01','2026-12-24');
  equal(rows.find(row=>row.memberId==='one')?.count,2);
  equal(rows.find(row=>row.memberId==='two')?.count,1);
  equal(rows.filter(row=>row.name==='王小明').length,2);
  ok(!rows.some(row=>row.memberId==='never'));
});

test('unknown historical eligibility remains pending and is not a confirmed zero',()=>{
  const rows=statistics(fixture(),now,'2026-12-01','2026-12-16');
  const unknown=rows.find(row=>row.memberId==='unknown')!;
  equal(unknown.count,0);
  equal(unknown.pending,1);
  equal(unknown.membershipUnknown,true);
  deepEqual(unknown.details.map(detail=>detail.pending),[true]);
});

test('lapses, reinstatement and former members use each occurrence start time',()=>{
  const rows=statistics(fixture(),now,'2026-12-01','2026-12-24');
  const returning=rows.find(row=>row.memberId==='lapse')!;
  const former=rows.find(row=>row.memberId==='old')!;
  equal(returning.count,1);
  equal(returning.inactive,false);
  equal(former.count,1);
  equal(former.inactive,true);
  equal(statistics(fixture(),now,'2026-12-13','2026-12-19').some(row=>row.memberId==='old'),false);
});
