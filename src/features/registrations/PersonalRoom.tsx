import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {ArrowRight, BedDouble} from 'lucide-react';
import {MemberMark} from './AnnualVisuals';
import type {RegistrationStayResult,RegistrationPersonStayQuery,RegistrationPersonStayStatus as Status} from '@hallelujahhomechurch/operations-client';
import type {AnnualPeopleProps} from './AnnualPeople';
import type {Person,Snapshot} from './participantChanges';
import {relationships} from './household';
import type {Labels} from './PassportFields';
import {annualStep} from './annualStep';
import {validId} from './annual';
import {StayInvitation} from './StayInvitation';

export type RoomInfo = NonNullable<Person['stay']>;
type Api = AnnualPeopleProps['api'];
async function individual(api:Api, q:RegistrationPersonStayQuery, signal:AbortSignal) {
  const result = await api.personStay(q,signal);
  if(!validId(result.revision) || typeof result.canInvite!=='boolean' ||
    typeof result.canRevoke!=='boolean' || !Number.isInteger(result.people) ||
    (result.code!==undefined && !/^[A-Z2-7]{16}$/.test(result.code))) throw Error();
  return result;
}

export type RoomPerson = {name:string; kind?:Snapshot["kind"]; stay?:RoomInfo; entryId:string; subjectId:string; position?:number};

// Stay editors remain owned by their original card, including the card's
// version, save reconciliation, edit scope and visibility guards.
export const RoomNavigation = createContext<{target:HTMLDivElement;compact:boolean} | null>(null);
export const roomSectionId = (entry: string, subject: string) => 'stay-' + entry + '-' + subject;

// Use the mounted, authorized editors as the source for the shared care note.
export function RoomList({target, compact, labels, hidden}: {
  target: (node: HTMLDivElement | null) => void; compact: boolean; labels: Labels; hidden?: boolean;
}) {
  return <div hidden={hidden} className={'min-w-0 has-[>div:empty]:hidden ' + (compact ? 'reg-card' : '')}>
    <div ref={target} className={compact ? 'peer divide-y divide-line' : 'space-y-4'}/>
    {compact && <p className="hidden border-t border-line px-4 py-3 text-sm text-muted peer-has-[[data-room-care]]:block">
      {labels.party.childStay}
    </p>}
  </div>;
}

type SummaryPerson = Pick<RoomPerson, 'name' | 'kind' | 'stay'> & Partial<Pick<RoomPerson,'entryId'|'subjectId'|'position'>>;
export type PrimaryRoom = Pick<RegistrationStayResult, 'choice' | 'groupId' | 'people' | 'familyRoomPeers'>;
export function RoomGroups({people,labels,primary,retry}:{
  people:SummaryPerson[];labels:Labels;primary?:PrimaryRoom;retry?:()=>void;
}) {
  const rooms = useContext(RoomNavigation);
  const navigation = rooms?.target;
  const seen = new Map<string, SummaryPerson>();
  const inconsistent = new Set<string>();
  const distinct = people.filter(person => {
    if (!person.entryId || !person.subjectId) return true;
    const key = person.entryId + '/' + person.subjectId;
    const previous = seen.get(key);
    if (!previous) {
      seen.set(key,person);
      return true;
    }
    if (previous.name !== person.name || previous.stay?.groupId !== person.stay?.groupId ||
        previous.stay?.choice !== person.stay?.choice ||
        previous.stay?.people !== person.stay?.people || previous.stay?.effective !== person.stay?.effective) {
      inconsistent.add(previous.stay?.groupId ?? '');
      inconsistent.add(person.stay?.groupId ?? '');
    }
    return false;
  });
  const groups=new Map<string,{names:{name:string;term?:string}[];size:number}>();
  for(const {name,kind,stay} of distinct){
    if(!stay?.groupId || !stay.effective || stay.awaitingHost || stay.invitationInvalid) continue;
    if (!stay.people || !Number.isSafeInteger(stay.people) || stay.people < 1) {
      inconsistent.add(stay.groupId);
      continue;
    }
    const row=groups.get(stay.groupId) ?? {names:[],size:stay.people};
    if(name) {
      const term=kind==='self' ? labels.party.applicant : kind==='child'||kind==='elder' ? labels.party[kind] : undefined;
      row.names.push({name,term});
    }
    if (row.size !== stay.people || row.names.length > row.size) inconsistent.add(stay.groupId);
    groups.set(stay.groupId,row);
  }
  const owner=distinct.find(person=>person.position===1);
  if (primary && owner?.stay?.effective && !owner.stay.awaitingHost && !owner.stay.invitationInvalid &&
      (owner.stay.groupId !== primary.groupId || owner.stay.choice !== primary.choice ||
       (primary.groupId && owner.stay.people !== primary.people))) {
    inconsistent.add(owner.stay.groupId ?? '');
    if (primary.groupId) inconsistent.add(primary.groupId);
  }
  const peers=primary?.familyRoomPeers;
  if (peers!==undefined && (!Array.isArray(peers) || peers.length>0)) {
    const row = primary?.groupId && groups.get(primary.groupId);
    if (primary?.choice!=='family' || owner?.stay?.choice!=='family' || owner.stay.groupId!==primary.groupId ||
        !owner.stay.effective || owner.stay.awaitingHost || owner.stay.invitationInvalid ||
        !row || row.size !== primary.people || !Array.isArray(peers) || row.names.length + peers.length > row.size ||
        peers.some(p => typeof p?.name !== 'string' || !p.name.trim())) {
      inconsistent.add(primary?.groupId ?? '');
      if (owner?.stay?.groupId) inconsistent.add(owner.stay.groupId);
    } else {
      const terms=labels.co.relationship.split(/[,、]/);
      for(const peer of peers) {
        const value=typeof peer.relationship==='string' ? peer.relationship : '';
        row.names.push({name:peer.name,term:terms[relationships.indexOf(value)] || labels.party.familyMember});
      }
    }
  }
  const targets = navigation ? distinct.filter((p): p is RoomPerson => !!p.name && !!p.stay &&
    !!p.entryId && !!p.subjectId && !!p.position && !inconsistent.has(p.stay.groupId ?? '')) : [];
  for (const [id, row] of groups) {
    if (inconsistent.has(id) || row.size < 2) groups.delete(id);
  }
  if(!groups.size && !targets.length && !inconsistent.size)return null;
  return <section className="reg-card space-y-3 p-4 sm:p-5">
    <h3 className="flex items-center gap-2.5 border-b border-line pb-2.5 text-base font-bold">
      <span className="reg-sec-icon"><BedDouble aria-hidden="true" size={16} /></span>
      <span>{labels.room.title}</span>
    </h3>
    {[...groups].map(([id,{names,size}])=><div key={id} className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
      <div className="flex -space-x-2 empty:hidden">{names.slice(0,3).map(({name},index)=><MemberMark key={index} name={name} />)}</div>
      <div className="min-w-0 flex-1 basis-36 wrap-anywhere"><p className="text-sm font-semibold">
        {names.map(({name,term},i)=><span key={i} className="inline-block max-w-full">
          {name}{term && labels.room.term.replace('{term}',term)}{i+1<names.length && '、'}
        </span>)}
      </p>
      <p className="text-xs text-muted">{labels.party.stayGroupSize.replace('{count}',String(size))}
        {size>names.length && ' · '+labels.room.others.replace('{count}',String(size-names.length))}</p></div>
    </div>)}
    {inconsistent.size > 0 && <p role="alert" className="reg-callout reg-callout--warning">{labels.room.refresh}{retry && <button type="button" className="min-h-11 underline" onClick={retry}>{labels.retry}</button>}</p>}
    {navigation && targets.length > 1 && <details open={!rooms?.compact} className="reg-inset px-3.5 py-0.5">
      <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-primary">{labels.room.byPerson}</summary>
      {!!peers?.length && primary?.groupId && groups.has(primary.groupId) &&
        <p className="pb-2 text-xs text-muted">{labels.room.otherEntry}</p>}
      <ul className="divide-y divide-line border-t border-line">
        {targets.map(person => <li key={`${person.entryId}/${person.subjectId}`}>
          <button type="button" className="flex min-h-12 w-full cursor-pointer items-center gap-2 py-2.5 text-start hover:underline"
            onClick={() => {
              const area = document.getElementById(roomSectionId(person.entryId,person.subjectId));
              if (!area || !navigation.contains(area)) return;
              area.focus({preventScroll:true});
              area.scrollIntoView?.({block:'start'});
            }}>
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
