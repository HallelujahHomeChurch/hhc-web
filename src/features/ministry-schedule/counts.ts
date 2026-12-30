import {published, shift} from './mock';
import {bounds, candidates, type Plan} from './planning';

type Detail = {start:string; meeting:string; role:string; positionId:string; pending:boolean};
type Member = {name:string; inactive:boolean; details:Detail[]; count:number; pending:number};

// Mock membership history: one former member, one incomplete record and one unassigned member.
export function statistics(plan:Plan, now:string, from:string, to:string) {
  const today = now.slice(0,10);
  const left = shift(today,-2);
  const people = new Map<string,Member>();
  for (const name of [...candidates,'陳安平']) {
    const inactive = name==='李柏翰';
    if (!inactive || from<left) people.set(name,{name,inactive,details:[],count:0,pending:0});
  }
  for (let first=from.slice(0,7)+'-01';first<=to && first<=today;first=shift(first,0,1)) {
    for (const item of published(first.slice(0,7),'list',false,today,plan.live,plan.catalog)) {
      const {start,end} = bounds(item);
      const date = start.slice(0,10);
      if (date<from || date>to || end>now) continue;
      for (const p of item.positions) {
        for (const servant of p.servants) {
          if (servant.status!=='assigned') continue;
          const person = people.get(servant.displayName);
          if (!person || (person.inactive && date>=left)) continue;
          const pending = person.name==='王俊翔' && date<shift(today,-7);
          person.details.push({start,meeting:item.occurrence.meetingName,role:p.name,positionId:p.positionId,pending});
          if (pending) person.pending++;
          else person.count++;
        }
      }
    }
  }
  return [...people.values()].sort((a,b)=>b.count-a.count || b.pending-a.pending);
}
