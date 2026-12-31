import {membershipAt} from './members';
import {bounds, membersFor, personId, type Plan} from './planning';
import type {Schedule, Servant} from './mock';

export type PersonalChecklists = Record<string, string[]>;
export type DeleteMemberResult = {plan:Plan; personalChecklists:PersonalChecklists; purgedChecklistIds:string[]};

// Pure transformation. anonymousId must be a fresh, non-derived opaque ID
// supplied by the caller; no memberId-to-anonymousId mapping is retained.
// checklists are the current preview member's occurrence-keyed local data.
export function deleteMockMember(plan:Plan, memberId:string, now:string, anonymousId:string,
  personalChecklists:PersonalChecklists = {}, previewMemberId = 'member-1'): DeleteMemberResult {
  const members = membersFor(plan,now.slice(0,10));
  const profile = members.find(member=>member.memberId===memberId);
  if (!profile) return {plan,personalChecklists,purgedChecklistIds:[]};
  const target = profile;
  if (!anonymousId || anonymousId===memberId || members.some(member=>member.memberId===anonymousId)) {
    throw new Error('請使用新的匿名識別。');
  }
  const sameName = members.filter(member=>member.name===profile.name).length>1;
  const schedules = [...Object.values(plan.live),...Object.values(plan.drafts).filter((item): item is Schedule=>!!item),
    ...plan.history.flatMap(entry=>[entry.before,entry.after].filter((item): item is Schedule=>!!item))];
  if (sameName && (schedules.some(item=>item.positions.some(position=>position.servants.some(person=>
    person.status==='assigned' && !person.memberId && person.displayName===profile.name))) ||
    plan.blocks.some(block=>!block.memberId && block.name===profile.name))) {
    throw new Error('同名舊資料缺少會員識別，請先確認再刪除。');
  }
  const matches = (person: Servant) => person.status==='assigned' && personId(person,members)===memberId;
  function cleanSchedule(item:Schedule, isDraft:boolean):Schedule {
    const ended = bounds(item).end <= now;
    return {...item,positions:item.positions.map(position=>({...position,servants:position.servants.flatMap(person=>{
      if (!matches(person)) return [person];
      if (isDraft) return [];
      if (!ended) return [{status:'to_be_rearranged' as const,isMe:false as const}];
      return [{status:'deleted_member' as const,isMe:false as const,anonymousId,
        historicalEligibility:membershipAt(target,bounds(item).start)}];
    })}))};
  }
  function cleanText(text:string):string {
    let cleaned = text.replaceAll(target.name,'已刪除的會員').replaceAll(memberId,'已刪除的會員');
    if (target.shortCode) cleaned = cleaned.replaceAll(target.shortCode,'');
    if (target.phoneLast3) cleaned = cleaned.replaceAll(target.phoneLast3,'');
    return cleaned;
  }
  function cleanRecord(record:Record<string,string>) {
    return Object.fromEntries(Object.entries(record).map(([key,value])=>[cleanText(key),cleanText(value)]));
  }
  const live = Object.fromEntries(Object.entries(plan.live).map(([id,item])=>[id,cleanSchedule(item,false)]));
  const drafts = Object.fromEntries(Object.entries(plan.drafts).map(([id,item])=>[id,item && cleanSchedule(item,true)]));
  const reasons = Object.fromEntries(Object.entries(plan.reasons).map(([id,record])=>[id,cleanRecord(record)]));
  const history = plan.history.map(entry=>({...entry,label:cleanText(entry.label),
    recipients:entry.recipients.map(cleanText),changes:entry.changes.map(cleanText),
    ...(entry.before ? {before:cleanSchedule(entry.before,false)} : {}),
    ...(entry.after ? {after:cleanSchedule(entry.after,false)} : {}),
    ...(entry.reasons ? {reasons:cleanRecord(entry.reasons)} : {})}));
  const blocks = plan.blocks.filter(block=>block.memberId ? block.memberId!==memberId : block.name!==profile.name);
  const isPersonal = memberId===previewMemberId;
  return {plan:{...plan,members:members.filter(member=>member.memberId!==memberId),live,drafts,reasons,history,blocks},
    personalChecklists:isPersonal ? {} : personalChecklists,
    purgedChecklistIds:isPersonal ? Object.keys(personalChecklists) : []};
}
