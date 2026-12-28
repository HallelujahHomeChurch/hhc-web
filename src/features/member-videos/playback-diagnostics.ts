import type {LiveSummary, RenewalResult} from '@/lib/player-observability';

type Event='loadedmetadata'|'waiting'|'stalled'|'playing'|'pause'|'ratechange'|'seeking'|'seeked'|'timeupdate'|'visibility'|'renew'|'exchange-start'|'exchange-end'|'accepted'|'expired'|'denied'|'error';
type Sample={event:Event;elapsedMs:number;visibility:DocumentVisibilityState;generation:number;expiresInSeconds?:number;currentTime?:number;rate?:number;paused?:boolean;readyState?:number;buffered?:number[][]};
declare global {interface Window {hhcPlaybackDiagnostics?:{events:Sample[]}}}
// Opt-in, in-memory diagnostics only; never collect URLs, identities or credentials.
export function createPlaybackDiagnostics(){
 let enabled=false;
 try{enabled=typeof window!=='undefined'&&sessionStorage.getItem('hhc.playbackDiagnostics')==='1';}catch{}
 const samples:Sample[]=[];let lastProgress=-Infinity;
 if(enabled)window.hhcPlaybackDiagnostics={events:samples};
 return (event:Event,media:HTMLMediaElement|null,generation:number,expiresInSeconds?:number)=>{
  if(!enabled)return;
  try{
  const now=performance.now();if(event==='timeupdate'){if(now-lastProgress<30000)return;lastProgress=now;}
  const value:Sample={event,elapsedMs:Math.round(now),visibility:document.visibilityState,generation};
  if(expiresInSeconds!==undefined&&Number.isFinite(expiresInSeconds))value.expiresInSeconds=Math.max(0,Math.min(3600,expiresInSeconds));
  if(media){
   if(Number.isFinite(media.currentTime))value.currentTime=Math.max(0,Math.min(604800,media.currentTime));
   if(Number.isFinite(media.playbackRate))value.rate=Math.max(0,Math.min(16,media.playbackRate));
   value.paused=media.paused;value.readyState=media.readyState;value.buffered=[];
   const ranges=media.buffered;for(let i=0;i<Math.min(4,ranges.length);i++)value.buffered.push([ranges.start(i),ranges.end(i)]);
  }
  samples.push(value);if(samples.length>256)samples.shift();
  }catch{/* Diagnostics never interrupt playback or authorization cleanup. */}
 };
}

// Aggregate native media events for both HLS paths. The optional local event
// buffer is independent and never passed to the summary reporter.
export function createLiveDiagnostics(report:(summary:LiveSummary)=>void){
 let stalls=0,waitMs=0,recoveryMs:number|null=null,renewal:RenewalResult='none';
 let waitingSince:number|null=null,playing:HTMLMediaElement|null=null;
 let dirty=false;
 const flush=()=>{
  if(!dirty)return;
  dirty=false;
  report({stalls,waitingSeconds:waitMs/1000,recoveryMs,renewal});
 };
 const finish=(recovered:boolean)=>{
  if(waitingSince===null)return;
  const elapsed=Math.max(0,Math.round(performance.now()-waitingSince));
  waitingSince=null;waitMs=Math.min(86400000,waitMs+elapsed);dirty=true;
  if(recovered){recoveryMs=Math.min(3600000,elapsed);flush();}
 };
 const reset=()=>{finish(false);playing=null;};
 return {
  renewal:(result:RenewalResult)=>{
   const previous=renewal;
   renewal=result;dirty=true;
   if(result==='denied'||result==='expired')reset();
   if(result!==previous&&(result!=='accepted'||previous!=='none'))flush();
  },
  attach:(root:HTMLElement,owner:()=>HTMLMediaElement|null)=>{
   const local=createPlaybackDiagnostics();
   const events=['waiting','stalled','playing','pause','seeking','seeked','ended','emptied','error'] as const;
   const observe=(event:globalThis.Event)=>{
    const media=owner();
    if(!media||event.target!==media)return;
    if(playing!==media)reset();
    const name=event.type;
    if(name!=='ended'&&name!=='emptied')local(name as Event,media,0);
    if(document.hidden||media.paused||media.seeking||media.ended){reset();return;}
    if(name==='playing'){finish(true);playing=media;return;}
    if(name!=='waiting'&&name!=='stalled'){reset();return;}
    // Network stalls can occur with a full buffer. Exclude startup and seek
    // buffering until the foreground owner has actually played.
    if(!playing||waitingSince!==null||media.readyState>=3)return;
    waitingSince=performance.now();stalls=Math.min(1000,stalls+1);
   };
   const hide=()=>{reset();flush();};
   const visibility=()=>{if(document.hidden)hide();};
   for(const name of events)root.addEventListener(name,observe,true);
   document.addEventListener('visibilitychange',visibility);
   window.addEventListener('pagehide',hide);
   return ()=>{
    for(const name of events)root.removeEventListener(name,observe,true);
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',hide);
    hide();
   };
  }
 };
}
