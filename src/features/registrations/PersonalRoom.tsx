import {useEffect, useRef, useState} from 'react';
import {BedDouble} from 'lucide-react';
import {MemberMark} from './AnnualVisuals';
import type {RegistrationStayResult} from '@hallelujahhomechurch/operations-client';
import type {AnnualPeopleProps} from './AnnualPeople';
import type {Person} from './participantChanges';
import type {Labels} from './PassportFields';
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

export function RoomGroups({people,labels}:{people:{name:string;stay?:RoomInfo}[];labels:Labels}) {
  const groups=new Map<string,{names:string[];size:number}>();
  for(const {name,stay} of people){
    if(!stay?.groupId || !stay.effective || stay.awaitingHost || !stay.people || stay.people<2) continue;
    const row=groups.get(stay.groupId) ?? {names:[],size:stay.people};
    if(name) row.names.push(name);
    groups.set(stay.groupId,row);
  }
  if(!groups.size)return null;
  return <section className="space-y-3 rounded-2xl border border-line bg-paper p-4 sm:p-6">
    <h3 className="text-lg font-bold"><BedDouble aria-hidden="true" size={20} className="me-2 inline text-primary" />{labels.room.title}</h3>
    {[...groups].map(([id,{names,size}])=><div key={id} className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
      <div className="flex -space-x-2 empty:hidden">{names.slice(0,3).map((name,index)=><MemberMark key={index} name={name} />)}</div>
      <div className="min-w-0 flex-1 basis-36 wrap-anywhere"><p className="font-semibold">{names.join('、')}</p>
      <p className="text-sm text-muted">{labels.party.stayGroupSize.replace('{count}',String(size))}
        {size>names.length && ' · '+labels.room.others.replace('{count}',String(size-names.length))}</p></div>
    </div>)}
    <p className="text-sm text-muted">{labels.room.preference}</p>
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
    fail(false);
    try {
      const revision=updated?.revision ?? primary?.revision ?? result?.revision ?? member.revision;
      if(!revision)throw Error();
      const next=primary
        ? await api.stay({eventId,entryId,stay:{action,revision}},request.signal)
        : await individual(api,{eventId,entryId,person:{subjectId:member.subjectId,revision,
            action:action==='status'?'stayStatus':action==='invite'?'stayInvite':'stayRevoke'}},request.signal);
      if(request.signal.aborted)return;
      if(next.groupId!==member.stay?.groupId || !validId(next.revision) ||
        (action==='status')!==(revision===next.revision))throw Error();
      if('locked' in next)setUpdated(next);
      else if('canRevoke' in next)setResult(next);
      if(action!=='status')refresh();
    } catch {
      if(!request.signal.aborted){fail(true);setResult(undefined)}
    } finally {
      if(!request.signal.aborted){pending.current=null;setBusy(false)}
    }
  }
  if(hidden)return null;
  const current=updated ?? primary ?? (result && {...result,locked:false,choice:'friends' as const});
  if(failed)return <p role="alert">{labels.failed} <button type="button" className="min-h-11 underline" onClick={refresh}>{labels.retry}</button></p>;
  if(!current)return <button type="button" className="min-h-11 text-primary underline" disabled={busy}
    onClick={()=>void run('status')}>{busy?labels.loading:labels.room.manage}</button>;
  if(result&&!result.canInvite&&!result.canRevoke)return <p>{labels.room.following}</p>;
  return <fieldset disabled={busy} className="min-w-0"><StayInvitation key={current.revision}
    current={current} eventId={eventId} labels={labels} submit={run} canRevoke={result?.canRevoke} canInvite={result?.canInvite}/></fieldset>;
}
