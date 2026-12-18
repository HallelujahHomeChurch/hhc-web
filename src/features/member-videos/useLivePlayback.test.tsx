import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {HhcWebApiError, type MemberLivePlayback} from '@hallelujahhomechurch/hhc-web-client';
import {useLivePlayback} from './useLivePlayback';

const id='11111111-1111-4111-8111-111111111111', capture='a'.repeat(32);
function setup(onStop?:()=>void){
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-07T00:00:00Z'));
 const api={liveGrant:vi.fn(async (_id:string,_capture:string,scope:string,signal?:AbortSignal):Promise<MemberLivePlayback>=>{signal?.throwIfAborted();return ({recordingId:id,captureId:capture,playbackScopeId:scope,mediaUrl:`https://media.alive.org.tw/videos/${id}/captures/${capture}/sessions/${scope}/master.m3u8`,exchangeCredential:'secret',serverNow:new Date(Date.now()+3600000).toISOString(),issuedAt:new Date(Date.now()+3600000).toISOString(),expiresAt:new Date(Date.now()+3900000).toISOString(),captureExpiresAt:new Date(Date.now()+86400000).toISOString(),replayUntil:null,stopAcceptedAt:null,terminalReason:null,liveState:'live',progress:{revision:3,firstSequence:0,lastSequence:2,mediaEndSeconds:90,lastAdvancedAt:null,endedAt:null,ended:false},watermarkCode:'trace'});}),exchangeLive:vi.fn(async(g:MemberLivePlayback)=>g.mediaUrl),clearLive:vi.fn().mockResolvedValue(undefined)};
 return {api,...renderHook(()=>useLivePlayback(api,id,capture,false,onStop))};
}
afterEach(()=>{cleanup();vi.useRealTimers();});
it('renews five-minute grants at four minutes using server time without remounting or changing scope',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());const first=result.current.playback;
 await act(()=>vi.advanceTimersByTimeAsync(239000));expect(api.liveGrant).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(1000));expect(api.liveGrant).toHaveBeenCalledTimes(2);
 expect(api.liveGrant.mock.calls[1][2]).toBe(api.liveGrant.mock.calls[0][2]);expect(result.current.playback?.url).toBe(first?.url);expect(api.clearLive).not.toHaveBeenCalled();
});
it.each([true,false])('unloads at the old expiry and serializes cookie cleanup with renewal success=%s',async(renewed)=>{
 const {api,result}=setup();await act(()=>result.current.start());
 let finishExchange!:()=>void,finishDelete!:()=>void,cookie=true;
 api.exchangeLive.mockImplementationOnce(async grant=>{await new Promise<void>(resolve=>{finishExchange=resolve;});if(!renewed)throw new Error('offline');cookie=true;return grant.mediaUrl;});
 api.clearLive.mockImplementation(async()=>{await new Promise<void>(resolve=>{finishDelete=resolve;});cookie=false;});
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 await act(()=>vi.advanceTimersByTimeAsync(60000));
 expect(result.current.playback).toBeNull();expect(api.clearLive).not.toHaveBeenCalled();
 await act(async()=>{finishExchange();});
 await act(async()=>{finishDelete?.();});
 expect(result.current.playback).toBeNull();expect(cookie).toBe(false);
 expect(api.clearLive).toHaveBeenCalledTimes(1);
});
it('BackgroundSleepResumesExpiredGrantSameScope preserves a paused DVR bookmark after fifteen minutes',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());const scope=api.liveGrant.mock.calls[0][2];
 const bookmark={time:60,paused:true,rate:1.5,quality:'720p' as const,intent:'dvr' as const};act(()=>result.current.remember(bookmark));
 vi.setSystemTime(new Date(Date.now()+15*60000));
 await act(async()=>{window.dispatchEvent(new Event('pageshow'));});
 expect(api.clearLive).toHaveBeenCalledTimes(1);expect(api.liveGrant).toHaveBeenCalledTimes(2);expect(api.liveGrant.mock.calls[1][2]).toBe(scope);expect(result.current.bookmark.current).toEqual(bookmark);expect(result.current.playback).not.toBeNull();
});
it('bounds transient retries, unloads at expiry and retries the same scope online',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());const scope=api.liveGrant.mock.calls[0][2];
 api.liveGrant.mockRejectedValue(new Error('offline'));
 await act(()=>vi.advanceTimersByTimeAsync(300000));expect(result.current.playback).toBeNull();expect(api.liveGrant.mock.calls.length).toBeLessThan(8);
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 const calls=api.liveGrant.mock.calls.length;
 expect(calls).toBe(10);expect(result.current.exhausted).toBe(true);
 await act(()=>vi.advanceTimersByTimeAsync(600000));expect(api.liveGrant).toHaveBeenCalledTimes(calls);
 await act(async()=>{window.dispatchEvent(new Event('online'));});expect(api.liveGrant.mock.calls.at(-1)?.[2]).toBe(scope);
});

it('stops on revoked membership and never creates another viewer scope',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new HhcWebApiError(403,'forbidden','Denied'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));expect(result.current.closed).toBe(true);expect(result.current.playback).toBeNull();
 await act(async()=>{window.dispatchEvent(new Event('online'));await result.current.start();});expect(api.liveGrant).toHaveBeenCalledTimes(2);
});

it('renews a thirty-second grant once early enough to leave a retry without a one-second loop',async()=>{
 const {api,result}=setup();const original=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockImplementation(async(...args)=>{const grant=await original(...args);return {...grant,expiresAt:new Date(Date.parse(grant.serverNow)+30000).toISOString()};});
 await act(()=>result.current.start());await act(()=>vi.advanceTimersByTimeAsync(14000));expect(api.liveGrant).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(1000));expect(api.liveGrant).toHaveBeenCalledTimes(2);
 await act(()=>vi.advanceTimersByTimeAsync(1000));expect(api.liveGrant).toHaveBeenCalledTimes(2);
});

it('does not label an authorization rejection as replay expiry',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new HhcWebApiError(404,'capture_not_found','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(result.current.closed).toBe(true);expect(result.current.expired).toBe(false);
});
it('closes as expired at the server replay deadline without a wake event',async()=>{
 const {api,result}=setup();const original=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockImplementation(async(...args)=>{const grant=await original(...args);const deadline=new Date(Date.parse(grant.serverNow)+30000).toISOString();return {...grant,expiresAt:deadline,replayUntil:deadline};});
 await act(()=>result.current.start());await act(()=>vi.advanceTimersByTimeAsync(30000));
 expect(result.current.closed).toBe(true);expect(result.current.expired).toBe(true);expect(result.current.playback).toBeNull();
 expect(api.liveGrant).toHaveBeenCalledTimes(1);
});

 it.each(['expiry','revoked','unmount'] as const)('stops the active owner synchronously before cookie cleanup on %s',async reason=>{
 const events:string[]=[],onStop=vi.fn(()=>events.push('stop'));
 const {api,result,unmount}=setup(onStop);await act(()=>result.current.start());
 api.clearLive.mockImplementation(async()=>{events.push('clear');});
 if(reason==='unmount'){unmount();await act(async()=>{});}
 else {
  api.liveGrant.mockRejectedValue(reason==='revoked'?new HhcWebApiError(403,'forbidden','Denied'):new Error('offline'));
  await act(()=>vi.advanceTimersByTimeAsync(reason==='revoked'?240000:300000));
 }
 expect(onStop).toHaveBeenCalledTimes(1);expect(events).toEqual(['stop','clear']);
});

it('keeps the live scope, cookie and renewal timer when the route supplies a new API client', async () => {
 const {api,unmount:dispose}=setup();dispose();
 const stop=vi.fn();
 const view=renderHook(({client})=>useLivePlayback(client,id,capture,false,stop),{initialProps:{client:api}});
 await act(()=>view.result.current.start());
 const first=view.result.current.playback;
 const next={liveGrant:vi.fn(api.liveGrant.getMockImplementation()!),exchangeLive:vi.fn(async(g:MemberLivePlayback)=>g.mediaUrl),clearLive:vi.fn().mockResolvedValue(undefined)};
 view.rerender({client:next});await act(async()=>{});
 expect(stop).not.toHaveBeenCalled();expect(api.clearLive).not.toHaveBeenCalled();
 expect(view.result.current.playback).toBe(first);expect(next.liveGrant).not.toHaveBeenCalled();
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(next.liveGrant).toHaveBeenCalledTimes(1);
 expect(next.liveGrant.mock.calls[0][2]).toBe(api.liveGrant.mock.calls[0][2]);
 view.unmount();await act(async()=>{});
 expect(next.clearLive).toHaveBeenCalledTimes(1);expect(stop).toHaveBeenCalledTimes(1);
});

it('aborts a stalled renewal after 15s and retries a 503 with jitter before the old cookie expires',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 const first=result.current.playback;
 api.liveGrant.mockImplementationOnce((_id,_capture,_scope,signal)=>new Promise((_resolve,reject)=>{
  signal!.addEventListener('abort',()=>reject(signal!.reason),{once:true});
 })).mockRejectedValueOnce(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(255000));
 expect(api.liveGrant.mock.calls[1][3]?.aborted).toBe(true);
 expect(result.current.pending).toBe(false);expect(result.current.playback).toBe(first);
 await act(()=>vi.advanceTimersByTimeAsync(5000));expect(api.liveGrant).toHaveBeenCalledTimes(2);
 await act(()=>vi.advanceTimersByTimeAsync(500));expect(api.liveGrant).toHaveBeenCalledTimes(3);
 expect(result.current.playback).toBe(first);
 await act(()=>vi.advanceTimersByTimeAsync(10500));expect(result.current.playback?.requestNumber).toBe(4);
 expect(api.clearLive).not.toHaveBeenCalled();
});

it('budgets an extra try when a tab wakes 12s before expiry and simultaneous online events arrive',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 const first=result.current.playback;
 api.liveGrant.mockImplementationOnce((_id,_capture,_scope,signal)=>new Promise((_resolve,reject)=>{
  signal!.addEventListener('abort',()=>reject(signal!.reason),{once:true});
 }));
 vi.setSystemTime(Date.now()+288000);
 await act(async()=>{
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pageshow'));window.dispatchEvent(new Event('online'));
 });
 expect(api.liveGrant).toHaveBeenCalledTimes(2);
 await act(()=>vi.advanceTimersByTimeAsync(4000));
 expect(result.current.pending).toBe(false);expect(result.current.playback).toBe(first);
 await act(()=>vi.advanceTimersByTimeAsync(5500));
 expect(result.current.playback?.requestNumber).toBe(3);
 expect(result.current.playback?.url).toBe(first?.url);
});

it('requires explicit retry for a conflict outside preparation',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 api.liveGrant.mockRejectedValueOnce(new HhcWebApiError(409,'capture_conflict','Conflict'));
 await act(()=>vi.advanceTimersByTimeAsync(260000));
 expect(api.liveGrant).toHaveBeenCalledTimes(2);expect(result.current.playback).not.toBeNull();
 expect(result.current.exhausted).toBe(true);
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 expect(api.liveGrant).toHaveBeenCalledTimes(2);
 await act(()=>result.current.start());expect(result.current.playback?.requestNumber).toBe(3);
});

it.each([401,403,404,410])('stops immediately on a denied cookie exchange (%i)',async status=>{
 const {api,result}=setup();await act(()=>result.current.start());
 api.exchangeLive.mockRejectedValueOnce(new HhcWebApiError(status,'denied','Denied'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(result.current.closed).toBe(true);expect(result.current.playback).toBeNull();
 expect(api.clearLive).toHaveBeenCalledTimes(1);
});

it('rejects a future issue timestamp before exchange',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockImplementationOnce(async(...args)=>{
  const grant=await issue(...args);return {...grant,issuedAt:new Date(Date.parse(grant.serverNow)+1000).toISOString()};
 });
 await act(()=>result.current.start());expect(api.exchangeLive).not.toHaveBeenCalled();
 expect(result.current.closed).toBe(true);
});

it('retains the earlier replay cutoff even when a later reply omits it',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockImplementationOnce(async(...args)=>{
  const grant=await issue(...args);return {...grant,replayUntil:new Date(Date.parse(grant.serverNow)+310000).toISOString()};
 });
 await act(()=>result.current.start());await act(()=>vi.advanceTimersByTimeAsync(310000));
 expect(result.current.playback).toBeNull();expect(result.current.closed).toBe(true);
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
});

it('applies a newly shortened replay cutoff even if the cookie exchange never completes',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 await act(()=>result.current.start());
 api.liveGrant.mockImplementationOnce(async(...args)=>{
  const grant=await issue(...args);
  const cutoff=new Date(Date.parse(grant.serverNow)+5000).toISOString();
  return {...grant,expiresAt:cutoff,replayUntil:cutoff};
 });
 api.exchangeLive.mockImplementationOnce(()=>new Promise(()=>{}));
 await act(()=>vi.advanceTimersByTimeAsync(245000));
 expect(result.current.playback).toBeNull();expect(result.current.expired).toBe(true);
 expect(api.liveGrant.mock.calls[1][3]?.aborted).toBe(true);
});

it('bounds a hung expiry DELETE before exchanging again in the same viewer scope',async()=>{
 const {api,result}=setup();
 await act(()=>result.current.start());
 const original=result.current.playback;
 let finishDelete!:()=>void;
 api.clearLive.mockImplementationOnce(()=>new Promise<void>(resolve=>{finishDelete=resolve;}));
 vi.setSystemTime(new Date(Date.now()+15*60000));
 await act(async()=>{window.dispatchEvent(new Event('pageshow'));window.dispatchEvent(new Event('online'));});
 expect(result.current.playback).toBeNull();
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(5000));
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(api.clearLive.mock.calls[0][1]?.aborted).toBe(true);
 expect(result.current.playback?.url).toBe(original?.url);
 await act(async()=>{finishDelete();});
 expect(api.clearLive).toHaveBeenCalledTimes(1);
 expect(api.liveGrant).toHaveBeenCalledTimes(2);
 expect(result.current.playback?.url).toBe(original?.url);
});

it('recovers a cold entry after 141 seconds of service unavailability',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>result.current.start());
 await act(()=>vi.advanceTimersByTimeAsync(141000));
 expect(result.current.playback).toBeNull();
 api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(30500));
 expect(result.current.playback).not.toBeNull();
 expect(new Set(api.liveGrant.mock.calls.map(call=>call[2])).size).toBe(1);
});

it('stops scheduled recovery when a fresh authorization is denied',async()=>{
 const {api,result}=setup();await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 expect(result.current.stopped).toBe(true);
 api.liveGrant.mockRejectedValue(new HhcWebApiError(403,'forbidden','Denied'));
 await act(()=>vi.advanceTimersByTimeAsync(31000));
 expect(result.current.closed).toBe(true);
 const count=api.liveGrant.mock.calls.length;
 await act(async()=>{window.dispatchEvent(new Event('online'));await vi.advanceTimersByTimeAsync(300000);});
 expect(api.liveGrant).toHaveBeenCalledTimes(count);expect(api.exchangeLive).toHaveBeenCalledTimes(1);
});

it('ends recovery at the replay deadline between retries',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockImplementationOnce(async(...args)=>{
  const grant=await issue(...args);
  return {...grant,replayUntil:new Date(Date.parse(grant.serverNow)+310000).toISOString()};
 });
 await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new Error('offline'));
 await act(()=>vi.advanceTimersByTimeAsync(310000));
 expect(result.current.closed).toBe(true);expect(result.current.expired).toBe(true);
 const count=api.liveGrant.mock.calls.length;
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 expect(api.liveGrant).toHaveBeenCalledTimes(count);
});

it('aborts a renewal at expiry and ignores the forced pause before recovery',async()=>{
 const playing={time:45,paused:false,rate:1,quality:'720p' as const,intent:'dvr' as const};
 const {api,result}=setup(()=>result.current.remember({...playing,paused:true}));
 await act(()=>result.current.start());
 act(()=>result.current.remember(playing));
 vi.setSystemTime(new Date(Date.now()+299000));
 api.liveGrant.mockImplementationOnce(()=>new Promise(()=>{}));
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 await act(()=>vi.advanceTimersByTimeAsync(1000));
 expect(api.liveGrant.mock.calls[1][3]?.aborted).toBe(true);
 expect(result.current.playback).toBeNull();
 await act(()=>vi.advanceTimersByTimeAsync(5500));
 expect(result.current.bookmark.current).toEqual(playing);
 expect(result.current.playback?.resumePlaying).toBe(true);
});

it('cancels retry timers when leaving the page during recovery',async()=>{
 const {api,result,unmount}=setup();await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new Error('offline'));
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 const count=api.liveGrant.mock.calls.length;
 unmount();
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 expect(api.liveGrant).toHaveBeenCalledTimes(count);
});

it('rounded JWT cutoff needs only one grant',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 const end=Date.now()+3600000+30000;
 api.liveGrant.mockImplementation(async(...args)=>({...await issue(...args),expiresAt:new Date(end).toISOString(),replayUntil:new Date(end+500).toISOString()}));
 await act(()=>result.current.start());await act(()=>vi.advanceTimersByTimeAsync(16000));
 await act(async()=>{window.dispatchEvent(new Event("pageshow"));});
 await act(()=>vi.advanceTimersByTimeAsync(14500));
 expect(api.liveGrant).toHaveBeenCalledTimes(1);
});

it('preserves the retry schedule across repeated foreground and online events during a 141s outage',async()=>{
 const {api,result}=setup(),issue=api.liveGrant.getMockImplementation()!;
 await act(()=>result.current.start());
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(278000));
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
 await act(()=>vi.advanceTimersByTimeAsync(2000));
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 await act(()=>vi.advanceTimersByTimeAsync(101000));
 expect(result.current.playback).toBeNull();
 api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(31000));
 expect(result.current.playback).not.toBeNull();
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
});
