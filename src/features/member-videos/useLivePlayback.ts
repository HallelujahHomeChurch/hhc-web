'use client';

import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {HhcWebApiError, type MemberLivePlayback} from '@hallelujahhomechurch/hhc-web-client';
import type {createMemberVideoApi} from './api';
import type {RenewalResult} from '@/lib/player-observability';
import type {PlayerBookmark} from './live-player';

type LiveApi=Pick<ReturnType<typeof createMemberVideoApi>,'liveGrant'|'exchangeLive'|'clearLive'>;
type Playback={grant:MemberLivePlayback;url:string;requestNumber:number;mount:number;resumePlaying:boolean;deferResume:boolean};

const attemptLimit=15000,retryBase=5000,jitterLimit=500;
// Eight retries span at least 185s even for immediate 503s. Preparation
// conflicts retain their own shorter budget.
const transientRetries=8,preparationRetries=5;
const retryDelay=(failures:number)=>Math.min(30000,retryBase*2**Math.min(failures,3));

// Abort the actual DELETE before releasing the serialized cookie queue. An
// expired session must not block every exchange after a tab returns online.
async function clearExpiredCookie(api:LiveApi,url:string){
 const cleanup=new AbortController();
 let timer=0;
 const deadline=new Promise<void>(resolve=>{
  timer=window.setTimeout(()=>{cleanup.abort();resolve();},5000);
 });
 try{await Promise.race([api.clearLive(url,cleanup.signal),deadline]);}
 finally{window.clearTimeout(timer);}
}

// Divide a short renewal window between two attempts and one backoff when possible.
function renewalBudget(remaining:number,failures:number){
 const pair=remaining-retryDelay(failures)-jitterLimit;
 return Math.min(attemptLimit,pair>=2000?Math.floor(pair/2):remaining);
}

export function useLivePlayback(api:LiveApi,recordingId:string,captureId:string,awaitingMedia=false,onStop?:()=>void,onRenewal?:(result:RenewalResult)=>void,shouldRemount?:(trigger:'wake'|'renewal'|'verification')=>boolean){
 const currentApi = useRef(api);
 useLayoutEffect(() => { currentApi.current = api; }, [api]);
 const [playback,setPlayback]=useState<Playback|null>(null),[pending,setPending]=useState(false),[error,setError]=useState(false),[closed,setClosed]=useState(false),[expired,setExpired]=useState(false);
 const [exhausted,setExhausted]=useState(false);
 const bookmark=useRef<PlayerBookmark|undefined>(undefined),scope=useRef<string|null>(null);
 const [stopped,setStopped]=useState(false);
 const stopPlayback=useRef(onStop);
 const remount=useRef(shouldRemount);
 useLayoutEffect(()=>{remount.current=shouldRemount;},[shouldRemount]);
 const report=useRef(onRenewal);
 useLayoutEffect(()=>{report.current=onRenewal;},[onRenewal]);
 useEffect(()=>{stopPlayback.current=onStop;},[onStop]);
 const readiness=useRef(awaitingMedia);
 useEffect(()=>{readiness.current=awaitingMedia;},[awaitingMedia]);
 const cookieOperations=useRef(Promise.resolve()),activePlayback=useRef<Playback|null>(null);
 const runner=useRef<()=>Promise<boolean|undefined>>(async()=>false);
 const requests=useRef(0),freshRunner=useRef<()=>Promise<boolean|undefined>>(async()=>false);
 const verification=useRef(Infinity);
 const [verificationRequired,setVerificationRequired]=useState<{revision?:number;requestNumber:number}>();
 const revalidate=useCallback((revision?:number)=>{
  if(revision===undefined){
   // A live projection can clear the watch revision but cannot release
   // the old player while a fresh grant is still outstanding.
   setVerificationRequired(previous=>previous&&{...previous,revision});
   return;
  }
  const requestNumber=requests.current+1;
  verification.current=requestNumber;
  setVerificationRequired({revision,requestNumber});
  void freshRunner.current();
 },[]);
 const remember=useCallback((value:PlayerBookmark)=>{if(activePlayback.current)bookmark.current=value;},[]);
 const start=useCallback(()=>runner.current(),[]);
 useEffect(()=>{
  const controller=new AbortController();let active:Playback|null=null,terminal=false,expiry=0,hardEnd=Infinity,renewAt=0,failures=0,preparations=0;
  let renewTimer=0,expiryTimer=0,limitTimer=0,inFlight:AbortController|undefined;
  let serverLimit=Infinity,manualOnly=false;
  const clearCookie=(url:string)=>{
   cookieOperations.current=cookieOperations.current.then(()=>{
    // An expiry during exchange must not delete the renewed same-scope cookie.
    if(activePlayback.current?.url!==url)return clearExpiredCookie(currentApi.current,url);
   }).catch(()=>{});
  };
  const clear=()=>{
   if(!active)return;
   // Ignore pause/unmount bookmarks produced by this forced stop.
   const url=active.url;if(activePlayback.current===active)activePlayback.current=null;
   stopPlayback.current?.();active=null;setPlayback(null);
   clearCookie(url);
  };
  const stop=(isExpired=false)=>{
   if(terminal)return;
   if(expiry)report.current?.(isExpired?'expired':'denied');
   setExpired(isExpired);terminal=true;inFlight?.abort();clear();window.clearTimeout(renewTimer);window.clearTimeout(expiryTimer);window.clearTimeout(limitTimer);setClosed(true);setError(true);
  };
  const enforceLimit=()=>{
   const remaining=hardEnd-Date.now();
   if(remaining<=0){stop(true);return;}
   // Replay deadlines can outlive the grant, including between retries.
   limitTimer=window.setTimeout(enforceLimit,Math.min(remaining,2147483647));
  };
  const expire=()=>{
   if(!active)return;
   // Expiry ends media access, but a pending retry can request a fresh grant.
   inFlight?.abort();clear();
   setStopped(true);setError(true);setExhausted(!renewTimer&&!inFlight);report.current?.('expired');
  };
  const run=async():Promise<boolean|undefined>=>{
   if(terminal||controller.signal.aborted)return;
   if(Date.now()>=hardEnd){stop(true);return;}
   if(expiry&&Date.now()>=expiry)expire();
   setPending(true);setExhausted(false);window.clearTimeout(renewTimer);renewTimer=0;
   const requestedAt=Date.now(),requestNumber=++requests.current;
   const request=new AbortController();inFlight=request;
   const abortRequest=()=>request.abort();
   controller.signal.addEventListener('abort',abortRequest,{once:true});
   const previous=active;
   const budget=previous?renewalBudget(expiry-requestedAt,failures):attemptLimit;
   const deadlineAt=Math.min(requestedAt+budget,hardEnd);
   const deadline=window.setTimeout(abortRequest,Math.max(0,deadlineAt-requestedAt));
   // Token acquisition and a queued cookie operation need not observe AbortSignal.
   const cancelled=new Promise<never>((_,reject)=>{
    request.signal.addEventListener('abort',()=>reject(request.signal.reason),{once:true});
   });
   const checkDeadline=()=>{
    // Timers may have been suspended while the page was hidden.
    if(Date.now()>=deadlineAt||Date.now()>=hardEnd)request.abort();
    request.signal.throwIfAborted();
   };
   scope.current??=crypto.randomUUID();
   try{
    const grant=await Promise.race([currentApi.current.liveGrant(recordingId,captureId,scope.current,request.signal),cancelled]);
    if(controller.signal.aborted)return;
    checkDeadline();
    const server=Date.parse(grant.serverNow),issued=Date.parse(grant.issuedAt),ends=Date.parse(grant.expiresAt);
    const ttl=ends-issued,remaining=ends-server;
    const limit=Math.min(serverLimit,Date.parse(grant.captureExpiresAt),grant.replayUntil==null?Infinity:Date.parse(grant.replayUntil));
    if(grant.recordingId!==recordingId||grant.captureId!==captureId||grant.playbackScopeId!==scope.current||!Number.isFinite(ttl)||issued>server||ttl<=0||ttl>300000||!Number.isFinite(remaining)||remaining<=0||remaining>300000||!Number.isFinite(limit)||ends>limit||['failed','expired','aborted'].includes(grant.liveState)){
     stop(grant.liveState==='expired');return;
    }
    // Anchor server deltas before the request: network time never extends authorization.
    serverLimit=limit;
    // The signed media token truncates its deadline to seconds. A replay
    // cutoff in that same second cannot yield a later valid token.
    const lastToken=ends===Math.floor(limit/1000)*1000;
    hardEnd=Math.min(hardEnd,requestedAt+(lastToken?ends:limit)-server);
    if(Date.now()>=hardEnd){stop(true);return;}
    // A shortened replay window is binding even when cookie exchange fails.
    window.clearTimeout(limitTimer);enforceLimit();
    const nextExpiry=Math.min(hardEnd,requestedAt+remaining);
    if(Date.now()>=nextExpiry){throw new Error('Live grant expired before exchange');}
    const exchange=cookieOperations.current.then(async()=>{
     if(controller.signal.aborted)return;
     checkDeadline();
     const url=await currentApi.current.exchangeLive(grant,request.signal);
     try{checkDeadline();}catch(cause){
      // The previous same-scope cookie remains in use or already has cleanup queued.
      if(previous?.url!==url)clearCookie(url);
      throw cause;
     }
     if((active&&url!==active.url)||Date.now()>=nextExpiry){stop();clearCookie(url);return;}
     if(expiry)report.current?.('accepted');
     manualOnly=false;
     setStopped(false);
     // The watch check unmounted the player, so restore the last bookmark
     // even when the prior cookie was still valid. Ordinary renewals keep it mounted.
     const verified=requestNumber>=verification.current;
     if(verified)verification.current=Infinity;
     const replace=active&&remount.current?.(verified?'verification':'renewal');
     const mount=replace?requestNumber:active?.mount??requestNumber;
     const resumePlaying=(!active||replace)?bookmark.current?.paused===false:active.resumePlaying;
     // Mounting a paused DVR session while hidden can reset its restored seek to zero.
     const deferResume=!!bookmark.current&&document.hidden&&(!active||!!replace||active.deferResume);
     active={grant,url,requestNumber,mount,resumePlaying,deferResume};
     activePlayback.current=active;expiry=nextExpiry;failures=0;preparations=0;
     const windowMs=expiry-requestedAt;
     const lead=Math.min(windowMs/2,60000,Math.max(attemptLimit*2+retryBase+jitterLimit,windowMs*.2));
     renewAt=expiry<hardEnd?expiry-lead:Infinity;
     setPlayback(active);setError(false);
     window.clearTimeout(expiryTimer);
     expiryTimer=window.setTimeout(()=>Date.now()>=hardEnd?stop(true):expire(),Math.max(0,expiry-Date.now()));
     if(expiry<hardEnd)renewTimer=window.setTimeout(()=>void sharedRun(),Math.max(1000,renewAt-Date.now()));
     return true;
    });
    cookieOperations.current=exchange.then(()=>{},()=>{});
    return await Promise.race([exchange,cancelled]);
   }catch(cause){
    if(controller.signal.aborted||terminal)return;
    const status=cause instanceof HhcWebApiError?cause.status:undefined;
    if(status&&[401,403,404,410].includes(status)){stop();return;}
    if(Date.now()>=hardEnd){stop(true);return;}
    if(previous&&Date.now()>=expiry)expire();
    const preparing=!previous&&readiness.current&&cause instanceof HhcWebApiError&&status===409&&cause.code==='capture_conflict';
    if(expiry)report.current?.(request.signal.aborted?'timeout':status===409?'conflict':'transient');
    setError(!preparing);
    const attempt=preparing?preparations++:failures++;
    const delay=retryDelay(attempt)+1+Math.floor(Math.random()*jitterLimit);
    const retryable=preparing||!status||status>=500||status===408||status===429;
    manualOnly=!retryable;
    if(retryable&&attempt<(preparing?preparationRetries:transientRetries)&&Date.now()+delay<hardEnd){
     renewAt=Date.now()+delay;
     renewTimer=window.setTimeout(()=>void sharedRun(),delay);
    }
    else setExhausted(true);
   }finally{
    inFlight=undefined;window.clearTimeout(deadline);controller.signal.removeEventListener('abort',abortRequest);
    if(!controller.signal.aborted)setPending(false);
   }
  };
  // Unlock, network recovery and scheduled renewal may request the same grant.
  let outstanding:ReturnType<typeof run>|undefined,startedPreparing=false;
  const sharedRun=()=>{
   if(!outstanding){
    startedPreparing=readiness.current&&!active;
    outstanding=run().finally(()=>{outstanding=undefined;});
   }
   return outstanding;
  };
  // When readiness changes during preparation, the earlier 409 cannot
  // settle the new entry. Reuse success and serialize one fresh attempt.
  runner.current=()=>outstanding&&startedPreparing&&!readiness.current&&!active
   ?outstanding.then(ok=>ok||sharedRun()):sharedRun();
  // A watch revision requires a request issued after that revision was observed.
  freshRunner.current=()=>outstanding?outstanding.then(sharedRun):sharedRun();
  const wake=()=>{
   if(!scope.current||document.visibilityState==='hidden')return;
   if(Date.now()>=hardEnd){stop(true);return;}
   if(active&&Date.now()>=expiry){
    expire();
    if(!manualOnly&&(!renewTimer||Date.now()>=renewAt))void freshRunner.current();
    return;
   }
   if(active?.deferResume&&!document.hidden){
    active={...active,deferResume:false};
    activePlayback.current=active;setPlayback(active);
   }
   // A fatal media error may predate the first renewal. Wake it early once,
   // without letting repeated events jump a failed grant's backoff.
   const repair=active&&failures===0&&remount.current?.('wake');
   if(!manualOnly&&(repair||!renewTimer&&!active||Date.now()>=renewAt))void sharedRun();
  };
  document.addEventListener('visibilitychange',wake);window.addEventListener('pageshow',wake);window.addEventListener('online',wake);
  return()=>{
   controller.abort();window.clearTimeout(renewTimer);window.clearTimeout(expiryTimer);window.clearTimeout(limitTimer);
   document.removeEventListener('visibilitychange',wake);window.removeEventListener('pageshow',wake);window.removeEventListener('online',wake);
   if(active){stopPlayback.current?.();const url=active.url;if(activePlayback.current===active)activePlayback.current=null;active=null;clearCookie(url);}
  };
 },[recordingId,captureId]);
 return {playback,pending,error,closed,expired,stopped,exhausted,bookmark,remember,start,revalidate,verificationRequired};
}
