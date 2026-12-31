import {published, shift} from './mock';
import {membershipAt, membershipDuring} from './members';
import {bounds, membersFor, personId, type Plan} from './planning';

type Detail = {start:string; meeting:string; role:string; positionId:string; pending:boolean};
export type StatisticsMember = {memberId:string; name:string; group?:string; shortCode?:string;
  inactive:boolean; membershipUnknown:boolean; details:Detail[]; count:number; pending:number};

// Count each published role separately at its occurrence's Taipei start time.
// A missing history is unknown; it must never be inferred from current status.
export function statistics(plan:Plan, now:string, from:string, to:string): StatisticsMember[] {
  const today = now.slice(0,10);
  const members = membersFor(plan,today);
  const people = new Map<string,StatisticsMember>();
  for (const member of members) {
    const period = membershipDuring(member,from+'T00:00',shift(to,1)+'T00:00');
    if (period==='ineligible') continue;
    people.set(member.memberId,{memberId:member.memberId,name:member.name,group:member.group,shortCode:member.shortCode,
      inactive:membershipAt(member,now)==='ineligible',membershipUnknown:period==='unknown',details:[],count:0,pending:0});
  }
  for (let first=from.slice(0,7)+'-01';first<=to && first<=today;first=shift(first,0,1)) {
    for (const item of published(first.slice(0,7),'list',false,today,plan.live,plan.catalog,plan.seedThrough)) {
      const {start,end} = bounds(item);
      const date = start.slice(0,10);
      if (date<from || date>to || end>now) continue;
      for (const position of item.positions) for (const servant of position.servants) {
        if (servant.status==='deleted_member' && servant.anonymousId) {
          if (servant.historicalEligibility==='ineligible') continue;
          const key = servant.anonymousId;
          let anonymous = people.get(key);
          if (!anonymous) {
            anonymous = {memberId:key,name:'已刪除的會員',inactive:true,
              membershipUnknown:servant.historicalEligibility!=='eligible',details:[],count:0,pending:0};
            people.set(key,anonymous);
          }
          const pending = servant.historicalEligibility!=='eligible';
          anonymous.details.push({start,meeting:item.occurrence.meetingName,role:position.name,positionId:position.positionId,pending});
          if (pending) anonymous.pending++;
          else anonymous.count++;
          continue;
        }
        if (servant.status!=='assigned') continue;
        const id = personId(servant,members);
        const profile = members.find(member=>member.memberId===id);
        // An ambiguous legacy name has no safely resolvable identity.
        const key = id ?? 'unresolved:'+servant.displayName;
        let person = people.get(key);
        const eligibility = profile ? membershipAt(profile,start) : 'unknown';
        if (eligibility==='ineligible') continue;
        if (!person) {
          person = {memberId:key,name:servant.displayName,inactive:false,membershipUnknown:true,details:[],count:0,pending:0};
          people.set(key,person);
        }
        const pending = eligibility==='unknown';
        person.details.push({start,meeting:item.occurrence.meetingName,role:position.name,positionId:position.positionId,pending});
        if (pending) person.pending++;
        else person.count++;
      }
    }
  }
  return [...people.values()].sort((a,b)=>b.count-a.count || b.pending-a.pending || a.name.localeCompare(b.name));
}
