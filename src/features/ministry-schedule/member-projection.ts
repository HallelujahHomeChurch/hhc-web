import {membershipAt} from './members';
import {bounds, membersFor, personId, type Plan} from './planning';
import type {Schedule} from './mock';

// The member view receives a redacted schedule, not merely a hidden label.
export function memberSchedule(item: Schedule, plan: Plan, now: string): Schedule {
  if (bounds(item).end <= now) return item;
  const members = membersFor(plan,now.slice(0,10));
  return {...item, positions:item.positions.map(position=>({...position, servants:position.servants.map(person=>{
    if (person.status!=='assigned') return person;
    const id = personId(person,members);
    const profile = members.find(member=>member.memberId===id);
    return profile && membershipAt(profile,now)==='eligible'
      ? person : {status:'to_be_rearranged' as const,isMe:false as const};
  })}))};
}
