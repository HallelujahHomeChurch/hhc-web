import {createContext, useContext} from 'react';
import {createPortal} from 'react-dom';
import type {AnnualPeopleProps} from './AnnualPeople';
import type {Snapshot} from './participantChanges';
import {MemberMark} from './AnnualVisuals';

export const TicketPanel = createContext<{target:HTMLDivElement; view:'transport'|'fees'} | null>(null);

// Older window responses omit ticketInfo. Only render the public flight fields.
function flightDetails(value:unknown) {
  if (!value || typeof value!=='object' || !('legs' in value) || !Array.isArray(value.legs) || value.legs.length>2)
    return;
  const legs=value.legs.flatMap((leg:unknown)=>{
    if (!leg || typeof leg!=='object' ||
        !('direction' in leg) || (leg.direction!=='out' && leg.direction!=='back') ||
        !('flight' in leg) || typeof leg.flight!=='string' || !leg.flight.trim() ||
        !('route' in leg) || typeof leg.route!=='string' || !leg.route.trim() ||
        !('date' in leg) || typeof leg.date!=='string' || !leg.date.trim() ||
        !('time' in leg) || typeof leg.time!=='string' || !leg.time.trim() ||
        !('zone' in leg) || typeof leg.zone!=='string' || !leg.zone.trim()) return [];
    return [{direction:leg.direction,flight:leg.flight,route:leg.route,date:leg.date,time:leg.time,zone:leg.zone}];
  });
  if (legs.length!==value.legs.length || new Set(legs.map(l=>l.direction)).size!==legs.length) return;
  const amount='amountTwd' in value ? value.amountTwd : undefined;
  return {legs, oneWay:legs.length===1 && 'oneWay' in value && value.oneWay===true,
    amount:typeof amount==='number' && Number.isSafeInteger(amount) && amount>0 ? amount : undefined};
}

function zoneName(locale:string, zone:string, date:string) {
  try {
    return new Intl.DateTimeFormat(locale,{timeZone:zone,timeZoneName:'shortGeneric'})
      .formatToParts(new Date(date)).find(p=>p.type==='timeZoneName')?.value ?? zone;
  } catch { return zone; }
}

export function TicketFeedback({labels, failure}: {labels:AnnualPeopleProps['labels']; failure?:React.ReactNode}) {
  const panel=useContext(TicketPanel);
  return panel && createPortal(failure || <p role="status">{labels.loading}</p>,panel.target);
}

export function AnnualTickets({group,people}: {group:AnnualPeopleProps; people:Snapshot[]}) {
  const panel=useContext(TicketPanel);
  if (!panel) return null;
  const {members,peer,labels:t,locale}=group;
  const rows=members.map(member=>{
    if (member.state!=='active' || (peer && !member.joint)) return null;
    const person=people.find(p=>p.subjectId===member.subjectId);
    if (!person) return null;
    const ticket=flightDetails('ticketInfo' in member ? member.ticketInfo : undefined);
    if (panel.view==='fees') return ticket?.amount ? (
      <div key={member.subjectId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 font-semibold">
        <span className="flex min-w-0 items-center gap-2.5"><MemberMark name={person.name}/><bdi className="wrap-anywhere">{person.name}</bdi></span>
        <bdi className="ms-auto text-end tabular-nums wrap-anywhere" dir="ltr">NT$ {ticket.amount.toLocaleString(locale)}</bdi>
      </div>
    ) : null;
    return <section key={member.subjectId} className="reg-card space-y-3 p-4 sm:p-5">
      <h3 className="flex flex-wrap items-center gap-2 font-bold">
        <MemberMark name={person.name}/><bdi>{person.name}</bdi>
        {ticket?.oneWay && <span className="reg-pill reg-pill--muted">{t.trip.oneWay}</span>}
      </h3>
      {ticket?.legs.length ? <dl className="divide-y divide-line">
        {(['out','back'] as const).map(direction=>{
          const leg=ticket.legs.find(l=>l.direction===direction);
          return leg && <div key={direction} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 py-3 last:pb-0">
            <dt className="font-semibold text-primary">{t.trip[direction]}</dt>
            <dd className="min-w-0 flex-1 basis-52">
              <div className="flex flex-wrap gap-x-3"><bdi className="font-bold">{leg.flight}</bdi><bdi>{leg.route}</bdi></div>
              <p className="text-sm tabular-nums text-muted">{leg.date} · {leg.time} <span title={leg.zone}>{zoneName(locale,leg.zone,leg.date)}</span></p>
            </dd>
          </div>;
        })}
      </dl> : <p className="text-sm text-muted">{t.trip.empty}</p>}
    </section>;
  });
  return createPortal(rows,panel.target);
}
