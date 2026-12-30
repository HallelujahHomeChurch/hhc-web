import {familyRequest,type AnnualScope} from './household';
import {validId,type Auth} from './annual';
import type {Person,Snapshot} from './participantChanges';
import type {Status} from './PassportFollowUp';
import type {RegistrationWindowMember} from '@hallelujahhomechurch/operations-client';

type Receipt=NonNullable<RegistrationWindowMember['receipt']>;
export type SharedOrder={dependentOnly?:boolean;stayPending:boolean;receipt:Receipt;participants:Person[]};
export type Peer=ReturnType<typeof peerClient>;

// Bind once to the original order and grant. No owner id, self credentials or
// delegation versions are substituted into a member request.
export function peerClient(auth:Auth,event:AnnualScope,scopeId:string,entryId:string,dependentOnly=false){
  function request<T>(task:string,values:Record<string,unknown>,signal:AbortSignal){
    return familyRequest<T>(auth,event,task,{...values,scopeId,entryId},signal);
  }
  function verify(receipt:Receipt){
    if(receipt?.entryId!==entryId||!validId(receipt.entryVersion)||receipt.mode!=='live')throw Error();
  }
  async function read(signal:AbortSignal){
    const view=await request<SharedOrder>('read',{},signal);
    verify(view.receipt);
    const {participants}=view;
    if(typeof view.stayPending!=='boolean'||!Array.isArray(participants)||!participants.length||participants.length>100||
      new Set(participants.map(p=>p.subjectId)).size!==participants.length||
      participants.some(p=>!validId(p.subjectId)||!validId(p.revision)||p.agentVersion))throw Error();
    // A whole-order response from an older server is not an authorization.
    if((view.dependentOnly===true)!==dependentOnly||dependentOnly&&participants.length!==1||participants.filter(p=>p.position===1).length!==(dependentOnly?0:1)||participants.some(p=>
      p.position===1?p.joint||!('kind' in p)||p.kind!=='self':p.joint!==true||!p.position||p.position<2))throw Error();
    return view;
  }
  type Subject=Pick<Person,'subjectId'|'joint'|'returned'|'awaitingPassport'>;
  async function person(member:Subject,signal:AbortSignal):Promise<Snapshot>{
    const {subjectId}=member;
    const {person,ticket}=await request<{person:Snapshot;ticket?:Status}>('person',{subjectId},signal);
    if(person.subjectId!==subjectId||!person.name?.trim()||person.canSave||
      (ticket&&(ticket.entryId!==entryId||ticket.travelVersion||ticket.canConfirmPassport||ticket.agentVersion||'passport' in ticket)))throw Error();
    if(!member.joint){
      if(person.kind!=='self'||ticket)throw Error();
      const status=person.passportStatus;
      if(status!==undefined&&!['missing','overdue','provided','unverified'].includes(status))throw Error();
      return {subjectId,name:person.name,kind:'self',passportStatus:
        member.awaitingPassport||member.returned?'missing':status};
    }
    if(person.kind!=='child'&&person.kind!=='elder')throw Error();
    return {...person,peerTicket:ticket};
  }
  async function people(subjects:Subject[],signal:AbortSignal){
    const rows:Snapshot[]=[];
    for(let i=0;i<subjects.length;i+=2){
      rows.push(...await Promise.all(subjects.slice(i,i+2).map(id=>person(id,signal))));
    }
    return rows;
  }
  return {scopeId,eventVersion:event.eventVersion,read,people,
    async change(body:{eventId:string;entryId:string;person:{subjectId:string}},signal:AbortSignal){
      if(body.entryId!==entryId||body.eventId!==event.eventId||'agentVersion' in body.person)throw Error();
      const result=await request<{receipt:Receipt;participantState?:string}>('change',{subjectId:body.person.subjectId,person:body.person},signal);
      verify(result.receipt);
      return result;
    },
    update(task:'basic'|'emergency'|'eventPassport',subjectId:string,data:unknown,signal:AbortSignal){
      return request<{saved:boolean}>(task,{subjectId,data},signal);
    },
    passport(subjectId:string,data:unknown,signal:AbortSignal){
      return request<Status>('passport',{subjectId,data},signal);
    },
  };
}
