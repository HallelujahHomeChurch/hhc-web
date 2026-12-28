import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {ArrowRight, BedDouble} from 'lucide-react';
import {MemberMark} from './AnnualVisuals';
import type {RegistrationStayResult} from '@hallelujahhomechurch/operations-client';
import type {AnnualPeopleProps} from './AnnualPeople';
import type {Person} from './participantChanges';
import type {Labels} from './PassportFields';
import {annualStep} from './annualStep';
import {validId} from './annual';
import {StayInvitation} from './StayInvitation';

export type RoomInfo = NonNullable<Person['stay']> & {
  effective?: boolean; people?: number; canInvite?: boolean;
  awaitingHost?: boolean; invitationInvalid?: boolean; create?: boolean;
};
type Status = Pick<RegistrationStayResult,'revision'|'groupId'|'people'|'code'> & {
  canInvite:boolean; canRevoke:boolean; inviteUnavailable?:boolean;
};
type Query = {eventId:string;entryId:string;person:{
  action:'stayStatus'|'stayInvite'|'stayRevoke';subjectId:string;revision:string;
}};
type Api = AnnualPeopleProps['api'] & {personStay?:(q:Query,s:AbortSignal)=>Promise<Status>};

// During the SDK rollout the published client already supports the same
// authenticated query transport. Only call it with explicit server capability.
async function individual(api:Api, q:Query, signal:AbortSignal) {
  const result = api.personStay ? await api.personStay(q,signal) :
    await api.query(q as unknown as Parameters<Api['query']>[0],signal) as unknown as Status;
  if(!validId(result.revision) || typeof result.canInvite!=='boolean' ||
    typeof result.canRevoke!=='boolean' || !Number.isInteger(result.people) ||
    (result.code!==undefined && !/^[A-Z2-7]{16}$/.test(result.code))) throw Error();
  return result;
}

export type RoomPerson = {name:string; stay?:RoomInfo; entryId:string; subjectId:string; position?:number};

// Owned by a single receipt page. A mounted card is the only authority for
// navigating to its stay section; never resolve a person by display name.
export function createRoomNavigation() {
  const cards = new Map<string, () => void>();
  return {
    register(entry: string, subject: string, show: () => void) {
      const key = `${entry}/${subject}`;
      cards.set(key, show);
      return () => { cards.delete(key); };
    },
    show(person: RoomPerson) {
      cards.get(`${person.entryId}/${person.subjectId}`)?.();
    },
  };
}
export const RoomNavigation = createContext<ReturnType<typeof createRoomNavigation> | null>(null);

type SummaryPerson = Pick<RoomPerson, 'name' | 'stay'> & Partial<Pick<RoomPerson,'entryId'|'subjectId'|'position'>>;
export function RoomGroups({people,labels}:{people:SummaryPerson[];labels:Labels}) {
  const navigation = useContext(RoomNavigation);
  const targets = navigation ? people.filter((p): p is RoomPerson => !!p.name && !!p.stay &&
    !!p.entryId && !!p.subjectId && !!p.position) : [];
  const groups=new Map<string,{names:string[];size:number}>();
  const inconsistent = new Set<string>();
  for(const {name,stay} of people){
    if(!stay?.groupId || !stay.effective || stay.awaitingHost || stay.invitationInvalid || !stay.people || stay.people<1) continue;
    const row=groups.get(stay.groupId) ?? {names:[],size:stay.people};
    if(name) row.names.push(name);
    if (row.size !== stay.people || row.names.length > row.size) inconsistent.add(stay.groupId);
    groups.set(stay.groupId,row);
  }
  for (const [id, row] of groups) {
    if (inconsistent.has(id) || row.size < 2) groups.delete(id);
  }
  if(!groups.size && targets.length < 2 && !inconsistent.size)return null;
  return <section className="reg-card space-y-3 p-4 sm:p-5">
    <h3 className="flex items-center gap-2.5 border-b border-line pb-2.5 text-base font-bold">
      <span className="reg-sec-icon"><BedDouble aria-hidden="true" size={16} /></span>
      <span>{labels.room.title}</span>
    </h3>
    {[...groups].map(([id,{names,size}])=><div key={id} className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
      <div className="flex -space-x-2 empty:hidden">{names.slice(0,3).map((name,index)=><MemberMark key={index} name={name} />)}</div>
      <div className="min-w-0 flex-1 basis-36 wrap-anywhere"><p className={targets.length > 1 ? 'line-clamp-2 text-sm font-semibold' : 'text-sm font-semibold'}>{names.join('、')}</p>
      <p className="text-xs text-muted">{labels.party.stayGroupSize.replace('{count}',String(size))}
        {size>names.length && ' · '+labels.room.others.replace('{count}',String(size-names.length))}</p></div>
    </div>)}
    {inconsistent.size > 0 && <p role="alert" className="reg-callout reg-callout--warning">{labels.room.refresh}</p>}
    {navigation && targets.length > 1 && <details className="reg-inset px-3.5 py-0.5">
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-primary">{labels.room.byPerson}</summary>
      <ul className="divide-y divide-line border-t border-line">
        {targets.map(person => <li key={`${person.entryId}/${person.subjectId}`}>
          <button type="button" className="flex min-h-12 w-full cursor-pointer items-center gap-2 py-2.5 text-start hover:underline"
            onClick={() => navigation.show(person)}>
            <span className="min-w-0 flex-1 wrap-anywhere">
              <strong className="text-sm">{person.name}</strong>
              <span className="block text-xs tabular-nums text-muted">{labels.number} · {person.entryId.slice(0,8).toUpperCase()} / {person.position}</span>
            </span>
            <span className="max-w-[42%] text-end text-xs text-muted wrap-anywhere">{person.stay && labels.party[person.stay.choice]}</span>
            <ArrowRight aria-hidden="true" className="shrink-0 text-primary" size={15} />
          </button>
        </li>)}
      </ul>
    </details>}
    <p className="text-xs text-muted">{labels.room.preference}</p>
  </section>;
}

export function RoomCode({api,eventId,entryId,member,labels,primary,refresh}:{
  api:Api;eventId:string;entryId:string;member:Person;labels:Labels;
  primary?:RegistrationStayResult;refresh:()=>void;
}){
  const [result,setResult]=useState<Status>();
  const [updated,setUpdated]=useState<RegistrationStayResult>();
  const [failed,fail]=useState(false);
  const [busy,setBusy]=useState(false);
  const [hidden,hide]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    function mask(){
      pending.current?.abort();
      pending.current=null;
      hide(document.hidden);
      setBusy(false);
      setResult(undefined);
    }
    document.addEventListener('visibilitychange',mask);
    return ()=>{document.removeEventListener('visibilitychange',mask);pending.current?.abort()};
  },[]);
  async function run(action:'status'|'invite'|'revoke'){
    if(document.hidden || pending.current)return;
    const request=new AbortController();
    pending.current=request;
    setBusy(true);
    try {
      const revision=updated?.revision ?? primary?.revision ?? result?.revision ?? member.revision;
      if(!revision)throw Error();
      const send=(operation:typeof action)=>annualStep<RegistrationStayResult|Status>(request.signal,signal=>primary
        ? api.stay({eventId,entryId,stay:operation==='status'?{action:'status'}:{action:operation,revision}},signal)
        : individual(api,{eventId,entryId,person:{subjectId:member.subjectId,revision,
            action:operation==='status'?'stayStatus':operation==='invite'?'stayInvite':'stayRevoke'}},signal));
      let next;
      try {
        next=await send(action);
      } catch(error) {
        if(action==='status'||!(error instanceof DOMException && error.name==='TimeoutError'))throw error;
        // A lost write response may already have rotated the code.
        action='status';
        fail(true);
        refresh();
        next=await send(action);
      }
      if(request.signal.aborted)return;
      if(!member.stay?.groupId || next.groupId!==member.stay.groupId || !validId(next.revision) ||
        (action==='status' ? !primary && revision!==next.revision : revision===next.revision))throw Error();
      if('locked' in next){
        if(next.choice!=='friends'||next.awaitingHost||next.locked||next.pending||next.familyLocked)throw Error();
        setUpdated(next);
      } else setResult(next);
      fail(false);
      if(action!=='status')refresh();
    } catch {
      if(!request.signal.aborted){fail(true);setResult(undefined)}
    } finally {
      if(!request.signal.aborted){pending.current=null;setBusy(false)}
    }
  }
  if(hidden)return null;
  const current=updated ?? primary ?? (result && {...result,locked:false,choice:'friends' as const});
  if(failed)return <p role="alert">{labels.failed} <button type="button" className="min-h-11 underline" disabled={busy} onClick={()=>{refresh(); void run('status')}}>{busy?labels.loading:labels.retry}</button></p>;
  if(!current)return <button type="button" className="min-h-11 text-primary underline" disabled={busy}
    onClick={()=>void run('status')}>{busy?labels.loading:labels.room.manage}</button>;
  if(result&&!result.canInvite&&!result.canRevoke)return <p>{labels.room.following}</p>;
  return <fieldset disabled={busy} className="min-w-0"><StayInvitation key={current.revision}
    current={current} eventId={eventId} labels={labels} submit={run} canRevoke={result?.canRevoke} canInvite={result?.canInvite}/></fieldset>;
}
