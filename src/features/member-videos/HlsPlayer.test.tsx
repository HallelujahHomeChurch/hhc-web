import {fireEvent,render,screen} from '@testing-library/react';
import {createRef} from 'react';
import {expect,it,vi} from 'vitest';
import {HlsPlayer} from './HlsPlayer';
const router=vi.hoisted(()=>({push:vi.fn()}));
const diagnostics=vi.hoisted(()=>({report:vi.fn(),factory:vi.fn()}));
vi.mock('next/navigation',()=>({useRouter:()=>router}));
vi.mock('@/lib/player-observability',()=>({createPlayerDiagnosticReporter:()=>{diagnostics.factory();return diagnostics.report;}}));
vi.mock('@hallelujahhomechurch/ui/player',()=>({HlsPlayer:({onNavigate,watermark,onDiagnostic}:{onNavigate:(href:string)=>void;watermark:string;onDiagnostic?:(value:unknown)=>void})=><button onClick={()=>{onNavigate('/zh-Hant/member-videos/next');onDiagnostic?.({version:1});}}>{watermark}</button>}));
it('keeps member watermark and Next navigation at the shared player boundary',()=>{
 render(<HlsPlayer playbackUrl="https://media.alive.org.tw/videos/r/master.m3u8" availableQualities={['480p']} watermark="MEMBER-TRACE" title="Sunday" videoRef={createRef<HTMLVideoElement>()} labels={{} as never} onError={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'MEMBER-TRACE'}));
 expect(router.push).toHaveBeenCalledWith('/zh-Hant/member-videos/next');
 expect(diagnostics.report).toHaveBeenCalledWith({version:1});
});

it('seeds the live audio controller with the DVR rate only at player mount',()=>{
 const videoRef=createRef<HTMLVideoElement>();
 const video=document.createElement('video');
 videoRef.current=video;
 const props={playbackUrl:'https://media.alive.org.tw/videos/r/master.m3u8',availableQualities:['480p' as const],watermark:'TRACE',title:'Live',videoRef,labels:{} as never,onError:()=>{},playbackMode:'live' as const,recoverForeground:true};
 const bookmark={time:25,rate:1.5,quality:'480p' as const,paused:false,intent:'dvr' as const};
 const view=render(<HlsPlayer {...props} resume={bookmark}/>);
 expect(video.playbackRate).toBe(1.5);
 video.playbackRate=1.25;
 view.rerender(<HlsPlayer {...props} resume={{...bookmark,time:35}}/>);
 expect(video.playbackRate).toBe(1.25);
});

it('restores live sound preferences before playback and ignores teardown muting',()=>{
 const videoRef=createRef<HTMLVideoElement>(),playbackMediaRef=createRef<HTMLMediaElement>();
 const audioPreferences=createRef<{muted:boolean;volume:number}>();
 const props={playbackUrl:'https://media.alive.org.tw/videos/r/master.m3u8',availableQualities:['480p' as const],title:'Live',videoRef,playbackMediaRef,audioPreferences,labels:{} as never,onError:()=>{},playbackMode:'live' as const};
 const video=document.createElement('video'),audio=document.createElement('audio');
 const root=document.createElement('div');root.append(video,audio);
 videoRef.current=playbackMediaRef.current=video;
 const view=render(<HlsPlayer {...props}/>);
 video.volume=.25;fireEvent.volumeChange(video);
 playbackMediaRef.current=audio;video.muted=true;fireEvent.volumeChange(video);
 expect(audioPreferences.current).toEqual({muted:false,volume:.25});
 Object.defineProperty(audio,'readyState',{value:2});
 audio.volume=.4;audio.muted=true;fireEvent.volumeChange(audio);
 view.unmount();
 const next=document.createElement('video');
 videoRef.current=playbackMediaRef.current=next;
 render(<HlsPlayer {...props}/>);
 expect(next.volume).toBe(.4);
 expect(next.muted).toBe(true);
});

it('ignores a forced mute during source reload but keeps a user mute while paused',()=>{
 const videoRef=createRef<HTMLVideoElement>(),playbackMediaRef=createRef<HTMLMediaElement>();
 const audioPreferences=createRef<{muted:boolean;volume:number}>();
 const props={playbackUrl:'https://media.alive.org.tw/videos/r/master.m3u8',availableQualities:['480p' as const],title:'Live',videoRef,playbackMediaRef,audioPreferences,labels:{} as never,onError:()=>{},playbackMode:'live' as const};
 const video=document.createElement('video');
 document.createElement('div').append(video);
 videoRef.current=playbackMediaRef.current=video;
 let ready=4;
 Object.defineProperty(video,'readyState',{get:()=>ready});
 const view=render(<HlsPlayer {...props}/>);
 video.volume=.3;fireEvent.volumeChange(video);
 // The native reload and quality handoff both mute and reset the source
 // while the video still owns playback, before the new frame is ready.
 ready=0;video.muted=true;fireEvent.volumeChange(video);
 view.unmount();
 const next=document.createElement('video');
 document.createElement('div').append(next);
 videoRef.current=playbackMediaRef.current=next;
 Object.defineProperty(next,'readyState',{value:4});
 render(<HlsPlayer {...props}/>);
 expect(next.volume).toBe(.3);
 expect(next.muted).toBe(false);
 expect(next.paused).toBe(true);
 next.muted=true;fireEvent.volumeChange(next);
 expect(audioPreferences.current).toEqual({muted:true,volume:.3});
});

it('confirms a missing native frame callback only with both advancing time and undropped frames',()=>{
 vi.useFakeTimers();
 try{
  const videoRef=createRef<HTMLVideoElement>();
  const video=videoRef.current=document.createElement('video');
  let frames=0,dropped=0,serial=0;
  const native=vi.fn<(callback:VideoFrameRequestCallback)=>number>(()=>++serial);
  const cancel=vi.fn();
  Object.assign(video,{requestVideoFrameCallback:native,cancelVideoFrameCallback:cancel,canPlayType:()=>'probably',
   getVideoPlaybackQuality:()=>({totalVideoFrames:frames,droppedVideoFrames:dropped})});
  Object.defineProperties(video,{readyState:{value:4},paused:{value:false},currentSrc:{value:'https://media.alive.org.tw/master.m3u8'}});
  const view=render(<HlsPlayer playbackUrl="https://media.alive.org.tw/master.m3u8" availableQualities={['480p']} title="Live" videoRef={videoRef} labels={{} as never} onError={()=>{}} playbackMode="live" recoverForeground/>);
  const tick=(time:number)=>{vi.advanceTimersByTime(1000);video.currentTime=time;fireEvent.timeUpdate(video);};
  const fallback=vi.fn(),original=vi.fn(),aborted=vi.fn();
  const id=video.requestVideoFrameCallback(fallback);
  video.requestVideoFrameCallback(original);
  video.cancelVideoFrameCallback(video.requestVideoFrameCallback(aborted));
  native.mock.calls[1][0](performance.now(),{mediaTime:1} as VideoFrameCallbackMetadata);
  tick(1);frames=dropped=20;tick(2);
  expect(fallback).not.toHaveBeenCalled();
  frames+=12;tick(2);
  expect(fallback).not.toHaveBeenCalled();
  frames+=12;tick(3);
  expect(fallback).toHaveBeenCalledExactlyOnceWith(expect.any(Number),expect.objectContaining({mediaTime:3,presentedFrames:24}));
  expect(cancel).toHaveBeenCalledWith(id);
  native.mock.calls[0][0](performance.now(),{mediaTime:4} as VideoFrameCallbackMetadata);
  expect(fallback).toHaveBeenCalledTimes(1);
  expect(aborted).not.toHaveBeenCalled();
  expect(original).toHaveBeenCalledTimes(1);
  view.unmount();expect(video.requestVideoFrameCallback).toBe(native);
  expect(video.cancelVideoFrameCallback).toBe(cancel);
 }finally{vi.useRealTimers();}
});

it('remembers a real mute during a paused seek when the active owner plays again',()=>{
 const videoRef=createRef<HTMLVideoElement>(),playbackMediaRef=createRef<HTMLMediaElement>();
 const audioPreferences=createRef<{muted:boolean;volume:number}>();
 const props={playbackUrl:'https://media.alive.org.tw/videos/r/master.m3u8',availableQualities:['480p' as const],title:'Live',videoRef,playbackMediaRef,audioPreferences,labels:{} as never,onError:()=>{},playbackMode:'live' as const};
 const video=document.createElement('video'),root=document.createElement('div');
 root.append(video);videoRef.current=playbackMediaRef.current=video;
 let seeking=true;
 Object.defineProperties(video,{readyState:{value:4},seeking:{get:()=>seeking},paused:{get:()=>seeking}});
 render(<HlsPlayer {...props}/>);
 video.volume=.25;fireEvent.volumeChange(video);
 video.muted=true;fireEvent.volumeChange(video);
 expect(audioPreferences.current?.muted).toBe(false);
 seeking=false;fireEvent.playing(video);
 expect(audioPreferences.current).toEqual({muted:true,volume:.25});
});
