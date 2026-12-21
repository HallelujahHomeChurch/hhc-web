import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {annualRequest} from './annualTransport';
import {validId,type Auth} from './annual';
import type {AnnualWindow} from './AnnualDates';

export type FamilyInvite={
  scopeId:string; operationId?:string; direction:'received'|'sent'|'review';name:string;
  relationship:string; linkResult:'none'|'pending'|'existing'|'created'|'failed';
  state:'pending'|'review'|'ready'|'active'|'expired'|'withdrawn'|'declined'|'revoked'|'incomplete'|'superseded';
  expiresAt:string;flightOptionId?:string;confirmed:boolean;memberCount?:number;scope?:string[];entries?:string[]
};
export type FamilyMatch={token:string;nickname:string;maskedEmail:string;linked?:boolean};
export type FamilyData={items:FamilyInvite[];linked:{linkId:string;displayName?:string}[];registered:boolean;supported:boolean;open:boolean};
export function mayAppend(data?:FamilyData){
  return !!data?.registered && data.open && !data.items.some(i=>i.state==='incomplete');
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
  const scope=useMemo(()=>({eventId,eventVersion}),[eventId,eventVersion]);
  const [attempt,retry]=useState(0);
  const key=[eventId,eventVersion,row.receipt?.entryId,row.receipt?.entryVersion,resume,attempt,enabled].join('/');
  const [state,update]=useState<{key:string;data?:FamilyData;issue?:ReturnType<typeof familyIssue>}>();
  const [decision,report]=useState<{entryId:string;position:number;state:'canceled'|'cancel_pending'|'unknown'}>();
  const [pending,setPending]=useState<string>();
  const [possibleMatch,review]=useState<string>();
  const [issue,mark]=useState<ReturnType<typeof familyIssue>>();
  const [selected,setSelected]=useState<{key:string;item:FamilyInvite}>();
  const select=(item?:FamilyInvite)=>setSelected(item&&{key,item});
  const [uncertain,setUncertain]=useState(false);
  const controller=useRef<AbortController|null>(null);
  const refresh=useCallback(()=>retry(v=>v+1),[]);
  useEffect(()=>{
    if(!enabled)return;
    const task=new AbortController();
    const {signal}=task;
    familyRequest<FamilyData>(auth,scope,'list',{},signal).then(data=>{
      if(!Array.isArray(data?.items)||!Array.isArray(data.linked)||data.items.some(p=>!validId(p.scopeId)||p.entries?.some(id=>!validId(id))))throw Error();
      if(!signal.aborted)update({key,data});
    }).catch(error=>{if(!signal.aborted)update({key,issue:familyIssue(error)});});
    return ()=>task.abort();
  },[key,scope,enabled,auth,row]);
  useEffect(()=>()=>{controller.current?.abort();controller.current=null;},[key]);
  const data=enabled&&state?.key===key?state.data:undefined;
  async function act(task:string,fields:Record<string,unknown>){
    if(controller.current||document.hidden)return false;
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
  const chosen=selected?.key===key?data?.items.find(i=>sameInvite(selected.item,i)):undefined;
  const confirmAgain=!!selected&&!chosen&&!data?.registered;

  return {scope,enabled,auth,data,retained:enabled?state?.data:undefined,decision,report,possibleMatch,refresh,act,chosen,select,issue:issue??(state?.key===key?state.issue:undefined),unknown:issue==='unavailable',ack:()=>mark(undefined),
    confirmAgain,uncertain,setUncertain,pending:pending===key,failed:enabled&&state?.key===key&&!data};
}

export function sameInvite(a:FamilyInvite,b:FamilyInvite){
  return b.direction==='received'&&b.state==='pending'&&a.scopeId===b.scopeId&&
    a.relationship===b.relationship&&a.linkResult===b.linkResult&&a.expiresAt===b.expiresAt&&
    a.memberCount===b.memberCount&&a.name===b.name&&a.flightOptionId===b.flightOptionId;
}
