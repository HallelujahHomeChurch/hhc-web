'use client';

import {useRouter} from 'next/navigation';
import {useLayoutEffect, useState, useRef, type RefObject} from 'react';
import {HlsPlayer as SharedHlsPlayer, type HlsPlayerProps} from '@hallelujahhomechurch/ui/player';
import '@hallelujahhomechurch/ui/player.css';
import {createPlayerDiagnosticReporter} from '@/lib/player-observability';
import {useMediaQuery} from './use-media-query';
export type {PlayerLabels} from '@hallelujahhomechurch/ui/player';

// Native HLS can stop delivering video frame callbacks after a DVR restore
// even while WebKit reports new, undropped frames. The shared player expects
// two advancing callbacks within ten seconds. Keep its watchdog and native
// callbacks intact, supplementing only stalled requests on this element.
function monitorNativeFrames(video:HTMLVideoElement){
  const request=video.requestVideoFrameCallback,cancel=video.cancelVideoFrameCallback;
  if(!request||!cancel||!video.getVideoPlaybackQuality||!video.canPlayType('application/vnd.apple.mpegurl'))return;
  type Sample={at:number;time:number;frames:number;lastTime:number};
  const pending=new Map<number,{callback:VideoFrameRequestCallback;sample?:Sample}>();
  const observe=(event:Event)=>{
    if(!pending.size||video.currentSrc.startsWith('blob:'))return;
    if(event.type==='seeking'||document.hidden||video.paused||video.seeking||video.error||video.readyState<video.HAVE_CURRENT_DATA){
      for(const entry of pending.values())entry.sample=undefined;
      return;
    }
    const quality=video.getVideoPlaybackQuality();
    const frames=quality.totalVideoFrames-quality.droppedVideoFrames;
    const at=performance.now(),time=video.currentTime;
    if(!Number.isFinite(frames)||!Number.isFinite(time))return;
    for(const [id,entry] of [...pending]){
      const before=entry.sample;
      if(!before||time<=before.lastTime||frames<before.frames){
        entry.sample={at,time,frames,lastTime:time};
        continue;
      }
      before.lastTime=time;
      if(at-before.at<1000||frames-before.frames<2||time-before.time<.25||!pending.delete(id))continue;
      cancel.call(video,id);
      // Use the observation timestamp and measured presentation count.
      entry.callback(at,{mediaTime:time,presentedFrames:frames,width:video.videoWidth,height:video.videoHeight,
        presentationTime:at,expectedDisplayTime:at});
    }
  };
  video.requestVideoFrameCallback=callback=>{
    const id=request.call(video,(now,metadata)=>{if(pending.delete(id))callback(now,metadata);});
    pending.set(id,{callback});
    return id;
  };
  video.cancelVideoFrameCallback=id=>{pending.delete(id);cancel.call(video,id);};
  video.addEventListener('timeupdate',observe);
  video.addEventListener('seeking',observe);
  return ()=>{
    video.removeEventListener('timeupdate',observe);
    video.removeEventListener('seeking',observe);
    for(const id of pending.keys())cancel.call(video,id);
    pending.clear();
    video.requestVideoFrameCallback=request;
    video.cancelVideoFrameCallback=cancel;
  };
}

type AudioPreferences={muted:boolean;volume:number};
export function HlsPlayer({audioPreferences,...props}:HlsPlayerProps&{audioPreferences?:RefObject<AudioPreferences|null>}) {
  const router=useRouter();
  // The shared audio controller reads the video rate on mount, before the
  // first asynchronous ratechange from a restored DVR bookmark.
  const {videoRef,playbackMediaRef}=props;
  const failed=useRef(false);
  useLayoutEffect(()=>{
    const video=videoRef.current;
    if(video&&props.playbackMode==='live'&&props.recoverForeground)return monitorNativeFrames(video);
  },[videoRef,props.playbackMode,props.recoverForeground]);
  useLayoutEffect(()=>{
    const video=videoRef.current;
    if(!video||!audioPreferences)return;
    const saved=audioPreferences.current;
    if(saved){
      video.muted=saved.muted;
      video.volume=saved.volume;
    }
    const root=video.parentElement;
    // The inactive companion is forcibly muted during audio handoff.
    // A failed player mutes both elements just before invoking onError.
    let deferred:HTMLMediaElement|null=null;
    const changed=(event:Event)=>{
      const owner=playbackMediaRef?.current??video;
      if(event.target!==owner||failed.current||owner!==video&&!owner.readyState)return;
      // Native reloads and rendition switches mute and reset the current
      // owner before a frame is ready. A normal paused viewer can still mute.
      const ready=owner.readyState>=owner.HAVE_CURRENT_DATA&&!owner.seeking&&!owner.error;
      // Recheck an ambiguous mute once playback resumes. Ignore unrelated
      // playing events, including the first one after a normal remount.
      if(event.type==='playing'&&(owner!==deferred||owner.paused||!ready))return;
      if(owner.muted&&owner.paused&&!ready){deferred=owner;return;}
      deferred=null;
      audioPreferences.current={muted:owner.muted,volume:owner.volume};
    };
    root?.addEventListener('volumechange',changed,true);
    root?.addEventListener('playing',changed,true);
    return ()=>{
      root?.removeEventListener('volumechange',changed,true);
      root?.removeEventListener('playing',changed,true);
    };
  },[audioPreferences,videoRef,playbackMediaRef]);
  const [initialRate]=useState(()=>props.playbackMode==='live'&&props.recoverForeground?props.resume?.rate:undefined);
  useLayoutEffect(()=>{
    const video=videoRef.current;
    if(!video||!initialRate||initialRate===1)return;
    video.defaultPlaybackRate=initialRate;
    video.playbackRate=initialRate;
  },[videoRef,initialRate]);
  const [onDiagnostic]=useState(createPlayerDiagnosticReporter);
  const touchControls = useMediaQuery('(pointer: coarse)');
  return <SharedHlsPlayer {...props} onError={(...args)=>{failed.current=true;props.onError(...args);}} onMinimize={touchControls ? props.onMinimize : undefined} onDiagnostic={onDiagnostic} onNavigate={href=>router.push(href)}/>;
}
