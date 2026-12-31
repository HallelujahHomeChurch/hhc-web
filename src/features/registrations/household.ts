import {createRegistrationRefresh, registrationRefresh} from '@hallelujahhomechurch/operations-client';
import {DirectoryQueue} from './RegistrationControls';
import {useContext,useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {annualRequest} from './annualTransport';
import {validId,type Auth} from './annual';
import type {AnnualWindow} from './AnnualDates';

export const relationships=['spouse','father','mother','son','daughter','olderBrother','olderSister','youngerBrother','youngerSister','grandfather','grandmother','maternalGrandfather','maternalGrandmother','grandson','granddaughter','daughtersSon','daughtersDaughter'];

type JointScope={
  canJoint?:boolean; confirmationId?:string;
  dependents?:{position?:number;name:string;kind:'child'|'elder'}[];
};
export type FamilyInvite=JointScope & {
  dependentOnly?:boolean;joint?:boolean;upgrade?:boolean;linkId?:string;jointScopeId?:string;jointName?:string;
  scopeId:string; operationId?:string; direction:'received'|'sent'|'review';name:string;
  relationship:string; linkResult:'none'|'pending'|'existing'|'created'|'failed';
  state:'binding'|'pending'|'review'|'ready'|'active'|'expired'|'withdrawn'|'declined'|'revoked'|'incomplete'|'superseded';
  expiresAt:string;flightOptionId?:string;confirmed:boolean;memberCount?:number;scope?:string[];entries?:string[]
};
export type FamilyMatch={token:string;nickname:string;maskedEmail:string;linked?:boolean};
export type FamilyLink=JointScope & {canHelp?:boolean;linkId:string;displayName?:string};
export type FamilyData={requests?:FamilyLink[];revision?:string;items:FamilyInvite[];linked:FamilyLink[];registered:boolean;supported:boolean;open:boolean};
export function mayAppend(data?:FamilyData){
  // Shared access may be unavailable while the original receipt is still valid.
  return data?.registered===true && data.open===true && data.supported===true;
}
export type AnnualScope=Pick<AnnualWindow,'eventId'|'eventVersion'>;
export function familyRequest<T>(auth:Auth,scope:AnnualScope,task:string,fields:Record<string,unknown>,signal:AbortSignal){
  signal.throwIfAborted();
  if(document.hidden)throw Error();
  return annualRequest({action:'annual_household',command:{...fields,eventId:scope.eventId,eventVersion:scope.eventVersion,task}},auth,signal) as Promise<T>;
}
export function familyIssue(error:unknown):'invalid'|'access'|'late'|'conflict'|'unavailable'{
  switch((error as {status?:number}|null)?.status){
    case 400:return 'invalid';
    case 401:case 403:return 'access';
    case 410:return 'late';
    case 409:case 412:return 'conflict';
    default:return 'unavailable';
  }
}
export type FamilyAccess=ReturnType<typeof useHousehold>;
export function useHousehold(auth:Auth,row:AnnualWindow,resume:number,enabled:boolean){
  const {eventId,eventVersion}=row;
  const shared=useContext(DirectoryQueue);
  const queue=useMemo(()=>shared??createRegistrationRefresh(),[shared]);
  const scope=useMemo(()=>({eventId,eventVersion}),[eventId,eventVersion]);
  const [attempt,retry]=useState(0);
  const key=[eventId,eventVersion,row.receipt?.entryId,row.receipt?.entryVersion,resume,attempt,enabled].join('/');
  const [state,update]=useState<{key:string;auth:Auth;data?:FamilyData;checking?:boolean;issue?:ReturnType<typeof familyIssue>}>();
  const [decision,report]=useState<{entryId:string;position:number;state:'canceled'|'cancel_pending'|'unknown'}>();
  const [pending,setPending]=useState<string>();
  const [possibleMatch,review]=useState<string>();
  const [issue,mark]=useState<ReturnType<typeof familyIssue>>();
  const controller=useRef<AbortController|null>(null);
  const refresh=useCallback(()=>retry(v=>v+1),[]);
  useEffect(()=>{
    if(!enabled)return;
    const resource='household';
    let previous:FamilyData|undefined;
    let failures=0;
    async function poll(parent:AbortSignal){
      if(document.hidden)return;
      const next=new AbortController();
      const abort=()=>next.abort();
      parent.addEventListener('abort',abort,{once:true});
      const {signal}=next;
      const deadline=window.setTimeout(()=>next.abort(),12000);
      try{
        if(previous?.revision){
          const {revision}=await familyRequest<{revision:string}>(auth,scope,'progress',{},signal);
          signal.throwIfAborted();
          if(!revision||typeof revision!=='string')throw Error();
          if(revision===previous.revision)return;
          // Another device may have revoked access. Mask peers during the list read.
          update({key,auth,data:previous,checking:true});
        }
        const data=await familyRequest<FamilyData>(auth,scope,'list',{},signal);
        signal.throwIfAborted();
        if(!Array.isArray(data?.items)||!Array.isArray(data.linked)||data.requests?.some(l=>!validId(l.linkId))||data.items.some(p=>!validId(p.scopeId)||p.entries?.some(id=>!validId(id))))throw Error();
        previous=data;
        failures=0;
        update({key,auth,data});
      }catch(error){
        if(parent.aborted)return;
        const reason=familyIssue(error);
        const recheck=previous?.revision&&(reason==='access'||reason==='late');
        previous=undefined;
        failures++;
        update({key,auth,issue:reason});
        if(recheck) failures=0;
      }finally{
        window.clearTimeout(deadline);
        parent.removeEventListener('abort',abort);
        if(!parent.aborted&&!document.hidden){
          const watching=previous?.items.some(i=>['binding','pending','review','ready','active','incomplete'].includes(i.state));
          const delay=!previous&&!failures?0:failures?registrationRefresh.delay(failures):watching?registrationRefresh.pendingMs:registrationRefresh.stableMs;
          queue.schedule(resource,delay,poll);
        }
      }
    }
    // Directory owns foreground revalidation and advances resume after it succeeds.
    const suspend=()=>{if(document.hidden)queue.invalidate(resource);};
    if(!shared)document.addEventListener('visibilitychange',suspend);
    void queue.run(resource,poll);
    return ()=>{
      if(!shared)document.removeEventListener('visibilitychange',suspend);
      queue.invalidate(resource);
    };
  },[key,scope,enabled,auth,queue,shared]);
  useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[auth,key]);
  const data=enabled&&state?.auth===auth&&state.key===key&&!state.checking?state.data:undefined;
  async function act(task:string,fields:Record<string,unknown>){
    if(controller.current||document.hidden||!data)return false;
    const request=new AbortController();
    controller.current=request;
    setPending(key);
    mark(undefined);
    if(fields.scopeId===possibleMatch)review(undefined);
    let ok=false;
    try{
      const result=await familyRequest<{checkGuests?:boolean}>(auth,scope,task,fields,request.signal);
      if(!request.signal.aborted&&result?.checkGuests===true&&typeof fields.scopeId==='string'){
        review(fields.scopeId);
        return 'review' as const;
      }
      ok=!request.signal.aborted;
    }catch(error){if(!request.signal.aborted)mark(familyIssue(error));}
    finally{
      if(controller.current===request)controller.current=null;
      if(!request.signal.aborted){setPending(undefined);refresh();}
    }
    return ok;
  }
  return {scope,enabled,auth,data,retained:enabled&&state?.auth===auth?state.data:undefined,decision,report,possibleMatch,refresh,act,issue:issue??(state?.key===key?state.issue:undefined),unknown:issue==='unavailable',ack:()=>mark(undefined),
    pending:pending===key,failed:enabled&&state?.key===key&&!state.checking&&!data};
}
