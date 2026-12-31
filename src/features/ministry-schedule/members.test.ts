import {test} from 'vitest';
import {deepStrictEqual, equal, ok} from 'node:assert/strict';
import {candidatesAt, createMockMembers, membershipAt, membershipDuring, type MockMember} from './members';

const today = '2026-12-24';
const members = createMockMembers(today);
const all = {group:true,phoneLast3:true,shortCode:true};

test('current, former and other-church members follow Taipei membership periods',()=>{
  const former = members.find(member=>member.name==='李柏翰')!;
  equal(membershipAt(former,'2026-12-21T23:59'),'eligible');
  equal(membershipAt(former,'2026-12-22T00:00'),'ineligible');
  equal(membershipDuring(former,'2026-12-21T00:00','2026-12-22T00:00'),'eligible');
  equal(membershipDuring(former,'2026-12-22T00:00','2026-12-23T00:00'),'ineligible');
  equal(membershipAt(members.find(member=>member.memberId==='other-church')!,today+'T12:00'),'ineligible');
  ok(!candidatesAt(members,today+'T12:00','陳外區',all).length);
  ok(candidatesAt(members,'2026-12-21T12:00','李柏翰',all)[0].selectable);
});

test('separate membership periods preserve a lapse and later reinstatement',()=>{
  const member: MockMember = {memberId:'returning',name:'復會會員',periods:[
    {churchId:'taipei',from:'2026-01-01T00:00',until:'2026-03-01T00:00'},
    {churchId:'taipei',from:'2026-06-01T00:00'}
  ]};
  equal(membershipAt(member,'2026-02-28T23:59'),'eligible');
  equal(membershipAt(member,'2026-03-01T00:00'),'ineligible');
  equal(membershipAt(member,'2026-06-01T00:00'),'eligible');
  equal(membershipDuring(member,'2026-03-01T00:00','2026-06-01T00:00'),'ineligible');
});

test('unknown historical periods do not become confirmed zero or selectable assignments',()=>{
  const member = members.find(item=>item.name==='王俊翔')!;
  equal(membershipAt(member,'2026-12-16T09:00'),'unknown');
  equal(membershipDuring(member,'2026-12-10T00:00','2026-12-16T00:00'),'unknown');
  equal(membershipAt(member,'2026-12-18T09:00'),'eligible');
  const candidate = candidatesAt(members,'2026-12-16T09:00','王俊翔',all)[0];
  equal(candidate.eligibility,'unknown');
  equal(candidate.selectable,false);
  ok(candidate.reason?.includes('歷史資格'));
});

test('duplicate names disclose only permitted information and retain stable identity',()=>{
  const result = candidatesAt(members,today+'T12:00','王小明',all);
  deepStrictEqual(result.map(item=>item.memberId),['same-1','same-2','same-3']);
  deepStrictEqual(result.map(item=>item.phoneLast3),['123','456',undefined]);
  ok(result.every(item=>item.selectable));
  const renamed = members.map(item=>item.memberId==='same-2'?{...item,name:'王大明',group:'新組',phoneLast3:'999'}:item);
  equal(candidatesAt(renamed,today+'T12:00','王大明',all)[0].memberId,'same-2');
  const restricted = candidatesAt(members,today+'T12:00','王小明',{group:false,phoneLast3:false,shortCode:false});
  ok(restricted.every(item=>!item.selectable && !('phoneLast3' in item) && !('group' in item) && !('shortCode' in item)));
  ok(restricted.every(item=>!('email' in item) && !('phone' in item)));
});

test('identical or missing phone suffix uses short codes and disables only unresolved collisions',()=>{
  const same: MockMember[] = [
    {memberId:'a',name:'同名',group:'同組',phoneLast3:'123',shortCode:'A01',periods:[{churchId:'taipei',from:'2020-01-01T00:00'}]},
    {memberId:'b',name:'同名',group:'同組',phoneLast3:'123',shortCode:'B01',periods:[{churchId:'taipei',from:'2020-01-01T00:00'}]},
    {memberId:'c',name:'同名',group:'同組',periods:[{churchId:'taipei',from:'2020-01-01T00:00'}]}
  ];
  const result = candidatesAt(same,today+'T12:00','同名',all);
  deepStrictEqual(result.map(item=>item.shortCode),['A01','B01',undefined]);
  deepStrictEqual(result.map(item=>item.selectable),[true,true,false]);
  ok(result.every(item=>!('phoneLast3' in item)));
});
