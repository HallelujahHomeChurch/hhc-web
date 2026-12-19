import {afterEach,expect,it,vi} from 'vitest';
import {createPlaybackDiagnostics} from './playback-diagnostics';
afterEach(()=>{sessionStorage.clear();delete window.hhcPlaybackDiagnostics;vi.restoreAllMocks();});
it('is disabled by default',()=>{createPlaybackDiagnostics()('renew',null,1);expect(window.hhcPlaybackDiagnostics).toBeUndefined();});
it('records bounded media and grant facts without URLs or credentials',()=>{
 sessionStorage.setItem('hhc.playbackDiagnostics','1');const record=createPlaybackDiagnostics();const audio=document.createElement('audio');audio.src='https://private.invalid/token';audio.currentTime=42;audio.playbackRate=1.5;
 Object.defineProperty(audio,'buffered',{value:{length:1,start:()=>40,end:()=>70}});
 for(let i=0;i<300;i++)record('accepted',audio,i,3600);
 expect(window.hhcPlaybackDiagnostics?.events).toHaveLength(256);
 expect(window.hhcPlaybackDiagnostics?.events.at(-1)).toMatchObject({event:'accepted',generation:299,currentTime:42,rate:1.5,buffered:[[40,70]],expiresInSeconds:3600});
 expect(JSON.stringify(window.hhcPlaybackDiagnostics)).not.toMatch(/private|token|src|credential/);
});
it('samples progress at most once per thirty seconds',()=>{
 sessionStorage.setItem('hhc.playbackDiagnostics','1');let now=0;vi.spyOn(performance,'now').mockImplementation(()=>now);const record=createPlaybackDiagnostics();record('timeupdate',null,0);now=1000;record('timeupdate',null,0);now=30000;record('timeupdate',null,0);expect(window.hhcPlaybackDiagnostics?.events).toHaveLength(2);
});
it('never interrupts playback when browser media snapshots throw',()=>{
 sessionStorage.setItem('hhc.playbackDiagnostics','1');const record=createPlaybackDiagnostics();const audio=document.createElement('audio');
 Object.defineProperty(audio,'buffered',{configurable:true,get:()=>{throw new Error('detached snapshot');}});expect(()=>record('denied',audio,1)).not.toThrow();
 Object.defineProperty(audio,'buffered',{get:()=>({length:1,start:()=>{throw new Error('changed range');},end:()=>2})});expect(()=>record('accepted',audio,2)).not.toThrow();
});

it('counts native foreground stalls once, discards paused, seeking and background time, and tracks actual recovery',async()=>{
 const {createLiveDiagnostics}=await import('./playback-diagnostics');
 const report=vi.fn(),metrics=createLiveDiagnostics(report);
 const section=document.createElement('div'),video=document.createElement('video'),audio=document.createElement('audio');
 section.append(video,audio);
 let now=0,paused=false,seeking=false,hidden=false;
 vi.spyOn(performance,'now').mockImplementation(()=>now);
 vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
 Object.defineProperties(video,{paused:{get:()=>paused},seeking:{get:()=>seeking},readyState:{value:2}});
 const detach=metrics.attach(section,()=>video);
 const event=(name:string)=>video.dispatchEvent(new Event(name));
 event('waiting');event('playing');expect(report).not.toHaveBeenCalled();
 event('waiting');event('stalled');now=2500;event('playing');
 expect(report).toHaveBeenCalledWith({stalls:1,waitingSeconds:2.5,recoveryMs:2500,renewal:'none'});
 paused=true;event('pause');event('waiting');now+=10000;paused=false;event('playing');
 seeking=true;event('seeking');event('waiting');now+=10000;seeking=false;event('seeked');event('playing');
 event('waiting');now+=1000;hidden=true;document.dispatchEvent(new Event('visibilitychange'));
 event('waiting');now+=10000;hidden=false;document.dispatchEvent(new Event('visibilitychange'));event('playing');
 audio.dispatchEvent(new Event('waiting'));
 metrics.renewal('timeout');
 expect(report).toHaveBeenLastCalledWith({stalls:2,waitingSeconds:3.5,recoveryMs:2500,renewal:'timeout'});
 expect(window.hhcPlaybackDiagnostics).toBeUndefined();
 detach();report.mockClear();event('waiting');event('playing');expect(report).not.toHaveBeenCalled();
});
