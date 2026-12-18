'use client';

import {useEffect,useState} from 'react';
import type {RecordingWatchView,MemberLiveRecording} from '@hallelujahhomechurch/hhc-web-client';
import {HhcWebApiError} from '@hallelujahhomechurch/hhc-web-client';
import type {createMemberVideoApi} from './api';
import {broadcastPollDelay} from './broadcast';

const watchTimeoutMs=15000;
export function useBroadcastWatch(api:ReturnType<typeof createMemberVideoApi>,id:string|undefined,retry:number) {
 const [watch,setWatch]=useState<RecordingWatchView|null>(null);
 const [lastLive,setLastLive]=useState<MemberLiveRecording|null>(null);
 const [error,setError]=useState(false);
 const [denied,setDenied]=useState(false);
 useEffect(()=>{
  if(!id)return;
  let disposed=false,timer=0,inFlight=false,failures=0,view='waiting';
  let request:AbortController|undefined;
  const load=async()=>{
   if(inFlight||disposed)return;
   window.clearTimeout(timer);inFlight=true;
   const attempt=request=new AbortController();
   const deadline=Date.now()+watchTimeoutMs;
   const timeout=window.setTimeout(()=>attempt.abort(),watchTimeoutMs);
   // Token resolution can outlive cancellation. Release this poll even if
   // the transport never settles, and only accept the winning response.
   const cancelled=new Promise<never>((_,reject)=>{
    attempt.signal.addEventListener('abort',()=>reject(attempt.signal.reason),{once:true});
   });
   try{
    const result=await Promise.race([api.watch(id,attempt.signal),cancelled]);
    if(disposed)return;
    if(Date.now()>=deadline)attempt.abort();
    attempt.signal.throwIfAborted();
    setWatch(result);if(result.live)setLastLive(result.live);
    view=result.view;failures=0;setError(false);setDenied(false);
   }catch(error){
    if(disposed)return;
    failures++;setError(true);
    if(error instanceof HhcWebApiError&&[401,403,404,410].includes(error.status)){
     setWatch(null);setLastLive(null);setDenied(true);
    }
   }finally{
    window.clearTimeout(timeout);inFlight=false;
    if(!disposed){
     const base=broadcastPollDelay(view,document.hidden,failures);
     timer=window.setTimeout(()=>void load(),failures?Math.min(60000,base*(.9+Math.random()*.2)):base);
    }
   }
  };
  const foreground=()=>{if(!document.hidden)void load();};
  void load();document.addEventListener('visibilitychange',foreground);window.addEventListener('online',foreground);
  return()=>{disposed=true;request?.abort();window.clearTimeout(timer);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('online',foreground);};
 },[api,id,retry]);
 return {watch,lastLive,error,denied,playbackEnded:denied||watch?.view==='expired'||watch?.view==='cancelled'};
}
