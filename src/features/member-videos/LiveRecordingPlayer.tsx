'use client';

import {createPortal} from 'react-dom';
import {useCallback,useLayoutEffect, useEffect, useEffectEvent, useRef, useState,type ReactNode,type ComponentProps} from 'react';
import type {MemberLiveRecording} from '@hallelujahhomechurch/hhc-web-client';
import type {createMemberVideoApi} from './api';
import {createLiveSummaryReporter} from '@/lib/player-observability';
import {createLiveDiagnostics} from './playback-diagnostics';
import {LiveChat} from './LiveChat';
import {VideoInteractions} from './VideoInteractions';
import {usePlaybackProgress} from './usePlaybackProgress';
import {usePlaybackTelemetry} from './usePlaybackTelemetry';
import zoneStyles from './MemberVideoZone.module.css';
import {HlsPlayer,type PlayerLabels} from './HlsPlayer';
import {useLivePlayback} from './useLivePlayback';
import {type PlayerBookmark} from './live-player';
import {LoaderCircle} from 'lucide-react';

import {useLiveRecordingCover,LiveCoverSurface} from './RecordingCover';

export type LiveLabels={reconnecting:string;stopped:string;starting:string;live:string;recovering:string;interrupted:string;ending:string;ended:string;failed:string;expired:string;aborted:string;backToLive:string;replayUntil:string;watchRecording:string;liveNow?:string;waitingSignal?:string};
export const englishLiveLabels:LiveLabels={reconnecting:'Reconnecting',stopped:'Playback stopped',liveNow:'Live',starting:'Preparing live video',live:'Live · estimated delay {delay}',recovering:'Live delayed, catching up',interrupted:'Live connection interrupted',ending:'Finishing live video; you can keep watching',ended:'Live ended; you can keep watching',failed:'Live video is unavailable',expired:'Live replay has expired',aborted:'Live video has stopped',backToLive:'Back to live',replayUntil:'Replay available until {time}',watchRecording:'Continue with the published recording'};

export function liveViewerLabel(state:MemberLiveRecording['liveState'],labels:LiveLabels){return state==='live'||state==='recovering'?labels.liveNow??labels.live:labels[state];}

// A producer state alone cannot distinguish an old projection from an
// advancing backlog. Compare two verified publication samples, never DVR time.
function CatchUpStatus({progress,label}:{progress:MemberLiveRecording['progress'];label:string}){
 const {lastSequence,mediaEndSeconds,lastAdvancedAt}=progress;
 const previous=useRef({lastSequence,mediaEndSeconds,lastAdvancedAt});
 const [catchingUp,setCatchingUp]=useState(false);
 useEffect(()=>{
  const before=previous.current;
  previous.current={lastSequence,mediaEndSeconds,lastAdvancedAt};
  const elapsed=Date.parse(lastAdvancedAt??'')-Date.parse(before.lastAdvancedAt??'');
  const advancing=lastSequence>before.lastSequence&&elapsed>0&&
   (mediaEndSeconds-before.mediaEndSeconds)*1000>elapsed;
  setCatchingUp(advancing);
  if(!advancing)return;
  const timer=window.setTimeout(()=>setCatchingUp(false),30000);
  return ()=>window.clearTimeout(timer);
 },[lastAdvancedAt,lastSequence,mediaEndSeconds]);
 return catchingUp?<p role="status">{label}</p>:null;
}

type Props=Pick<ComponentProps<typeof HlsPlayer>, 'mini' | 'onMinimizeMove'>&{archived?:boolean;verifyRevision?:number;surfaceOnly?:boolean;onMinimize?:()=>void;channelName?:string;recommendations?:ReactNode;mediaOriginSeconds?:number|null;api:ReturnType<typeof createMemberVideoApi>;recording:MemberLiveRecording;labels:PlayerLabels&{retry:string;playError:string;loading:string;description:string};liveLabels:LiveLabels;locale:string;onVod?:(bookmark:PlayerBookmark|undefined)=>Promise<boolean>};
export function LiveRecordingPlayer({api,recording,labels,liveLabels,locale,onVod,channelName,recommendations,archived=false,surfaceOnly,verifyRevision,onMinimize,mini,onMinimizeMove,mediaOriginSeconds:projectionOrigin=0}:Props){
 const [viewerCount,setViewerCount]=useState<number|null>(null);
 const [origin,setOrigin]=useState({recordingId:recording.id,captureId:recording.captureId,seconds:projectionOrigin??0});
 const sameCapture=origin.recordingId===recording.id&&origin.captureId===recording.captureId;
 const mediaOriginSeconds=projectionOrigin??(sameCapture?origin.seconds:0);
 // Pending End projections omit the origin; the mounted capture keeps its coordinates.
 if(!sameCapture||origin.seconds!==mediaOriginSeconds)setOrigin({recordingId:recording.id,captureId:recording.captureId,seconds:mediaOriginSeconds});
 const awaitingMedia=recording.progress.lastSequence<2;
 const playerSection=useRef<HTMLDivElement>(null);
 const video=useRef<HTMLVideoElement>(null),media=useRef<HTMLMediaElement>(null),pause=useRef<(()=>void)|null>(null);
 const audioPreferences=useRef<{muted:boolean;volume:number}|null>(null);
 const [mediaError,setMediaError]=useState(false),[switching,setSwitching]=useState(false),[vodError,setVodError]=useState(false);
 const [waitForEnd,setWaitForEnd]=useState<number|null>(null);
 // A failed rebuild stays manual. Waiting for the live edge is handled
 // separately so a routine renewal cannot replay the same exhausted tail.
 const repair=useRef<'pending'|'requested'|'spent'|null>(null);
 const recoveryProgress=useRef<{since:number;at:number;time:number}|null>(null);
 const shouldRemount=useCallback((trigger:'wake'|'renewal'|'verification')=>{
  if(trigger==='wake')return repair.current==='pending';
  if(trigger!=='verification'&&repair.current!=='requested'&&repair.current!=='pending')return false;
  if(repair.current!==null)repair.current='spent';
  recoveryProgress.current=null;
  setMediaError(false);setWaitForEnd(null);
  return true;
 },[]);
 const stopPlayback=useCallback(()=>{
  // Expiry unloads the failed instance. Its replacement still needs to
  // demonstrate progress before another automatic repair is allowed.
  if(repair.current!==null)repair.current='spent';
  recoveryProgress.current=null;
  setMediaError(false);setWaitForEnd(null);
  if(pause.current){pause.current();return;}
  media.current?.pause();if(video.current!==media.current)video.current?.pause();
 },[]);
 const [diagnostics]=useState(()=>createLiveDiagnostics(createLiveSummaryReporter()));
 useEffect(()=>{
  if(playerSection.current)return diagnostics.attach(playerSection.current,()=>media.current);
 },[diagnostics]);
 const session=useLivePlayback(api,recording.id,recording.captureId,awaitingMedia,stopPlayback,diagnostics.renewal,shouldRemount);
 const {remember,start:prepareLive,playback:livePlayback}=session;
 const grant=session.playback?.grant;
 const {revalidate,verificationRequired}=session;
 const authorityReady=(verifyRevision===undefined||verificationRequired?.revision===verifyRevision)&&
  (!verificationRequired||Boolean(livePlayback&&livePlayback.requestNumber>=verificationRequired.requestNumber));
 useEffect(()=>{revalidate?.(verifyRevision);},[verifyRevision,revalidate]);
 const onBookmark=useCallback((bookmark:PlayerBookmark)=>{remember({...bookmark,mediaOriginSeconds});},[remember,mediaOriginSeconds]);
 const state=grant&&['ending','ended'].includes(grant.liveState)?grant.liveState:recording.liveState;
 const playable=!session.closed&&!['failed','expired','aborted'].includes(state);
 const poster=useLiveRecordingCover(api,recording,playable);
 const prepareProgress=usePlaybackProgress(api,recording.id,`live:${recording.captureId}`,playerSection,media,Boolean(surfaceOnly&&playable));
 useEffect(()=>{if(surfaceOnly&&playable&&!awaitingMedia)void prepareProgress('resume');},[surfaceOnly,playable,awaitingMedia,recording.id,recording.captureId,prepareProgress]);
 // Entry follows readiness changes. The session owns bounded recovery
 // across expiry so an unload cannot start a second retry loop.
 const prepareEntry=useEffectEvent(()=>{if(!livePlayback)void prepareLive();});
 useEffect(()=>{if(playable)prepareEntry();},[recording.id,recording.captureId,playable,awaitingMedia]);
 const verifiedEnd=Math.max(0,Math.max(recording.progress.mediaEndSeconds,grant?.progress.mediaEndSeconds??0)-mediaOriginSeconds);
 const rebuild=useCallback(()=>{
  repair.current='requested';
  return prepareLive();
 },[prepareLive]);
 const onError=useCallback((bookmark?:PlayerBookmark,reason?:'foreground-return'|'foreground-rebuild')=>{
  // Native video fullscreen cannot show DOM controls from the container.
  const native=video.current as (HTMLVideoElement&{webkitDisplayingFullscreen?:boolean;webkitExitFullscreen?:()=>void})|null;
  if(native?.webkitDisplayingFullscreen){
   try{native.webkitExitFullscreen?.();}catch{/* Keep the inline retry available on exit. */}
  }
  if(bookmark)remember({...bookmark,mediaOriginSeconds});
  const atEnd=bookmark&&verifiedEnd>0&&bookmark.time>=verifiedEnd-.1&&(state==='ending'||state==='ended');
  if(reason==='foreground-rebuild'||atEnd)repair.current='spent';
  else if(!reason&&repair.current===null)repair.current='pending';
  setMediaError(true);
  if(reason!=='foreground-return'||!playable||repair.current==='spent')return;
  if(bookmark&&!bookmark.paused&&bookmark.time>=verifiedEnd-.1&&(state==='live'||state==='recovering')){
   setWaitForEnd(verifiedEnd);return;
  }
  void rebuild();
 },[remember,mediaOriginSeconds,playable,verifiedEnd,state,rebuild]);
 useEffect(()=>{
  if(waitForEnd===null||!playable)return;
  let resumed=false;
  const resume=()=>{
   if(resumed||document.hidden||!(verifiedEnd>waitForEnd||state==='ending'||state==='ended'))return;
   resumed=true;setWaitForEnd(null);void rebuild();
  };
  resume();document.addEventListener('visibilitychange',resume);
  return()=>document.removeEventListener('visibilitychange',resume);
 },[waitForEnd,playable,verifiedEnd,state,rebuild]);
 usePlaybackTelemetry(api,recording.id,media,Boolean(session.playback&&playable));
 const continueVod=async()=>{if(!onVod||switching)return;setSwitching(true);setVodError(false);try{setVodError(!await onVod(session.bookmark.current));}catch{setVodError(true);}finally{setSwitching(false);}};
 const retry=()=>{
  if(!authorityReady)return prepareLive();
  setWaitForEnd(null);return mediaError?rebuild():prepareLive();
 };
 const mounted=Boolean(livePlayback&&!livePlayback.deferResume&&playable&&authorityReady);
 // Fullscreen and the shared viewport fallback hide (or inert) siblings.
 // Render the notice inside the player while its video is mounted.
 const [noticeRoot,setNoticeRoot]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>{
  setNoticeRoot(mounted?video.current?.parentElement??null:null);
 },[mounted,livePlayback?.mount]);
 const reconnecting=Boolean(playable&&(livePlayback||session.stopped)&&session.error&&session.exhausted===false&&(!mediaError||session.stopped));
 const problem=session.stopped?liveLabels.stopped:labels.playError;
 const notice=<div data-live-notice="" className={surfaceOnly||noticeRoot?'absolute inset-x-2 top-2 z-20 mx-auto w-fit max-w-[95%] rounded-lg bg-black/85 px-3 text-sm text-white empty:hidden [&_p]:text-white':'contents'}>
  {playable&&livePlayback&&state==='recovering'&&!session.error&&!mediaError?<CatchUpStatus key={recording.captureId} progress={recording.progress} label={liveLabels.recovering}/>:null}
  {reconnecting?<p role="status">{liveLabels.reconnecting} {session.stopped?<button type="button" className="min-h-11 underline" disabled={session.pending} onClick={()=>void retry()}>{labels.retry}</button>:null}</p>:waitForEnd!==null&&playable?<p role="status">{liveLabels.waitingSignal??liveLabels.starting} <button type="button" className="min-h-11 underline" disabled={session.pending} onClick={()=>void retry()}>{labels.retry}</button></p>:(session.error||mediaError)&&playable?<p role="alert" className="text-sm text-primary">{problem} <button type="button" className="min-h-11 underline" disabled={session.pending} onClick={()=>void retry()}>{labels.retry}</button></p>:null}
  </div>;
 // Chromium may count the initial DVR seek in played. Require ten seconds
 // of advancing media samples, excluding stalls and discontinuous jumps.
 const checkRecovery=(target:EventTarget)=>{
  const owner=media.current;
  if(repair.current!=='spent'||mediaError||!owner||target!==owner)return;
  if(owner.paused||owner.seeking){recoveryProgress.current=null;return;}
  const previous=recoveryProgress.current;
  const at=performance.now(),time=owner.currentTime;
  const elapsed=previous?at-previous.at:0;
  const continuous=previous&&elapsed<=2000&&time>previous.time&&
   time-previous.time<=elapsed*owner.playbackRate/1000+.5;
  const since=continuous?previous.since:at;
  recoveryProgress.current={at,time,since};
  if(at-since>=10000){repair.current=null;recoveryProgress.current=null;}
 };
 return <div ref={playerSection} onTimeUpdateCapture={event=>checkRecovery(event.target)} data-vod-watch={!surfaceOnly && archived || undefined} data-video-watch={surfaceOnly ? undefined : true} className={surfaceOnly ? 'relative' : `${zoneStyles.video} grid min-w-0 gap-4`}>
  {mounted&&session.playback?<HlsPlayer audioPreferences={audioPreferences} key={`${session.playback.url}:${session.playback.mount}`} playbackMode="live" recoverForeground={session.playback.resumePlaying} mini={mini} onMinimizeMove={onMinimizeMove} onMinimize={onMinimize} onPlayIntent={kind=>{void prepareProgress(kind);}} backgroundAudioUrl={new URL('480p/index.m3u8',session.playback.url).href} playbackMediaRef={media} playbackPauseRef={pause} poster={poster} playbackUrl={session.playback.url} videoRef={video} title={recording.title} labels={labels} availableQualities={['480p','720p','1080p']} watermark={session.playback.grant.watermarkCode} onError={onError} onBookmark={onBookmark} resume={session.bookmark.current} live={{verifiedEnd,ended:state==='ending'||state==='ended',canFollow:state==='live'||state==='recovering',label:liveViewerLabel(state,liveLabels),backToLive:liveLabels.backToLive,liveLabel:liveLabels.liveNow??liveLabels.live}}/>:<div className={`relative isolate grid aspect-video place-items-center overflow-hidden ${surfaceOnly ? 'rounded-[inherit]' : 'rounded-[14px]'} bg-neutral-950 text-white`}><div className="absolute inset-0 -z-10" aria-hidden="true"><LiveCoverSurface url={poster} title={recording.title}/></div>
   {playable?(session.exhausted&&awaitingMedia&&!session.error?<div role="status">{liveLabels.waitingSignal??liveLabels.starting} <button type="button" className="min-h-11 underline" onClick={()=>void retry()}>{labels.retry}</button></div>:session.pending||!session.error?<div className="hhc-player-loading" role="status"><LoaderCircle aria-hidden="true"/><span className="sr-only">{labels.loading}</span></div>:surfaceOnly?null:<p>{problem}</p>):<p role="status">{session.closed?(session.expired?liveLabels.expired:liveLabels.failed):liveLabels[state]}</p>}
  </div>}
  {!surfaceOnly && <>{!archived && <LiveChat key={`chat:${recording.id}`} api={api} room={recording.id} locale={locale} viewerCount={viewerCount}/>}<h2 className={zoneStyles.watchTitle}>{recording.title}</h2>
  <VideoInteractions recommendations={recommendations} key={recording.id} api={api} id={recording.id} publicId={recording.publicId} title={recording.title} channelName={channelName} locale={locale} live={!archived} liveMetrics={!archived&&(state==='live'||state==='recovering')} onViewerCount={setViewerCount} description={recording.description} date={recording.startedAt??recording.createdAt} dateKind="live">
  {!['live','recovering'].includes(state)||session.closed?<p role="status" className="text-sm text-muted">{session.closed?(session.expired?liveLabels.expired:liveLabels.failed):liveLabels[state]}</p>:null}
  {grant?.replayUntil?<p className="text-sm text-muted">{liveLabels.replayUntil.replace('{time}',new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short'}).format(new Date(grant.replayUntil)))}</p>:null}
  </VideoInteractions></>}
  {onVod?<button type="button" disabled={switching} className="min-h-11 justify-self-start rounded-full border border-panel-border px-5 text-ink disabled:opacity-50" onClick={()=>void continueVod()}>{liveLabels.watchRecording}</button>:null}
  {vodError?<p role="alert" className="text-sm text-primary">{labels.playError} <button type="button" className="min-h-11 underline" disabled={switching} onClick={()=>void continueVod()}>{labels.retry}</button></p>:null}
  {mounted&&noticeRoot?createPortal(notice,noticeRoot):notice}
 </div>;
}
