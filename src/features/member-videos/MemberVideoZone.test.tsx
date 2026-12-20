import {readFileSync} from 'node:fs';
const interactions=vi.hoisted(()=>vi.fn());
vi.mock('@/components/layout/MediaDocument', () => ({useMediaDocument: () => ({privateMediaReady: true})}));
vi.mock('./VideoInteractions',async()=>{const {VideoInformation}=await import('./VideoInformation');return {VideoInteractions:({children,recommendations,...props}:import('react').ComponentProps<typeof VideoInformation>&{children?:import('react').ReactNode;recommendations?:import('react').ReactNode})=>{interactions(props);return <><VideoInformation {...props} metrics={null}/>{children}{recommendations}</>;}};});
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {MemberVideoZone} from './MemberVideoZone';
import {PlaybackProvider} from './PlaybackProvider';
import {videoSearchRefreshEvent} from './search';
import {HhcWebApiError} from '@hallelujahhomechurch/hhc-web-client';
import {Blob as NodeBlob} from 'node:buffer';
import {IDBFactory} from 'fake-indexeddb';
import {PrivateCoverCache} from '@/lib/private-cover-cache';
import {PrivateCoverProvider} from '@/lib/use-private-cover';

const authorization = vi.hoisted(() => ({getAccessToken: async () => 'token', refreshAfterUnauthorized: async () => null}));
const state = vi.hoisted(() => ({access: 'loading', auth: 'checking'}));
const retryAccess = vi.hoisted(() => vi.fn());
const signIn = vi.hoisted(() => vi.fn());
const list = vi.hoisted(() => vi.fn());
const videoApi = vi.hoisted(() => ({continueWatching:vi.fn(),watch:vi.fn(),upcoming:vi.fn(),broadcastCover:vi.fn(),liveCover:vi.fn(),listPage:vi.fn(),progress:vi.fn(),liveList:vi.fn().mockResolvedValue([]),cover:vi.fn(),list: vi.fn(), grant: vi.fn(), exchange: vi.fn(), clear: vi.fn().mockResolvedValue(undefined)}));
const liveSession = vi.hoisted(()=>({playback:null,closed:false,pending:false,error:false,start:vi.fn(),remember:vi.fn(),bookmark:{current:undefined}}));
vi.mock('./useLivePlayback',()=>({useLivePlayback:()=>liveSession}));
const router = vi.hoisted(() => ({replace: vi.fn(),push:vi.fn()}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('next/link', () => ({default: ({href, onNavigate, onClick, prefetch, ...props}: import('react').ComponentProps<typeof import('next/link').default>) => {
  void prefetch;
  return <a {...props} href={typeof href === 'string' ? href : '#'} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || props.target === '_blank') return;
    event.preventDefault();
    const preventDefault = vi.fn();
    onNavigate?.({preventDefault});
    if (!preventDefault.mock.calls.length) navigate(href);
  }}/>;
}}));
const replace = router.replace;
const captureHandledError = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability', () => ({captureHandledError}));
const packageId = 'a'.repeat(32);
const playbackUrl = `https://media.alive.org.tw/videos/r1/packages/${packageId}/sessions/scope/master.m3u8`;
vi.mock('next/navigation', () => ({usePathname:()=>'/video/test',useSearchParams:()=>new URLSearchParams(),useRouter: () => router}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountSignIn: () => signIn,
  useMemberAccessRetry: () => retryAccess,
  useAccountIdentity: () => 'member',
  useAccountAuth: () => ({status: state.auth}),
  useVideoAccess: () => state.access,
  useBulletinAuthorization: () => authorization
}));
vi.mock('./api', () => ({createMemberVideoApi: () => ({...videoApi})}));
vi.mock('hls.js',()=>({default:class {static isSupported(){return false;}}}));

const messages = {
  description:'Video description',
  settings:'Settings',togglePlayback:'Play or pause',privateCopy:'HHC members only',buffering:'Loading video',uploadedDate:'Uploaded: {date}',
  selectedTitle: 'Selected recording', listTitle: 'Recent recordings', count: '{count} gatherings', play: 'Play', select: 'Select', selected: 'Selected',
  playing: 'Playing', featured: 'Featured', durationUnknown: 'Duration unavailable', expires: 'Available until', loading: 'Loading',
  preparing: 'Preparing', empty: 'No recordings', loadError: 'Unavailable', playError: 'Cannot play', expired: 'Expired',
  loadMore:'Load more', retry: 'Retry', previous: 'Previous', next: 'Next'
  ,quality:'Quality',auto:'Auto',pause:'Pause',mute:'Mute',unmute:'Unmute',seek:'Playback position',volume:'Volume',fullscreen:'Fullscreen',exitFullscreen:'Exit fullscreen',fullscreenError:'Could not exit fullscreen',playbackSpeed:'Playback speed'
};

beforeEach(() => {
  state.access = 'loading'; state.auth = 'checking';
  liveSession.bookmark.current=undefined;
  list.mockReset(); replace.mockReset(); navigate.mockReset();
  captureHandledError.mockReset();interactions.mockClear();
  list.mockResolvedValue([]);
  videoApi.list.mockReset().mockImplementation(list);
  videoApi.listPage.mockReset().mockImplementation(async()=>({items:await list(),nextCursor:null}));
  videoApi.liveList.mockReset().mockResolvedValue([]);
  videoApi.watch.mockReset().mockImplementation(async(id:string)=>{
    await Promise.resolve();
    const recordings=await Promise.resolve(videoApi.list.mock.results.at(-1)?.value??[]).catch(()=>[]);
    const liveItems=await Promise.resolve(videoApi.liveList.mock.results.at(-1)?.value??[]).catch(()=>[]);
    const recording=recordings.find((item:{id:string})=>item.id===id)??null;
    const live=liveItems.find((item:{id:string})=>item.id===id)??null;
    if(!recording&&!live)throw new HhcWebApiError(404,'not_found','not_found');
    return {recordingId:id,view:live?'live':'vod',recording,live,title:recording?.title??live?.title,serverNow:new Date().toISOString(),scheduledAt:null,stateRevision:1};
  });
  videoApi.upcoming.mockReset().mockResolvedValue({items:[],nextCursor:null});
  videoApi.broadcastCover.mockReset().mockRejectedValue(new Error('No cover'));
  videoApi.liveCover.mockReset().mockRejectedValue(new Error('No cover'));
  videoApi.grant.mockReset().mockImplementation(()=>new Promise(()=>{})); videoApi.exchange.mockReset();
  videoApi.cover.mockReset().mockRejectedValue(new Error('No cover'));
  HTMLElement.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({matches:true});
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
});
afterEach(() => {cleanup();vi.useRealTimers();vi.restoreAllMocks();});

it('uses public IDs for VOD and live cards while preserving UUID identity',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'r1',publicId:'aB_012-xyzQ',title:'Short VOD',packageId}]);
 videoApi.liveList.mockResolvedValue([{id:'r2',publicId:'Ab_012-xyzQ',captureId:packageId,title:'Short live',liveState:'live',createdAt:'2026-10-07T00:00:00Z'}]);
 render(<MemberVideoZone locale="ja" messages={messages} hero={null} view="list"/>);
 expect(await screen.findByRole('link',{name:'Short VOD'})).toHaveAttribute('href','/video/aB_012-xyzQ');
 expect(screen.getByRole('link',{name:/^Short live/})).toHaveAttribute('href','/video/Ab_012-xyzQ');
 expect(videoApi.grant).not.toHaveBeenCalled();
});

function progressWatch(recordingId = "r1") {
 const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
 return <PlaybackProvider locale="en" labels={labels}><MemberVideoZone locale="en" messages={messages} hero={null} view="watch" recordingId={recordingId}/></PlaybackProvider>;
}

it('requests the VOD grant during the resume read and waits for both before exchanging',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'r1',title:'Resume test',packageId}]);
 let finish!:()=>void;
 videoApi.progress.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString()});
 videoApi.exchange.mockResolvedValue(playbackUrl);
 const view=render(progressWatch());
 await waitFor(()=>expect(videoApi.progress).toHaveBeenCalled());
 expect(videoApi.grant).toHaveBeenCalledOnce();expect(videoApi.exchange).not.toHaveBeenCalled();
 expect(view.container.querySelector('video')).toBeNull();
 await act(async()=>finish());
 await waitFor(()=>expect(view.container.querySelector('video')).not.toBeNull());
});

it('cancels the pending resume read on a denied grant without exchanging or mounting media',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'r1',title:'Denied recording',packageId}]);
 let reading:AbortSignal|undefined;
 videoApi.progress.mockImplementationOnce((_id:string,signal:AbortSignal)=>{reading=signal;return new Promise(()=>{});});
 videoApi.grant.mockRejectedValue(new HhcWebApiError(403,'forbidden','Denied'));
 const view=render(progressWatch());
 await screen.findByRole('alert');
 expect(reading?.aborted).toBe(true);expect(videoApi.exchange).not.toHaveBeenCalled();
 expect(view.container.querySelector('video')).toBeNull();
});

it('ignores a late first grant when the viewer switches recordings during start',async()=>{
 state.auth='authenticated';state.access='available';
 const records=[{id:'r1',title:'First',packageId},{id:'r2',title:'Second',packageId:'b'.repeat(32)}];
 list.mockResolvedValue(records);
 videoApi.watch.mockImplementation(async(id:string)=>({recordingId:id,view:'vod',recording:records.find(r=>r.id===id),live:null}));
 let finishFirst!:()=>void;
 const firstGrant={packageId,expiresAt:new Date(Date.now()+3600000).toISOString()};
 const secondGrant={...firstGrant,packageId:records[1].packageId};
 videoApi.grant.mockImplementation((id:string)=>id==='r1'?new Promise(resolve=>{finishFirst=()=>resolve(firstGrant);}):Promise.resolve(secondGrant));
 videoApi.exchange.mockResolvedValue(playbackUrl.replace('r1','r2').replace(packageId,secondGrant.packageId));
 const view=render(progressWatch());
 await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledOnce());
 const firstSignal=videoApi.grant.mock.calls[0][3];
 view.rerender(progressWatch('r2'));
 await screen.findByLabelText('Second',{selector:'video'});
 expect(firstSignal.aborted).toBe(true);
 await act(async()=>finishFirst());
 expect(videoApi.exchange).toHaveBeenCalledOnce();expect(videoApi.exchange.mock.calls[0][0]).toBe(secondGrant);
 expect(screen.queryByLabelText('First',{selector:'video'})).toBeNull();
});

it('rejects a playback grant for a different package before cookie exchange',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'r1',title:'Replaced package',packageId}]);
 videoApi.grant.mockResolvedValue({packageId:'b'.repeat(32),expiresAt:new Date(Date.now()+3600000).toISOString()});
 const view=render(progressWatch());
 await screen.findByRole('alert');
 expect(videoApi.exchange).not.toHaveBeenCalled();expect(view.container.querySelector('video')).toBeNull();
});

it.each(['pending','ready',undefined])('keeps the original player UI without audio operations: %s',async audioState=>{
 state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Unchanged controls',packageId}]);
 videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audioState,audio:audioState==='ready'?{version:'aac-hls-v1',playlistPath:'audio/aac-hls-v1/index.m3u8'}:undefined});videoApi.exchange.mockResolvedValue(playbackUrl);
 const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 await screen.findByLabelText('Unchanged controls');
 expect(container.querySelector('video')).not.toBeNull();
 expect(screen.queryAllByRole('button',{name:/^(Audio only|Video|Audio preparing|Audio unavailable|Check audio availability)$/})).toHaveLength(0);
});

describe('transparent VOD background playback',()=>{
 const derivative={version:'aac-hls-v1',playlistPath:'audio/aac-hls-v1/index.m3u8'};
 const position=(audio:HTMLMediaElement,time=64)=>{Object.defineProperty(audio,'duration',{configurable:true,value:120});Object.defineProperty(audio,'readyState',{configurable:true,value:4});fireEvent.loadedMetadata(audio);audio.currentTime=time;audio.playbackRate=1.5;fireEvent.rateChange(audio);fireEvent.timeUpdate(audio);};
 it('uses the foreground video clock for sharing without a second visible player or mode controls',async()=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',publicId:'aB_012-xyzQ',title:'Background meeting',packageId}]);
  videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:derivative});videoApi.exchange.mockResolvedValue(playbackUrl);
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
  await screen.findByLabelText('Background meeting');const audio=container.querySelector('audio')!;expect(audio).not.toBeNull();await waitFor(()=>expect(audio.src).toBe(playbackUrl.replace('master.m3u8',derivative.playlistPath)));position(container.querySelector('video')!);audio.currentTime=12;
  expect(container.querySelector('video')).not.toBeNull();expect(audio.controls).toBe(false);
  expect(interactions.mock.lastCall?.[0].publicId).toBe('aB_012-xyzQ');expect(interactions.mock.lastCall?.[0].currentTime()).toBe(64);
  expect(videoApi.grant).toHaveBeenCalledOnce();expect(videoApi.exchange).toHaveBeenCalledOnce();
 });
 it.each([['ready',false],['denied',false],['denied-stalled',false],['removed',false],['ready',true],['denied',true],['denied-stalled',true],['removed',true]] as const)('renews the audible owner and immediately stops unsafe playback: %s, hidden=%s',async(outcome,hidden)=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Renew background',packageId}]);
  let count=0;videoApi.grant.mockImplementation(async()=>{count++;if(count>1&&outcome.startsWith('denied'))throw new HhcWebApiError(403,'forbidden','Denied');return{packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:count===2&&outcome==='removed'?undefined:derivative};});videoApi.exchange.mockResolvedValue(playbackUrl);
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>{fireEvent.click(play);});
  const audio=container.querySelector('audio')!,originalVideo=container.querySelector('video')!;position(originalVideo);if(hidden){vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));position(audio,80);}const expectedTime=hidden?80:64;const loads=vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length;
  if(outcome==='denied-stalled')videoApi.list.mockImplementation(()=>new Promise(()=>{}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(45*60000);});expect(videoApi.grant).toHaveBeenCalledTimes(2);
  if(outcome==='ready'){expect(container.querySelector('audio')).toBe(audio);expect(container.querySelector('video')).toBe(originalVideo);expect((hidden?audio:originalVideo).currentTime).toBe(expectedTime);expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(loads);}
  if(outcome.startsWith('denied')){expect(container.querySelector('audio')).toBeNull();expect(container.querySelector('video')).toBeNull();expect(videoApi.clear).toHaveBeenCalledWith(playbackUrl);const paused=vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts;expect(paused).toContain(audio);expect(paused).toContain(originalVideo);}
  if(outcome==='removed'){expect(container.querySelector('audio')).toBeNull();const video=container.querySelector('video')!;fireEvent.loadedMetadata(video);expect(video.currentTime).toBe(expectedTime);expect(video.playbackRate).toBe(1.5);await act(async()=>{await vi.advanceTimersByTimeAsync(45*60000);});expect(container.querySelector('audio')).toBeNull();expect(container.querySelector('video')).toBe(video);}
 });
 it.each(['removed','denied'])('preserves the fixed return bookmark or stops both transports during recovery: %s',async outcome=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Returning renewal',packageId}]);let count=0;
  videoApi.grant.mockImplementation(async()=>{if(++count>1&&outcome==='denied')throw new HhcWebApiError(403,'forbidden','Denied');return {packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:count===1?derivative:undefined};});videoApi.exchange.mockResolvedValue(playbackUrl);
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>{fireEvent.click(play);});
  const video=container.querySelector('video')!,audio=container.querySelector('audio')!;position(video,20);const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));position(audio,84);Object.defineProperty(video,'seeking',{configurable:true,value:true});visibility.mockReturnValue('visible');fireEvent(document,new Event('visibilitychange'));audio.currentTime=99;
  expect(video.currentTime).toBe(84);await act(async()=>{await vi.advanceTimersByTimeAsync(45*60000);});
  if(outcome==='denied'){expect(container.querySelector('video')).toBeNull();expect(container.querySelector('audio')).toBeNull();expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts).toEqual(expect.arrayContaining([video,audio]));}
  else{expect(container.querySelector('audio')).toBeNull();const replacement=container.querySelector('video')!;fireEvent.loadedMetadata(replacement);expect(replacement.currentTime).toBe(84);expect(replacement.playbackRate).toBe(1.5);}
 });
 it('serializes expiry cleanup after an in-flight cookie exchange and removes both media',async()=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Cookie order',packageId}]);videoApi.clear.mockClear();
  videoApi.grant.mockImplementation(async()=>({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:derivative}));let finish!:(url:string)=>void;
  videoApi.exchange.mockResolvedValueOnce(playbackUrl).mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve;}));
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>{fireEvent.click(play);});
  expect(container.querySelector('audio')).not.toBeNull();await act(async()=>{await vi.advanceTimersByTimeAsync(60*60000);});
  expect(container.querySelector('audio')).toBeNull();expect(container.querySelector('video')).toBeNull();expect(videoApi.clear).not.toHaveBeenCalled();
  await act(async()=>{finish(playbackUrl);});expect(videoApi.clear).toHaveBeenCalledWith(playbackUrl);expect(container.querySelector('audio')).toBeNull();
 });
 it.each([false,true])('falls back once at the active owner bookmark without a new grant, hidden=%s',async hidden=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Fallback',packageId}]);videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:derivative});videoApi.exchange.mockResolvedValue(playbackUrl);
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);await screen.findByLabelText('Fallback');const audio=container.querySelector('audio')!;await waitFor(()=>expect(audio.src).toBe(playbackUrl.replace('master.m3u8',derivative.playlistPath)));position(container.querySelector('video')!,42);if(hidden){vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));}position(audio,64);fireEvent.error(audio);
  expect(container.querySelector('audio')).toBeNull();const video=container.querySelector('video')!;fireEvent.loadedMetadata(video);expect(video.currentTime).toBe(hidden?64:42);expect(video.playbackRate).toBe(1.5);expect(videoApi.grant).toHaveBeenCalledOnce();
  Object.defineProperty(video,'error',{configurable:true,value:{code:2}});fireEvent.error(video);expect(await screen.findByText('Cannot play')).toBeVisible();expect(container.querySelector('audio')).toBeNull();
 });
 it('keeps an in-flight renewal valid when audio falls back to video',async()=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Fallback renewal',packageId}]);videoApi.clear.mockClear();
  videoApi.grant.mockImplementation(async()=>({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:derivative}));let finish!:(url:string)=>void;
  videoApi.exchange.mockResolvedValueOnce(playbackUrl).mockImplementationOnce(()=>new Promise<string>(resolve=>{finish=resolve;}));
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>{fireEvent.click(play);});await act(async()=>{position(container.querySelector('video')!,42);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(45*60000);});await act(async()=>{fireEvent.error(container.querySelector('audio')!);});expect(container.querySelector('audio')).toBeNull();
  await act(async()=>{finish(playbackUrl);});expect(videoApi.clear).not.toHaveBeenCalled();expect(container.querySelector('audio')).toBeNull();expect(container.querySelector('video')).not.toBeNull();
 });
 it('records only the current owner media events across handoff',async()=>{
  sessionStorage.setItem('hhc.playbackDiagnostics','1');
  try{
   state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Owner diagnostics',packageId}]);videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:derivative});videoApi.exchange.mockResolvedValue(playbackUrl);
   const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);await screen.findByLabelText('Owner diagnostics');const video=container.querySelector('video')!,audio=container.querySelector('audio')!;
   await waitFor(()=>expect(audio.src).toBe(playbackUrl.replace('master.m3u8',derivative.playlistPath)));position(video,30);audio.currentTime=5;
   const events=window.hhcPlaybackDiagnostics!.events;events.length=0;fireEvent.waiting(video);fireEvent.waiting(audio);expect(events.map(event=>[event.event,event.currentTime])).toEqual([['waiting',30]]);
   const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));audio.currentTime=45;events.length=0;fireEvent.waiting(audio);fireEvent.waiting(video);expect(events.map(event=>[event.event,event.currentTime])).toEqual([['waiting',45]]);visibility.mockReturnValue('visible');fireEvent(document,new Event('visibilitychange'));events.length=0;fireEvent.waiting(video);fireEvent.waiting(audio);expect(events.map(event=>[event.event,event.currentTime])).toEqual([['waiting',45]]);
  }finally{sessionStorage.removeItem('hhc.playbackDiagnostics');delete window.hhcPlaybackDiagnostics;}
 });
 it.each([false,true])('does not poll readiness or replace a running video when later audio becomes ready, hidden=%s',async hidden=>{
  state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Late ready',packageId}]);let calls=0;
  videoApi.grant.mockImplementation(async()=>({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audioState:++calls===1?'pending':'ready',audio:calls===1?undefined:derivative}));videoApi.exchange.mockResolvedValue(playbackUrl);
  const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>{fireEvent.click(play);});const video=container.querySelector('video');
  if(hidden){vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');fireEvent(document,new Event('visibilitychange'));}
  await act(async()=>{await vi.advanceTimersByTimeAsync(5*60000);});expect(videoApi.grant).toHaveBeenCalledOnce();
  await act(async()=>{await vi.advanceTimersByTimeAsync(40*60000);});expect(videoApi.grant).toHaveBeenCalledTimes(2);expect(container.querySelector('audio')).toBeNull();expect(container.querySelector('video')).toBe(video);
 });
});

describe('member video gate', () => {
  it.each([['anonymous', 'loading'], ['authenticated', 'denied']])('keeps the %s/%s home redirect', async (auth, access) => {
    state.auth = auth; state.access = access;
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en'));
    expect(list).not.toHaveBeenCalled();
  });

  it.each(['list','watch'] as const)('persists automatic covers without an explicit selection on the %s surface',async view=>{
    vi.stubGlobal('indexedDB',new IDBFactory());
    try{
      state.auth='authenticated';state.access='available';
      vi.spyOn(URL,'createObjectURL').mockImplementation(()=>`blob:${crypto.randomUUID()}`);
      vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
      const recording={id:'r1',title:'Automatic cover',packageId};
      list.mockResolvedValue([recording]);
      videoApi.cover.mockResolvedValue(new NodeBlob(['jpeg'],{type:'image/jpeg'}) as unknown as Blob);
      const show=()=>render(<PrivateCoverProvider accountId="member" cache={new PrivateCoverCache()}><MemberVideoZone locale="en" messages={messages} hero={null} view={view} recordingId={view==='watch'?'r1':undefined}/></PrivateCoverProvider>);
      const first=show();await screen.findAllByAltText('Automatic cover');first.unmount();
      const restored=show();await screen.findAllByAltText('Automatic cover');
      expect(videoApi.cover).toHaveBeenCalledOnce();restored.unmount();
      list.mockResolvedValue([{...recording,selectedCoverId:'custom-cover'}]);
      show();await screen.findAllByAltText('Automatic cover');
      expect(videoApi.cover).toHaveBeenCalledTimes(2);
    }finally{cleanup();vi.unstubAllGlobals();}
  });
  it('does not start twice or discard a bookmark when switching a live watch route to VOD',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Meeting',packageId}]);
    videoApi.liveList.mockResolvedValue([{id:'r1',captureId:packageId,title:'Meeting live',liveState:'ended',createdAt:'2026-10-07T00:00:00Z',progress:{mediaEndSeconds:120}}]);
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
    Object.assign(liveSession.bookmark,{current:{time:60,paused:true,rate:1.5,quality:'auto',intent:'dvr'}});
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    fireEvent.click(await screen.findByRole('button',{name:'Continue with the published recording'}));
    const video=await screen.findByLabelText('Meeting') as HTMLVideoElement;
    await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));
    fireEvent.loadedMetadata(video);
    expect(videoApi.grant).toHaveBeenCalledTimes(1);expect(videoApi.exchange).toHaveBeenCalledTimes(1);
    expect(video.currentTime).toBe(60);expect(video.playbackRate).toBe(1.5);expect(video.play).not.toHaveBeenCalled();
  });
  it('plays an available recording when the live index is offline',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Meeting',packageId}]);videoApi.liveList.mockRejectedValue(new Error('Live index offline'));
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    const video=await screen.findByLabelText('Meeting');
    await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));
    expect(videoApi.grant).toHaveBeenCalledTimes(1);
  });

  it('prepares a watch route automatically and keeps failed grants stopped until retry',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Meeting',packageId}]);
    videoApi.grant.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    fireEvent.click(await screen.findByRole('button',{name:'Retry'}));
    const video=await screen.findByLabelText('Meeting');
    await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));
    expect(videoApi.grant).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('link',{name:'Recent recordings'})).toBeNull();
  });
  it('aborts automatic playback when navigating to a different recording',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'First'},{id:'r2',title:'Second'}]);
    videoApi.grant.mockImplementation(()=>new Promise(()=>{}));
    const view=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(1));
    const signal=videoApi.grant.mock.calls[0][3];
    view.rerender(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r2"/>);
    await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(2));
    expect(signal.aborted).toBe(true);expect(videoApi.grant.mock.calls[1][0]).toBe('r2');
  });

  it('expands plain-text descriptions without replacing the playing video',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Meeting',description:'<script>alert(1)</script>\nSunday gathering'}]);
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    const video=await screen.findByLabelText('Meeting');
    const summary=screen.getByRole('button',{name:'Show more'});
    const description=screen.getByText(/<script>alert/);
    expect(summary).toHaveAttribute('aria-expanded','false');expect(description).toBeVisible();
    fireEvent.click(summary);expect(summary).toHaveAttribute('aria-expanded','true');expect(description).toBeVisible();
    expect(description.textContent).toBe('<script>alert(1)</script>\nSunday gathering');
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByLabelText('Meeting')).toBe(video);
    fireEvent.click(summary);expect(summary).toHaveAttribute('aria-expanded','false');expect(screen.getByLabelText('Meeting')).toBe(video);
    expect(videoApi.grant).toHaveBeenCalledTimes(1);
  });
  it('omits absent and empty recording descriptions',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Meeting'},{id:'r2',title:'Empty',description:''}]);
    const view=render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    await screen.findByRole('heading',{name:'Meeting'});expect(view.container.querySelector('details')).toBeNull();
    view.rerender(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r2"/>);
    await screen.findByRole('heading',{name:'Empty'});expect(view.container.querySelector('details')).toBeNull();
  });

  it('shows a live-only recording on its watch route without claiming unavailable or requesting VOD',async()=>{
    state.auth='authenticated';state.access='available';
    videoApi.liveList.mockResolvedValue([{id:'r1',captureId:'a'.repeat(32),title:'Sunday live',liveState:'starting',createdAt:'2026-10-07T00:00:00Z',stopAcceptedAt:null,progress:{revision:0,firstSequence:0,lastSequence:-1,mediaEndSeconds:0,lastAdvancedAt:null,endedAt:null,ended:false}}]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
    expect(await screen.findByRole('heading',{name:'Sunday live'})).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();expect(videoApi.grant).not.toHaveBeenCalled();
  });

  it('appends cursor batches, removes count and pagination, and keeps plain watch links',async()=>{
    state.auth='authenticated';state.access='available';
    const items=Array.from({length:15},(_,i)=>({id:`r${i}`,title:`Gathering ${i}`,uploadedAt:new Date(Date.UTC(2026,9,15-i)).toISOString()}));
    list.mockResolvedValue(items.slice(0,12));
    videoApi.listPage.mockResolvedValueOnce({items:items.slice(0,12),nextCursor:'next'}).mockResolvedValueOnce({items:[items[11],...items.slice(12)],nextCursor:null});
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    expect(await screen.findAllByRole('link',{name:/^Gathering/})).toHaveLength(12);
    expect(screen.queryByRole('heading',{name:'Recent recordings'})).toBeNull();
    expect(screen.queryByText(/gatherings/)).toBeNull();
    expect(screen.getAllByRole('link',{name:/^Gathering/})[0]).toHaveAttribute('href','/en/member-videos/r0');
    expect(screen.queryByRole('button',{name:'Next'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Load more'}));
    await waitFor(()=>expect(screen.getAllByRole('link',{name:/^Gathering/})).toHaveLength(15));
    expect(screen.queryByRole('button',{name:'Load more'})).toBeNull();
    expect(videoApi.grant).not.toHaveBeenCalled();
  });
  it('keeps loaded cards after a failed next batch and retries the same cursor',async()=>{
    state.auth='authenticated';state.access='available';
    videoApi.listPage.mockResolvedValueOnce({items:[{id:'first',title:'First'}],nextCursor:'next'}).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({items:[{id:'second',title:'Second'}],nextCursor:null});
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    await screen.findByRole('link',{name:'First'});
    fireEvent.click(screen.getByRole('button',{name:'Load more'}));
    expect(await screen.findByText('Could not load more recordings.')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Retry'}));
    await screen.findByRole('link',{name:'Second'});
    expect(screen.getByRole('link',{name:'First'})).toBeVisible();
    expect(videoApi.listPage.mock.calls[1][0].cursor).toBe('next');expect(videoApi.listPage.mock.calls[2][0].cursor).toBe('next');
  });
  it('requests twelve items, prevents duplicate loads and aborts a pending batch on unmount',async()=>{
    state.auth='authenticated';state.access='available';
    videoApi.listPage.mockResolvedValueOnce({items:[{id:'first',title:'First'}],nextCursor:'next'}).mockImplementationOnce(()=>new Promise(()=>{}));
    const view=render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    await screen.findByRole('link',{name:'First'});
    const loadMore=screen.getByRole('button',{name:'Load more'});
    fireEvent.click(loadMore);fireEvent.click(loadMore);
    expect(videoApi.listPage).toHaveBeenCalledTimes(2);
    expect(videoApi.listPage.mock.calls[0][0].limit).toBe(12);
    const request=videoApi.listPage.mock.calls[1][0];
    expect(request).toMatchObject({limit:12,cursor:'next'});
    expect(request.signal.aborted).toBe(false);
    view.unmount();
    expect(request.signal.aborted).toBe(true);
  });
  it('continues after an empty batch and offers retry when its cursor does not advance',async()=>{
    state.auth='authenticated';state.access='available';
    videoApi.listPage.mockResolvedValueOnce({items:[],nextCursor:'next'}).mockResolvedValueOnce({items:[],nextCursor:'next'});
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    fireEvent.click(await screen.findByRole('button',{name:'Load more'}));
    expect(await screen.findByRole('button',{name:'Retry'})).toBeEnabled();
    expect(screen.queryByText('No recordings')).toBeNull();
    expect(videoApi.listPage).toHaveBeenCalledTimes(2);
  });
  it('uses a compact live label for recovering entries instead of exposing source recovery',async()=>{
    state.access='available';state.auth='authenticated';
    videoApi.liveList.mockResolvedValue([{id:'r1',captureId:packageId,title:'Recovering stream',liveState:'recovering',createdAt:'2026-10-07T00:00:00Z',progress:{mediaEndSeconds:120}}]);
    list.mockResolvedValue([]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    expect(await screen.findByRole('link',{name:'Recovering stream — Live'})).toBeVisible();
    expect(screen.queryByText('Catching up')).not.toBeInTheDocument();
  });
  it.each(['list','search','recommendation','poster'] as const)('renders authenticated live JPEG on the %s surface',async(surface)=>{
    state.auth='authenticated';state.access='available';
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:live-jpeg');
    vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{});
    const live={id:'live',captureId:packageId,title:'Live gathering',liveState:'live',createdAt:new Date().toISOString(),coverRevision:'frame-one',progress:{mediaEndSeconds:120}};
    videoApi.liveList.mockResolvedValue([live]);
    videoApi.liveCover.mockResolvedValue(new Blob(['private jpeg'],{type:'image/jpeg'}));
    list.mockResolvedValue(surface==='recommendation'?[{id:'vod',title:'Previous gathering',packageId}]:[]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list" query={surface==='search'?'gathering':''} recordingId={surface==='recommendation'?'vod':surface==='poster'?'live':undefined}/>);
    expect(await screen.findByAltText('Live gathering')).toHaveAttribute('src','blob:live-jpeg');
    expect(videoApi.liveCover).toHaveBeenCalledWith('live',packageId,expect.any(AbortSignal));
    expect(videoApi.broadcastCover).not.toHaveBeenCalled();
  });
  it('puts livestreams in the same grid before recordings and removes duplicate VOD cards',async()=>{
    state.auth='authenticated';state.access='available';
    const live={id:'r1',captureId:'a'.repeat(32),title:'Sunday live',liveState:'live',createdAt:'2026-10-07T00:00:00Z',stopAcceptedAt:null,progress:{revision:1,firstSequence:0,lastSequence:3,mediaEndSeconds:120,lastAdvancedAt:'2026-10-07T00:02:00Z',endedAt:null,ended:false}};
    videoApi.liveList.mockResolvedValue([live]);list.mockResolvedValue([{id:'r1',title:'Sunday live'},{id:'r2',title:'Earlier'}]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
    await screen.findByRole('link',{name:'Earlier'});
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('Sunday live');
    expect(screen.getAllByRole('article')[0]).toHaveTextContent('Live');
    expect(screen.getByRole('link',{name:'Sunday live — Live'})).toBeVisible();
    expect(screen.getAllByRole('article')[0].parentElement).toBe(screen.getAllByRole('article')[1].parentElement);
  });
  it('uses the requested video and limits other videos to the newest ten', async () => {
    state.auth='authenticated'; state.access='available';
    const items=Array.from({length: 15}, (_, i) => ({id:`r${i}`, title:`Gathering ${i}`, uploadedAt:`2026-10-${String(i+1).padStart(2,'0')}T00:00:00Z`}));
    list.mockResolvedValue(items);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r0"/>);
    await screen.findByRole('heading', {level:2, name:'Gathering 0'});
    const links=screen.getAllByRole('link', {name:/^Gathering/});
    expect(links).toHaveLength(10);
    expect(links[0]).toHaveTextContent('Gathering 14');
    expect(links[9]).toHaveTextContent('Gathering 5');
    expect(screen.queryByRole('link', {name:'Recent recordings'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button', {name:'Next'})).not.toBeInTheDocument();
  });
  it('uses plain watch links throughout the sidebar',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue(Array.from({length:13},(_,i)=>({id:`r${i}`,title:`Gathering ${i}`,uploadedAt:`2026-10-${String(i+1).padStart(2,'0')}T00:00:00Z`})));
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r0"/>);
    await screen.findByRole('heading',{level:2,name:'Gathering 0'});
    for(const link of screen.getAllByRole('link',{name:/^Gathering/}))expect(link.getAttribute('href')).not.toContain('?');
  });
  it('does not substitute the newest video for an unavailable direct link', async () => {
    state.auth='authenticated'; state.access='available';
    list.mockResolvedValue([{id:'available', title:'Other gathering', uploadedAt:'2026-10-01T00:00:00Z'}]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="missing"/>);
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', {name:'Play'})).not.toBeInTheDocument();
    expect(videoApi.grant).not.toHaveBeenCalled();
  });

  it.each([true, false])('refresh keeps manual selection when present=%s, otherwise selects newest', async (present) => {
    state.auth='authenticated';state.access='available';
    const old={id:'old',title:'Older',uploadedAt:'2026-10-01T00:00:00Z'};
    const newer={id:'new',title:'Newer',uploadedAt:'2026-10-04T00:00:00Z'};
    const newest={id:'newest',title:'Newest',uploadedAt:'2026-10-05T00:00:00Z'};
    list.mockResolvedValueOnce([old,newer]).mockResolvedValueOnce(present ? [old,newest,newer] : [newer,newest]);
    videoApi.grant.mockRejectedValue(new HhcWebApiError(404,'not_found','Unavailable'));
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    await screen.findByRole('heading',{level:2,name:'Newer'});
    fireEvent.click(screen.getByRole('button',{name:'Select'}));
    await screen.findByRole('heading',{level:2,name:'Older'});
    fireEvent.click(screen.getByRole('button',{name:'Play'}));
    await waitFor(()=>expect(list).toHaveBeenCalledTimes(2));
    await screen.findByRole('heading',{level:2,name:present ? 'Older' : 'Newest'});
    expect(videoApi.exchange).not.toHaveBeenCalled();
  });
  it('selects newest uploaded recording even when an older recording was featured',async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'old',title:'Older pinned',uploadedAt:'2026-10-01T00:00:00Z',featured:true},{id:'new',title:'Newest',uploadedAt:'2026-10-05T00:00:00Z',featured:false}]);
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    const play=await screen.findByRole('button',{name:'Play'});
    expect(screen.getAllByRole('heading',{level:2})[0]).toHaveTextContent('Newest');
    expect(play).toBeEnabled();
    expect(videoApi.grant).not.toHaveBeenCalled();
  });
  it('reports media failure once per playback attempt without private playback details', async () => {
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Sunday',uploadedAt:null,expiresAt:null,featured:false,packageId}]);
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'PRIVATE-CODE',expiresAt:new Date(Date.now()+3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Play'}));
    const video=await screen.findByLabelText('Sunday');
    Object.defineProperty(video,'error',{configurable:true,value:{code:3,message:'Decode failed'}});fireEvent.error(video); fireEvent.error(video);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(captureHandledError).toHaveBeenCalledExactlyOnceWith(new Error('Member video media playback failed'), {operation:'member-videos.media', tags: {media_code:3, ready_state:0, online:true}});
    fireEvent.click(screen.getByRole('button',{name:'Retry'}));
    const retried=await screen.findByLabelText('Sunday');
    Object.defineProperty(retried,'error',{configurable:true,value:{code:3,message:'Decode failed'}});fireEvent.error(retried);
    expect(captureHandledError).toHaveBeenCalledTimes(2);
  });
  it('requests a fresh grant when the network returns after a playback network error', async () => {
    state.auth='authenticated'; state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Sunday',packageId}]);
    videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Play'}));
    const video=await screen.findByLabelText('Sunday');
    Object.defineProperty(video,'error',{value:{code:2},configurable:true});
    fireEvent.error(video);
    await screen.findByRole('button',{name:'Retry'});
    fireEvent(window,new Event('online'));
    await waitFor(()=>expect(videoApi.exchange).toHaveBeenCalledTimes(2));
    expect(videoApi.grant).toHaveBeenCalledTimes(2);
  });
  it('allows another play after changing selection during a pending grant', async () => {
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue(['first','second'].map(id=>({id,title:id,uploadedAt:null,expiresAt:null,featured:false})));
    videoApi.grant.mockImplementation(()=>new Promise(()=>{}));
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Play'}));
    expect(screen.getByRole('status')).toHaveTextContent('Preparing');
    expect(screen.queryByRole('button',{name:'Play'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Select'}));
    expect(screen.getByRole('button',{name:'Play'})).toBeEnabled();
  });
  it('does not renew every second when the recording deadline caps the grant', async () => {
    state.auth='authenticated';state.access='available';
    const expiresAt=new Date(Date.now()+5*60000).toISOString();
    list.mockResolvedValue([{id:'r1',title:'Soon expires',uploadedAt:null,expiresAt,featured:false,packageId}]);
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'CODE',expiresAt});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    const play=await screen.findByRole('button',{name:'Play'});
    vi.useFakeTimers();
    await act(async()=>{fireEvent.click(play)});
    for(let second=0;second<31;second++) await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});
    expect(videoApi.grant.mock.calls.length).toBeLessThanOrEqual(2);
    expect(screen.getByLabelText('Soon expires')).toHaveAttribute('src',playbackUrl);
  });
  it('renews the same package and session without reloading or resetting playback', async () => {
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue([{id:'r1',title:'Sunday',uploadedAt:null,expiresAt:new Date(Date.now()+86400000).toISOString(),featured:false,packageId}]);
    videoApi.grant.mockImplementation(async()=>({packageId,watermarkCode:'CODE',expiresAt:new Date(Date.now()+3600000).toISOString(),renditions:[{name:'720p'},{name:'1080p'}]}));
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    const play=await screen.findByRole('button',{name:'Play'});
    vi.useFakeTimers();
    await act(async()=>{fireEvent.click(play)});
    const video=screen.getByLabelText('Sunday') as HTMLVideoElement;
    expect(video).toHaveAttribute('src',playbackUrl);
    video.currentTime=1234;
    const loads=vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length;
    await act(async()=>{await vi.advanceTimersByTimeAsync(45*60000)});
    expect(videoApi.grant).toHaveBeenCalledTimes(2);
    expect(videoApi.grant.mock.calls[1].slice(0,3)).toEqual(videoApi.grant.mock.calls[0].slice(0,3));
    expect(videoApi.grant.mock.calls[1][2]).toBe(packageId);
    expect(videoApi.exchange).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Sunday')).toBe(video);
    expect(video.currentTime).toBe(1234);
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(loads);
  });
  it('excludes the selected recording without paginating the remaining cards', async () => {
    state.auth = 'authenticated'; state.access = 'available';
    const records = Array.from({length:18},(_,index)=>({id:`r-${index}`,title:`Recording ${index}`,uploadedAt:new Date(Date.UTC(2026,8,28-index)).toISOString(),expiresAt:'2026-10-28T02:00:00Z',status:'published',featured:false,hidden:false,version:1,packageId,durationSeconds:9000}));
    list.mockResolvedValue(records);
    render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    await screen.findByRole('heading',{level:2,name:'Recording 0'});
    expect(screen.getAllByRole('article')).toHaveLength(17);
    expect(screen.queryByRole('heading',{level:3,name:'Recording 0'})).not.toBeInTheDocument();
    expect(screen.queryByText(/2 hours 30 minutes/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Available until/)).not.toBeInTheDocument();
    expect(screen.getByTitle('Uploaded · Sep 28, 2026')).toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Next'})).toBeNull();
    expect(screen.getByRole('heading',{level:2,name:'Recording 0'})).toBeInTheDocument();
  });
  it('moves the chosen card to the player and restores the previous selection to the list', async()=>{
    state.auth='authenticated';state.access='available';
    list.mockResolvedValue(['First','Second'].map((title,index)=>({id:`r${index}`,title,uploadedAt:`2026-10-0${4-index}T07:06:00Z`,expiresAt:'2026-11-03T07:06:00Z',featured:false})));
    render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);
    await screen.findByRole('heading',{level:2,name:'First'});
    expect(screen.queryByRole('heading',{level:3,name:'First'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Select'}));
    await waitFor(()=>expect(screen.getByRole('heading',{level:2,name:'Second'})).toHaveFocus());
    expect(screen.getByRole('heading',{level:3,name:'First'})).toBeInTheDocument();
    expect(screen.queryByRole('heading',{level:3,name:'Second'})).not.toBeInTheDocument();
    await waitFor(()=>expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled());
  });
  it('overlays only the pseudonymous watermark after playback authorization', async () => {
    vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(390);
    vi.spyOn(HTMLElement.prototype,'clientHeight','get').mockReturnValue(220);
    vi.spyOn(HTMLVideoElement.prototype,'videoWidth','get').mockReturnValue(1920);
    vi.spyOn(HTMLVideoElement.prototype,'videoHeight','get').mockReturnValue(1080);
    state.auth = 'authenticated'; state.access = 'available';
    list.mockResolvedValue([{id:'r1',title:'Sunday',uploadedAt:'2026-09-28T02:00:00Z',expiresAt:'2026-10-28T02:00:00Z',status:'published',featured:false,hidden:false,version:1,packageId}]);
    videoApi.grant.mockResolvedValue({packageId,watermarkCode:'A123B456',expiresAt:new Date(Date.now()+3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    fireEvent.click(await screen.findByRole('button',{name:'Play'}));
    const marks = await screen.findAllByText('A123B456');
    expect(marks).toHaveLength(4);
    expect(marks[0].parentElement).toHaveAttribute('aria-hidden','true');
    expect(screen.getByLabelText('Sunday').getAttribute('controlslist')).toContain('nodownload');
  });
  it('does not fetch or reveal recording content before entitlement and redirects denied members', async () => {
    const view = render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByText('Member Videos')).not.toBeInTheDocument();
    state.auth = 'authenticated'; state.access = 'denied';
    view.rerender(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en'));
    expect(list).not.toHaveBeenCalled();
  });

  it('loads the authorized empty state', async () => {
    state.auth = 'authenticated'; state.access = 'available';
    render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    expect(await screen.findByText('No recordings')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
  });
  it('shows a fail-closed message when account authorization is unavailable', () => {
    state.auth = 'unavailable'; state.access = 'unavailable';
    render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Unavailable');
    expect(screen.queryByText('Member Videos')).not.toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });
  it('returns home after an authorized list still receives 401', async () => {
    state.auth = 'authenticated'; state.access = 'available';
    videoApi.list.mockRejectedValue(new HhcWebApiError(401, 'unauthorized', 'Expired'));
    render(<MemberVideoZone locale="en" messages={messages} hero={<h1>Member Videos</h1>} />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/en'));
    expect(screen.queryByText('No recordings')).not.toBeInTheDocument();
  });
});

it('uses server search batches and opens watch routes without carrying the query',async()=>{
 state.auth='authenticated';state.access='available';
 videoApi.listPage.mockResolvedValue({items:[{id:'r1',title:'Faith meeting',description:'Hope together',uploadedAt:'2026-10-08T00:00:00Z'}],nextCursor:'next'});
 videoApi.liveList.mockResolvedValue([{id:'live',captureId:packageId,title:'Faith live',description:'Hope today',liveState:'live',createdAt:'2026-10-09T00:00:00Z'}]);
 render(<MemberVideoZone view="list" query="faith" locale="en" messages={{...messages,search:{results:'Results for {query}',empty:'No results for {query}',clear:'Clear search',tooLong:'Invalid query'}}} hero={<div>Browse hero</div>}/>);
 await screen.findByRole('link',{name:'Faith meeting'});
 expect(videoApi.listPage).toHaveBeenCalledWith(expect.objectContaining({limit:12,q:'faith'}));
 expect(videoApi.liveList).toHaveBeenCalledWith(expect.any(AbortSignal),'faith');
 expect(screen.getByRole('heading',{name:'Results for faith'})).toBeInTheDocument();
 expect(screen.queryByText('Browse hero')).not.toBeInTheDocument();
 expect(screen.getByText('Hope together')).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Faith meeting'})).toHaveAttribute('href','/en/member-videos/r1');
 fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 await waitFor(()=>expect(videoApi.listPage).toHaveBeenCalledWith(expect.objectContaining({cursor:'next',q:'faith'})));
});
it('does not query media for an invalid search and offers a clear action',async()=>{
 state.auth='authenticated';state.access='available';
 render(<MemberVideoZone view="list" query="bad" invalidQuery locale="en" messages={{...messages,search:{results:'Results for {query}',empty:'No results for {query}',clear:'Clear search',tooLong:'Invalid query'}}} hero={null}/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('Invalid query');
 expect(videoApi.listPage).not.toHaveBeenCalled();expect(videoApi.liveList).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('link',{name:'Clear search'}));
 expect(screen.getByRole('link',{name:'Clear search'})).toHaveAttribute('href','/en/member-videos');
});

it('aborts a previous query and rejects its late response after the query changes',async()=>{
 state.auth='authenticated';state.access='available';
 let finish!:(value:unknown)=>void;
 videoApi.listPage.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValue({items:[{id:'r2',title:'Hope meeting'}],nextCursor:null});
 const {rerender}=render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 const previousSignal=videoApi.listPage.mock.calls[0][0].signal as AbortSignal;
 rerender(<MemberVideoZone view="list" query="hope" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'Hope meeting'});expect(previousSignal.aborted).toBe(true);
 await act(async()=>finish({items:[{id:'r1',title:'Old result'}],nextCursor:null}));
 expect(screen.queryByText('Old result')).not.toBeInTheDocument();
});
it('keeps watch selection and other recommendations independent of the source query',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'r1',title:'Selected'}, {id:'r2',title:'Other latest recording'}]);
 render(<MemberVideoZone query="faith" recordingId="r1" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('heading',{name:'Selected'});
 expect(videoApi.listPage).not.toHaveBeenCalled();expect(videoApi.liveList).toHaveBeenCalledWith(expect.any(AbortSignal),undefined);
 expect(screen.getByRole('link',{name:'Other latest recording'})).toHaveAttribute('href','/en/member-videos/r2');
 expect(screen.queryByRole('link',{name:'Back to search results'})).not.toBeInTheDocument();
});


it('repeats the same query with a fresh first page',async()=>{
 state.auth='authenticated';state.access='available';
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'r1',title:'Before'}],nextCursor:'next'}).mockResolvedValueOnce({items:[{id:'r2',title:'After'}],nextCursor:null});
 render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'Before'});
 act(()=>window.dispatchEvent(new Event(videoSearchRefreshEvent)));
 await screen.findByRole('link',{name:'After'});
 expect(screen.queryByRole('link',{name:'Before'})).not.toBeInTheDocument();
 expect(videoApi.listPage.mock.calls[1][0]).not.toHaveProperty('cursor');
});

it('clears the old continuation while a same-query fresh head is pending',async()=>{
 state.auth='authenticated';state.access='available';
 let finish!:(value:unknown)=>void;
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'old',title:'Before'}],nextCursor:'old-next'}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'Before'});
 act(()=>window.dispatchEvent(new Event(videoSearchRefreshEvent)));
 expect(screen.queryByRole('button',{name:'Load more'})).not.toBeInTheDocument();
 expect(videoApi.listPage).toHaveBeenCalledTimes(2);
 await act(async()=>finish({items:[{id:'new',title:'After'}],nextCursor:'fresh-next'}));
 await screen.findByRole('link',{name:'After'});
 videoApi.listPage.mockResolvedValueOnce({items:[],nextCursor:null});
 fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 await waitFor(()=>expect(videoApi.listPage.mock.calls[2][0]).toHaveProperty('cursor','fresh-next'));
});
it('preserves a displaced head boundary and older continuation when live becomes a recording',async()=>{
 state.auth='authenticated';state.access='available';
 const record=(id:string,day:number)=>({id,title:id,uploadedAt:new Date(Date.UTC(2026,8,30-day)).toISOString()});
 const oldHead=Array.from({length:12},(_,i)=>record(`a${i+1}`,i+1));
 const older=Array.from({length:12},(_,i)=>record(`a${i+13}`,i+13));
 const completed=record('completed',0);
 videoApi.listPage.mockResolvedValueOnce({items:oldHead,nextCursor:'c12'}).mockResolvedValueOnce({items:older,nextCursor:'c24'}).mockResolvedValueOnce({items:[completed,...oldHead.slice(0,11)],nextCursor:'c11'}).mockResolvedValue({items:[],nextCursor:null});
 videoApi.liveList.mockResolvedValueOnce([{id:'completed',captureId:packageId,title:'Live before',liveState:'live'}]).mockResolvedValue([]);
 let poll:(()=>void)|undefined;
 const setTimeout=globalThis.setTimeout.bind(globalThis);
 vi.spyOn(window,'setTimeout').mockImplementation((callback,delay,...args)=>{
   if(delay===30000){poll=callback as ()=>void;return setTimeout(()=>{},30000);}
   return setTimeout(callback,delay,...args);
 });
 render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'a12'});fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 await screen.findByRole('link',{name:'a24'});
 await waitFor(()=>expect(poll).toBeDefined());await act(async()=>poll!());
 await screen.findByRole('link',{name:'completed'});
 expect(screen.getByRole('link',{name:'a12'})).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'a24'})).toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'Live before'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 await waitFor(()=>expect(videoApi.listPage.mock.calls[3][0]).toHaveProperty('cursor','c24'));
});


it.each([0,240])('retries VOD at its frozen position with media origin %s',async origin=>{
 state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Meeting',packageId}]);
 videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording:{id:'r1',title:'Meeting',packageId},live:null,mediaStartSeconds:origin,durationSeconds:7200});
 videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 const video=await screen.findByLabelText('Meeting') as HTMLVideoElement;await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));
 Object.defineProperty(video,'duration',{configurable:true,value:7200});fireEvent.loadedMetadata(video);video.currentTime=2820;video.playbackRate=1.5;Object.defineProperty(video,'paused',{configurable:true,value:false});fireEvent.play(video);fireEvent.timeUpdate(video);
 Object.defineProperty(video,'error',{configurable:true,value:{code:3,message:'Decode failed'}});fireEvent.error(video);video.currentTime=0;fireEvent.pause(video);fireEvent.timeUpdate(video);vi.mocked(video.play).mockClear();
 fireEvent.click(screen.getByRole('button',{name:'Retry'}));const resumed=await screen.findByLabelText('Meeting') as HTMLVideoElement;
 await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(2));fireEvent.loadedMetadata(resumed);
 expect(resumed.currentTime).toBe(2820);expect(resumed.playbackRate).toBe(1.5);expect(resumed.play).toHaveBeenCalled();
});

it('attempts playback again after an initial media failure without an invented pause',async()=>{
 state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Initial failure',packageId}]);vi.spyOn(HTMLMediaElement.prototype,'canPlayType').mockReturnValue('probably');videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),watermarkCode:'TRACE',renditions:[]});videoApi.exchange.mockResolvedValue(playbackUrl);
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);const video=await screen.findByLabelText('Initial failure',{selector:'video'}) as HTMLVideoElement;await waitFor(()=>expect(video.src).toBe(playbackUrl));Object.defineProperty(video,'error',{configurable:true,value:{code:3,message:'Decode failed'}});fireEvent.error(video);fireEvent.click(screen.getByRole('button',{name:'Retry'}));await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(2));await waitFor(()=>expect(screen.getByLabelText('Initial failure',{selector:'video'})).not.toBe(video));const resumed=screen.getByLabelText('Initial failure',{selector:'video'}) as HTMLVideoElement;await waitFor(()=>expect(resumed.src).toBe(playbackUrl));vi.mocked(resumed.play).mockClear();fireEvent.loadedMetadata(resumed);expect(resumed.play).toHaveBeenCalledOnce();
});

it('starts a fresh search page after opening a result without restoring list depth or scroll',async()=>{
 state.auth='authenticated';state.access='available';
 const scroll=vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'r1',title:'First'}],nextCursor:'next'}).mockResolvedValueOnce({items:[{id:'r2',title:'Second'}],nextCursor:'tail'});
 const first=render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'First'});fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 fireEvent.click(await screen.findByRole('link',{name:'Second'}));first.unmount();
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'r1',title:'Fresh first'}],nextCursor:'fresh-next'});
 render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'Fresh first'});
 expect(videoApi.listPage).toHaveBeenCalledTimes(3);expect(videoApi.listPage.mock.calls[2][0]).not.toHaveProperty('cursor');expect(scroll).not.toHaveBeenCalled();
});


it('noWatchBottomGap resets the document inset only when the watch container takes over', () => {
 const css = readFileSync('src/features/member-videos/MemberVideoZone.module.css', 'utf8');
 const takeover = css.match(/:global\(body\):has\(\.watch \[data-video-watch\]\)\s*\{([^}]+)\}/)?.[1];
 expect(takeover).toMatch(/padding-bottom:\s*0/);
 expect(takeover).toMatch(/--site-bottom-inset:\s*env\(safe-area-inset-bottom/);
});

it('only takes over the shared link layout while an authorized watch is mounted', async () => {
  const page = () => <MemberVideoZone publicId="FA0AoBO02uU" locale="en" messages={{...messages, signIn:'Sign in'}} hero={null}/>;
  state.auth = 'anonymous'; state.access = 'denied';
  const view = render(page());
  expect(screen.getByRole('button', {name: 'Sign in'})).toBeVisible();
  expect(view.container.querySelector('[data-video-watch]')).toBeNull();
  state.auth = 'authenticated'; state.access = 'available';
  videoApi.watch.mockResolvedValue({recordingId:'r1', view:'waiting', title:'Scheduled gathering', scheduledAt:'2026-10-10T03:00:00Z', serverNow:'2026-10-10T02:00:00Z', stateRevision:1, recording:null, live:null});
  view.rerender(page());
  const title = await screen.findByRole('heading', {name: 'Scheduled gathering'});
  expect(title.closest('[data-video-watch]')).toBeVisible();
  expect(view.container.querySelector('[data-watch-back]')).toHaveAttribute('href', '/en/member-videos');
  state.access = 'denied';
  view.rerender(page());
  expect(screen.getByRole('alert')).toBeVisible();
  expect(view.container.querySelector('[data-video-watch]')).toBeNull();
  expect(title).not.toBeInTheDocument();
});

it('shows an unlisted scheduled watch without requesting playback',async()=>{
 state.auth='authenticated';state.access='available';
 videoApi.watch.mockResolvedValue({recordingId:'r1',view:'waiting',title:'Scheduled gathering',description:'Welcome',scheduledAt:'2026-10-10T03:00:00Z',serverNow:'2026-10-10T02:00:00Z',stateRevision:1,recording:null,live:null});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 expect(await screen.findByRole('heading',{name:'Scheduled gathering'})).toBeVisible();
 expect(screen.getByText('Starts in 01:00:00')).toBeVisible();
 expect(videoApi.grant).not.toHaveBeenCalled();expect(screen.queryByText('Expired')).toBeNull();
});
it('does not use a stale live index after the watch resolver reports cancellation',async()=>{
 state.auth='authenticated';state.access='available';
 videoApi.liveList.mockResolvedValue([{id:'r1',captureId:packageId,title:'Stale live',liveState:'live',progress:{mediaEndSeconds:120}}]);
 videoApi.watch.mockResolvedValue({recordingId:'r1',view:'cancelled',title:'Cancelled gathering',scheduledAt:null,serverNow:'2026-10-10T02:00:00Z',stateRevision:2,recording:null,live:null});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 expect((await screen.findByText('This livestream was cancelled')).closest('[data-video-watch]')).toBeVisible();
 expect(document.querySelector('[data-watch-back]')).toHaveAttribute('href','/en/member-videos');
 expect(screen.queryByRole('heading',{name:'Stale live'})).toBeNull();
 expect(videoApi.grant).not.toHaveBeenCalled();
});
it('keeps a live viewer bookmark until the explicit projected VOD handoff',async()=>{
 state.auth='authenticated';state.access='available';
 const live={id:'r1',captureId:packageId,title:'Broadcast live',liveState:'live',createdAt:'2026-10-10T00:00:00Z',progress:{mediaEndSeconds:600}};
 const base={recordingId:'r1',title:'Broadcast',scheduledAt:null,serverNow:'2026-10-10T02:00:00Z',stateRevision:1,mediaStartSeconds:240,durationSeconds:360};
 videoApi.watch.mockResolvedValueOnce({...base,view:'live',live,recording:null}).mockResolvedValue({...base,view:'vod',live:null,recording:{id:'r1',title:'Broadcast recording',packageId}});
 videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
 Object.assign(liveSession.bookmark,{current:{time:80,mediaOriginSeconds:240,paused:true,rate:1.5,quality:'auto',intent:'dvr'}});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 await screen.findByRole('heading',{name:'Broadcast live'});
 fireEvent(document,new Event('visibilitychange'));
 const handoff=await screen.findByRole('button',{name:'Continue with the published recording'});
 expect(interactions.mock.lastCall?.[0].live).toBe(false);
 expect(videoApi.grant).not.toHaveBeenCalled();fireEvent.click(handoff);
 const video=await screen.findByLabelText('Broadcast recording') as HTMLVideoElement;
 await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));fireEvent.loadedMetadata(video);
 expect(video.currentTime).toBe(80);expect(video.playbackRate).toBe(1.5);expect(video.play).not.toHaveBeenCalled();
});
it('plays an authoritative direct VOD while unrelated indexes never respond',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockImplementation(()=>new Promise(()=>{}));videoApi.liveList.mockImplementation(()=>new Promise(()=>{}));
 videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording:{id:'r1',title:'Direct VOD',packageId},live:null,mediaStartSeconds:240,durationSeconds:360});
 videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
 render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
 await waitFor(()=>expect(screen.getByLabelText('Direct VOD')).toHaveAttribute('src',playbackUrl));
});

it('retains a paused non-1x DVR origin through pending End projection and VOD handoff',async()=>{
 state.auth='authenticated';state.access='available';
 const live={id:'r1',captureId:packageId,title:'End DVR',liveState:'live',createdAt:'2026-10-10T00:00:00Z',progress:{mediaEndSeconds:1800}};
 const base={recordingId:'r1',title:'Broadcast',scheduledAt:null,serverNow:'2026-10-10T02:00:00Z',stateRevision:1,mediaStartSeconds:300,durationSeconds:1500};
 videoApi.watch.mockResolvedValue({...base,view:'live',live,recording:null});
 Object.assign(liveSession,{playback:{url:playbackUrl,grant:{liveState:'live',serverNow:base.serverNow,watermarkCode:'trace',progress:live.progress}}});
 liveSession.remember.mockImplementation(value=>Object.assign(liveSession.bookmark,{current:value}));
 videoApi.grant.mockResolvedValue({packageId,watermarkCode:'trace',expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
 try {
  render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>);
  const video=await screen.findByLabelText('End DVR',{selector:'video'}) as HTMLVideoElement;
  await waitFor(()=>expect(video.src).toBe(playbackUrl));
  Object.defineProperty(video,'seekable',{configurable:true,value:{length:1,start:()=>0,end:()=>1500}});
  Object.defineProperty(video,'readyState',{configurable:true,value:4});
  fireEvent.loadedMetadata(video);fireEvent.seeked(video);
  act(()=>{video.currentTime=1000;video.playbackRate=1.5;fireEvent.rateChange(video);fireEvent.pause(video);fireEvent.timeUpdate(video);});
  videoApi.watch.mockResolvedValue({...base,view:'processing',mediaStartSeconds:null,durationSeconds:null,live:null,recording:null});
  await act(async()=>fireEvent(document,new Event('visibilitychange')));
  fireEvent.timeUpdate(video);
  videoApi.watch.mockResolvedValue({...base,view:'vod',live:null,recording:{id:'r1',title:'Final recording',packageId}});
  await act(async()=>fireEvent(document,new Event('visibilitychange')));
  fireEvent.click(await screen.findByRole('button',{name:'Continue with the published recording'}));
  const vod=await screen.findByLabelText('Final recording',{selector:'video'}) as HTMLVideoElement;
  await waitFor(()=>expect(vod.src).toBe(playbackUrl));fireEvent.loadedMetadata(vod);
  expect(vod.currentTime).toBe(1000);expect(vod.playbackRate).toBe(1.5);expect(vod.paused).toBe(true);
 } finally {liveSession.playback=null;liveSession.remember.mockReset();}
});

it('shows matching scheduled broadcasts when search has no live or VOD matches',async()=>{
 state.auth='authenticated';state.access='available';
 videoApi.listPage.mockResolvedValue({items:[],nextCursor:null});
 videoApi.liveList.mockResolvedValue([]);
 videoApi.upcoming.mockResolvedValue({items:[{recordingId:'scheduled',title:'Faith scheduled',view:'waiting',stateRevision:1,scheduledAt:'2026-10-20T00:00:00Z'}],nextCursor:null});
 render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 expect(await screen.findByRole('link',{name:'Faith scheduled'})).toHaveAttribute('href','/en/member-videos/scheduled');
 expect(videoApi.upcoming).toHaveBeenCalledWith(expect.objectContaining({q:'faith'}));
 expect(screen.queryByText('No recordings')).not.toBeInTheDocument();
});

it('keeps the same library skeleton through access and independently pending discovery',async()=>{
 const view=render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
 expect(view.container.querySelector('[data-loading-layout="video-library"]')).not.toBeNull();
 expect(videoApi.listPage).not.toHaveBeenCalled();
 state.access='available';state.auth='authenticated';
 let resolveUpcoming!:(value:unknown)=>void;
 videoApi.upcoming.mockImplementation(()=>new Promise(resolve=>{resolveUpcoming=resolve}));
 videoApi.listPage.mockResolvedValue({items:[{id:'vod',title:'Recorded gathering',uploadedAt:'2026-10-01T00:00:00Z'}],nextCursor:null});
 view.rerender(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
 await waitFor(()=>expect(videoApi.upcoming).toHaveBeenCalled());
 expect(view.container.querySelector('[data-loading-layout="video-library"]')).not.toBeNull();
 expect(screen.queryByRole('link',{name:'Recorded gathering'})).not.toBeInTheDocument();
 await act(async()=>resolveUpcoming({items:[],nextCursor:null}));
 expect(await screen.findByRole('link',{name:'Recorded gathering'})).toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout]')).toBeNull();
});

it('uses search and watch geometry before their data resolves',async()=>{
 const view=render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
 expect(view.container.querySelector('[data-loading-layout="video-search"]')).not.toBeNull();
 view.rerender(<MemberVideoZone view="watch" recordingId="pending" locale="en" messages={messages} hero={null}/>);
 expect(view.container.querySelector('[data-loading-layout="video-watch"]')).not.toBeNull();
});

it('keeps real recommendations instead of an overlapping recommendation skeleton during watch resolution',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'other',title:'Another gathering'}]);
 videoApi.watch.mockImplementation(()=>new Promise(()=>{}));
 const view=render(<MemberVideoZone view="watch" recordingId="pending" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('link',{name:'Another gathering'});
 expect(view.container.querySelector('[data-loading-layout="video-watch"] > [data-loading-recommendations]')).toBeNull();
});

it('keeps VOD behind initial live discovery even if upcoming and recordings finish first',async()=>{
 state.auth='authenticated';state.access='available';
 let finish!:(items:unknown[])=>void;
 videoApi.liveList.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 list.mockResolvedValue([{id:'vod',title:'Earlier recording'}]);
 const view=render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
 await waitFor(()=>expect(videoApi.upcoming).toHaveBeenCalled());
 await act(async()=>{});
 expect(view.container.querySelector('[data-loading-layout="video-library"]')).not.toBeNull();
 expect(screen.queryByRole('link',{name:'Earlier recording'})).not.toBeInTheDocument();
 await act(async()=>finish([]));
 expect(await screen.findByRole('link',{name:'Earlier recording'})).toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout]')).toBeNull();
});

it.each(['', 'faith'])('does not declare %s results empty before live discovery succeeds',async query=>{
 state.auth='authenticated';state.access='available';
 let finish!:(items:unknown[])=>void;
 videoApi.liveList.mockImplementation(()=>new Promise(resolve=>{finish=resolve}));
 const view=render(<MemberVideoZone view="list" query={query} locale="en" messages={messages} hero={null}/>);
 await waitFor(()=>expect(videoApi.upcoming).toHaveBeenCalled());
 await act(async()=>{});
 const empty=query?'No results for faith':messages.empty;
 expect(screen.queryByText(empty)).not.toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout]')).not.toBeNull();
 await act(async()=>finish([]));
 expect(await screen.findByText(empty)).toBeVisible();
 expect(view.container.querySelector('[data-loading-layout]')).toBeNull();
});

it('does not declare empty results after initial live discovery fails',async()=>{
 state.auth='authenticated';state.access='available';
 let fail!:(reason:Error)=>void;
 videoApi.liveList.mockImplementation(()=>new Promise((_,reject)=>{fail=reject}));
 const view=render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
 await waitFor(()=>expect(videoApi.upcoming).toHaveBeenCalled());
 await act(async()=>fail(new Error('Live discovery unavailable')));
 expect(screen.getByText(/Live broadcasts are temporarily unavailable/)).toBeVisible();
 expect(screen.queryByText(messages.empty)).not.toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout]')).toBeNull();
});

it.each(['ready','empty','error'] as const)('keeps recommendation loading independent of an already resolved watch: %s',async outcome=>{
 state.auth='authenticated';state.access='available';
 let finish!:(items:unknown[])=>void,fail!:(reason:Error)=>void;
 const recommendations=new Promise((resolve,reject)=>{finish=resolve;fail=reject});
 list.mockReturnValue(recommendations);
 videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording:{id:'r1',title:'Direct watch',packageId},live:null,mediaStartSeconds:0,durationSeconds:360});
 const view=render(<MemberVideoZone view="watch" recordingId="r1" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('heading',{name:'Direct watch'});
 expect(view.container.querySelector('[data-loading-layout="video-watch"]')).toBeNull();
 expect(view.container.querySelector('[data-loading-recommendations]')).not.toBeNull();
 await act(async()=>outcome==='error'?fail(new Error('Index unavailable')):finish(outcome==='ready'?[{id:'other',title:'Another gathering'}]:[]));
 expect(view.container.querySelector('[data-loading-recommendations]')).toBeNull();
 expect(screen.getByRole('heading',{name:'Direct watch'})).toBeVisible();
 if(outcome==='ready')expect(screen.getByRole('link',{name:'Another gathering'})).toBeVisible();
 if(outcome==='error')expect(screen.getByText(messages.loadError)).toBeVisible();
});


it('keeps an anonymous short-video visitor on the sign-in destination', () => {
 state.auth='anonymous';state.access='denied';
 render(<MemberVideoZone publicId="FA0AoBO02uU" locale="en" messages={{...messages,signIn:'Sign in',shareDescription:'Sign in to watch'}} hero={null}/>);
 fireEvent.click(screen.getByRole('button',{name:'Sign in'}));
 expect(signIn).toHaveBeenCalled();expect(replace).not.toHaveBeenCalled();
});

it('resolves the short locator while retaining the UUID for playback',async()=>{
 state.auth='authenticated';state.access='available';
 const recording={id:'r1',publicId:'FA0AoBO02uU',title:'Canonical video',packageId,uploadedAt:null,expiresAt:new Date(Date.now()+86400000).toISOString(),featured:false};
 list.mockResolvedValue([recording]);
 videoApi.watch.mockResolvedValue({recordingId:'r1',publicId:'FA0AoBO02uU',view:'vod',recording,live:null,title:recording.title,serverNow:new Date().toISOString(),scheduledAt:null,stateRevision:1});
 render(<MemberVideoZone publicId="FA0AoBO02uU" locale="en" messages={messages} hero={null}/>);
 await screen.findByRole('heading',{name:'Canonical video'});
 expect(videoApi.watch).toHaveBeenCalledWith('FA0AoBO02uU',expect.any(AbortSignal));
 await waitFor(()=>expect(videoApi.grant).toHaveBeenCalled());
 expect(videoApi.grant.mock.calls.every(call=>call[0]==='r1')).toBe(true);
 expect(videoApi.list).toHaveBeenCalledTimes(1);
});

it.each([false,true])('preserves lock handoff unless an authority expiry intervenes: %s',async expire=>{
 const playing=new WeakSet<HTMLMediaElement>();let hidden=false;
 vi.spyOn(document,'visibilityState','get').mockImplementation(()=>hidden?'hidden':'visible');
 vi.spyOn(HTMLMediaElement.prototype,'paused','get').mockImplementation(function(this:HTMLMediaElement){return !playing.has(this);});
 vi.spyOn(HTMLMediaElement.prototype,'readyState','get').mockReturnValue(4);
 vi.spyOn(HTMLMediaElement.prototype,'duration','get').mockReturnValue(120);
 vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function(this:HTMLMediaElement){playing.add(this);this.dispatchEvent(new Event('play'));return Promise.resolve();});
 vi.mocked(HTMLMediaElement.prototype.pause).mockImplementation(function(this:HTMLMediaElement){if(playing.delete(this))this.dispatchEvent(new Event('pause'));});
 state.auth='authenticated';state.access='available';list.mockResolvedValue([{id:'r1',title:'Lock interruption',packageId}]);
 videoApi.grant.mockResolvedValueOnce({packageId,expiresAt:new Date(Date.now()+3600000).toISOString(),audio:{version:'aac-hls-v1',playlistPath:'audio/aac-hls-v1/index.m3u8'}}).mockImplementation(()=>new Promise(()=>{}));videoApi.exchange.mockResolvedValue(playbackUrl);
 const {container}=render(<MemberVideoZone locale="en" messages={messages} hero={null}/>);const play=await screen.findByRole('button',{name:'Play'});vi.useFakeTimers();await act(async()=>fireEvent.click(play));
 const video=container.querySelector('video')!,audio=container.querySelector('audio')!;fireEvent.canPlay(video);fireEvent.click(screen.getByRole('button',{name:'Play or pause'}));expect(video.paused).toBe(false);
 act(()=>{playing.delete(audio);playing.delete(video);video.dispatchEvent(new Event('pause'));});
 act(()=>{if(expire)vi.advanceTimersByTime(3600000);hidden=true;document.dispatchEvent(new Event('visibilitychange'));expect(audio.paused).toBe(expire);});
 if(expire)expect(container.querySelector('video')).toBeNull();else expect(audio.muted).toBe(false);
});

describe('persistent member playback', () => {
  const labels = {
    removeResume: 'Remove from continue watching', resume: 'Continue watching', live: 'Return to live', close: 'Close player',
    expand: 'Expand player', minimize: 'Minimize player', move: 'Move player', resize: 'Resize player',
  };

  it('navigates a different thumbnail to its watch page and stops the prior player before resolution', async () => {
    const {PlaybackProvider} = await import('./PlaybackProvider');
    state.auth = 'authenticated'; state.access = 'available';
    const a = {id: 'r1', title: 'First recording', publicId: 'aB_012-xyzQ', packageId};
    const b = {id: 'r2', title: 'Second recording', publicId: 'bB_012-xyzQ', packageId: 'b'.repeat(32)};
    list.mockResolvedValue([a, b]);
    videoApi.upcoming.mockResolvedValue({items: [], nextCursor: null});
    videoApi.grant.mockResolvedValue({packageId, expiresAt: new Date(Date.now() + 3600000).toISOString()});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    function Fixture({route}: {route: 'r1' | 'r2' | 'list'}) {
      return <PlaybackProvider locale="en" labels={labels}>
        <MemberVideoZone locale="en" messages={messages} hero={null} view={route === 'list' ? 'list' : 'watch'} recordingId={route === 'list' ? undefined : route}/>
      </PlaybackProvider>;
    }
    const view = render(<Fixture route="r1"/>);
    await screen.findByLabelText(a.title);
    const video = view.container.querySelector('video')!;
    Object.defineProperty(video,'paused',{configurable:true,value:false});
    fireEvent.playing(video);
    view.rerender(<Fixture route="list"/>);
    await screen.findByRole('link', {name: b.title});
    const thumbnail = view.container.querySelector<HTMLAnchorElement>('a[tabindex="-1"][href="/video/bB_012-xyzQ"]')!;
    expect(thumbnail).not.toBeNull();
    expect(thumbnail).not.toHaveAttribute('aria-hidden','true');
    fireEvent.click(thumbnail, {ctrlKey: true});
    expect(navigate).not.toHaveBeenCalled();
    expect(videoApi.grant).toHaveBeenCalledTimes(1);
    fireEvent.click(thumbnail);
    expect(navigate).toHaveBeenCalledWith('/video/bB_012-xyzQ');
    await act(async () => {});
    expect(view.container.querySelector('video')).toBe(video);
    expect(videoApi.grant).toHaveBeenCalledTimes(1);
    videoApi.watch.mockImplementation(() => new Promise(() => {}));
    view.rerender(<Fixture route="r2"/>);
    await act(async () => {});
    expect(view.container.querySelector('video')).toBeNull();
    expect(screen.queryByLabelText(a.title)).toBeNull();
  });

  it('retains the active live media when a fresh watch resolver now reports VOD', async()=>{
    state.auth='authenticated';state.access='available';
    const captureId='b'.repeat(32),title='Archived live owner';
    const live={id:'r1',title,captureId,liveState:'live',createdAt:new Date().toISOString(),progress:{lastSequence:8,mediaEndSeconds:130}};
    videoApi.liveList.mockResolvedValue([live]);list.mockResolvedValue([]);
    videoApi.watch.mockResolvedValue({recordingId:'r1',view:'live',recording:null,live,serverNow:new Date().toISOString(),stateRevision:1});
    Object.assign(liveSession,{playback:{url:playbackUrl,grant:{liveState:'live',progress:live.progress,expiresAt:new Date(Date.now()+3600000).toISOString()}}});
    function Fixture({watch}:{watch:boolean}){return <PlaybackProvider locale="en" labels={labels}>{watch?<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/>:<main>Other route</main>}</PlaybackProvider>;}
    try{
      const view=render(<Fixture watch/>);await screen.findByLabelText(title);
      const video=view.container.querySelector('video')!;const audio=view.container.querySelector('audio');
      video.currentTime=70;video.playbackRate=1.5;Object.defineProperty(video,'paused',{configurable:true,value:false});fireEvent.playing(video);
      view.rerender(<Fixture watch={false}/>);
      const vod={id:'r1',title,packageId:captureId,durationSeconds:120};
      list.mockResolvedValue([vod]);videoApi.liveList.mockResolvedValue([]);
      videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording:vod,live:null,mediaStartSeconds:20,durationSeconds:120,serverNow:new Date().toISOString(),stateRevision:2});
      view.rerender(<Fixture watch/>);await act(async()=>{});
      expect(view.container.querySelector('video')).toBe(video);expect(view.container.querySelector('audio')).toBe(audio);
      expect(interactions.mock.lastCall?.[0].live).toBe(false);
      expect(video.currentTime).toBe(70);expect(video.playbackRate).toBe(1.5);
      expect(video.closest('[data-presentation]')).toHaveAttribute('data-presentation','watch');
      expect(videoApi.grant).not.toHaveBeenCalled();
      liveSession.bookmark.current={time:70,paused:true,rate:1.5,mediaOriginSeconds:0} as never;
      videoApi.grant.mockRejectedValueOnce(new Error('Temporary grant failure')).mockResolvedValue({packageId:captureId,expiresAt:new Date(Date.now()+3600000).toISOString()});
      videoApi.exchange.mockResolvedValue(playbackUrl.replace(packageId,captureId));
      fireEvent.click(screen.getByRole('button',{name:'Continue with the published recording'}));
      await screen.findByRole('button',{name:'Retry'});
      fireEvent.click(screen.getByRole('button',{name:'Retry'}));
      await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(2));
      await waitFor(()=>expect(view.container.querySelector('video')).not.toBe(video));
      const archive=view.container.querySelector('video')!;
      Object.defineProperties(archive,{duration:{configurable:true,value:120},readyState:{configurable:true,value:4}});
      fireEvent.loadedMetadata(archive);
      expect(archive.currentTime).toBe(50);expect(archive.playbackRate).toBe(1.5);
    }finally{Object.assign(liveSession,{playback:null});}
  });

  it.each(['vod', 'live'] as const)('keeps the mounted %s media through route changes and removes it on logout', async (kind) => {
    const {PlaybackProvider} = await import('./PlaybackProvider');
    state.auth = 'authenticated';
    state.access = 'available';
    const title = 'Persistent meeting';
    const captureId = 'b'.repeat(32);
    const vod = {id: 'r1', title, packageId, durationSeconds: 120};
    const live = {
      id: 'r1', title, captureId, liveState: 'live', createdAt: new Date().toISOString(),
      progress: {lastSequence: 8, mediaEndSeconds: 130},
    };
    list.mockResolvedValue(kind === 'vod' ? [vod] : []);
    videoApi.liveList.mockResolvedValue(kind === 'live' ? [live] : []);
    videoApi.watch.mockResolvedValue({
      recordingId: 'r1', view: kind, recording: kind === 'vod' ? vod : null,
      live: kind === 'live' ? live : null, serverNow: new Date().toISOString(), stateRevision: 1,
    });
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    videoApi.grant.mockResolvedValue({packageId, expiresAt, audio: {version: 'aac-hls-v1', playlistPath: 'audio/aac-hls-v1/index.m3u8'}});
    videoApi.exchange.mockResolvedValue(playbackUrl);
    if (kind === 'live') Object.assign(liveSession, {playback: {url: playbackUrl, grant: {
      liveState: 'live', progress: live.progress, expiresAt,
    }}});
    function Fixture({watch}: {watch: boolean}) {
      return <PlaybackProvider locale="en" labels={labels}>
        {watch ? <MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1"/> : <main>Another route</main>}
      </PlaybackProvider>;
    }
    try {
      const view = render(<Fixture watch/>);
      await screen.findByLabelText(title);
      const video = view.container.querySelector('video');
      const audio = view.container.querySelector('audio');
      expect(video).not.toBeNull();
      expect(audio).not.toBeNull();
      expect(video?.closest('[data-presentation]')).toHaveAttribute('data-presentation', 'watch');
      Object.defineProperty(video!,'paused',{configurable:true,value:false});
      fireEvent.playing(video!);
      const grants = videoApi.grant.mock.calls.length;
      const clears = videoApi.clear.mock.calls.length;
      view.rerender(<Fixture watch={false}/>);
      expect(video?.closest('[data-presentation]')).toHaveAttribute('data-presentation', 'mini');
      expect(view.container.querySelector('video')).toBe(video);
      expect(view.container.querySelector('audio')).toBe(audio);
      expect(videoApi.grant).toHaveBeenCalledTimes(grants);
      expect(videoApi.clear).toHaveBeenCalledTimes(clears);
      view.rerender(<Fixture watch/>);
      await waitFor(() => expect(video?.closest('[data-presentation]')).toHaveAttribute('data-presentation', 'watch'));
      expect(videoApi.clear).toHaveBeenCalledTimes(clears);
      expect(videoApi.grant).toHaveBeenCalledTimes(grants);
      expect(view.container.querySelector('video')).toBe(video);
      expect(view.container.querySelector('audio')).toBe(audio);
      if (kind === 'vod') {
        vi.useFakeTimers();
        let exchanged!: (url: string) => void;
        videoApi.exchange.mockImplementationOnce(() => new Promise<string>(resolve => { exchanged = resolve; }));
        videoApi.grant.mockResolvedValue({packageId, expiresAt: new Date(Date.now() + 7200000).toISOString(), audio: {version: 'aac-hls-v1', playlistPath: 'audio/aac-hls-v1/index.m3u8'}});
        vi.setSystemTime(Date.now() + 45 * 60000);
        await act(async () => { window.dispatchEvent(new Event('online')); });
        expect(exchanged).toBeDefined();
        view.rerender(<Fixture watch={false}/>);
        view.rerender(<Fixture watch/>);
        await act(async () => {});
        await act(async () => { exchanged(playbackUrl); });
        expect(videoApi.clear).toHaveBeenCalledTimes(clears);
        expect(view.container.querySelector('video')).toBe(video);
        expect(view.container.querySelector('audio')).toBe(audio);
        vi.useRealTimers();
      }
      state.auth = 'anonymous';
      state.access = 'denied';
      view.rerender(<Fixture watch={false}/>);
      expect(view.container.querySelector('video')).toBeNull();
      expect(view.container.querySelector('audio')).toBeNull();
    } finally {
      liveSession.playback = null;
    }
  });
});


it('retains loaded search pages and their DOM while visiting and returning from a watch route', async () => {
  const {PlaybackProvider} = await import('./PlaybackProvider');
  state.access='available'; state.auth='authenticated';
  const first={id:'r1',title:'First search result',durationSeconds:60,uploadedAt:'2026-11-01T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',packageId};
  const second={...first,id:'r2',title:'Second search page'};
  videoApi.listPage.mockResolvedValueOnce({items:[first],nextCursor:'page-2'}).mockResolvedValueOnce({items:[second],nextCursor:null});
  const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
  const show=(watch:boolean)=><PlaybackProvider locale="en" labels={labels}><MemberVideoZone locale="en" messages={messages} hero={null} view={watch?'watch':'list'} recordingId={watch?'r1':undefined} query={watch?'':'search'}/></PlaybackProvider>;
  const view=render(show(false));
  await screen.findByRole('link',{name:'First search result'});
  fireEvent.click(await screen.findByRole('button',{name:'Load more'}));
  const link=await screen.findByRole('link',{name:'Second search page'});
  const calls=videoApi.listPage.mock.calls.length;
  videoApi.listPage.mockResolvedValueOnce({items:[first],nextCursor:'page-2'}).mockResolvedValueOnce({items:[second],nextCursor:null});
  view.rerender(show(true));
  await act(async()=>{});
  expect(link.isConnected).toBe(true);
  expect(link.closest('[inert]')).not.toBeNull();
  view.rerender(show(false));
  expect(await screen.findByRole('link',{name:'Second search page'})).toBe(link);
  await waitFor(()=>expect(videoApi.listPage).toHaveBeenCalledTimes(calls+2));
});

it('remembers the search and scroll source when opening an upcoming broadcast',async()=>{
  const {PlaybackProvider,usePersistentPlayback}=await import('./PlaybackProvider');
  let controls!:ReturnType<typeof usePersistentPlayback>;
  function Probe(){controls=usePersistentPlayback();return null;}
  state.auth='authenticated';state.access='available';
  videoApi.upcoming.mockResolvedValue({items:[{recordingId:'waiting',title:'Next meeting',view:'waiting',stateRevision:1}],nextCursor:null});
  const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
  vi.spyOn(window,'scrollY','get').mockReturnValue(420);
  render(<PlaybackProvider locale="en" labels={labels}><Probe/><MemberVideoZone locale="en" messages={messages} hero={null} view="list" query="meeting"/></PlaybackProvider>);
  fireEvent.click(await screen.findByRole('link',{name:'Next meeting'}));
  expect(controls?.returnToLibrary('/en/member-videos')).toMatchObject({href:'/en/member-videos?q=meeting',scroll:420});
});

it('replaces a direct watch entry with the internal library when minimizing',async()=>{
  const {PlaybackProvider}=await import('./PlaybackProvider');
  state.auth='authenticated';state.access='available';
  list.mockResolvedValue([{id:'r1',title:'Direct recording',packageId}]);
  videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString()});
  videoApi.exchange.mockResolvedValue(playbackUrl);
  const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize player',move:'Move',resize:'Resize'};
  render(<PlaybackProvider locale="en" labels={labels}><MemberVideoZone locale="en" messages={messages} hero={null} view="watch" recordingId="r1"/></PlaybackProvider>);
  fireEvent.click(await screen.findByRole('button',{name:'Minimize player'}));
  expect(router.replace).toHaveBeenCalledWith('/en/member-videos',{scroll:false});
});

it('keeps pending pagination alive while its real library is retained under watch',async()=>{
 const {PlaybackProvider}=await import('./PlaybackProvider');
 state.auth='authenticated';state.access='available';
 let finish!:(value:unknown)=>void;
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'r1',title:'First retained page',packageId}],nextCursor:'r1'}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
 const show=(watch:boolean)=><PlaybackProvider locale="en" labels={labels}><MemberVideoZone locale="en" messages={messages} hero={null} view={watch?'watch':'list'} recordingId={watch?'r1':undefined}/></PlaybackProvider>;
 const view=render(show(false));await screen.findByRole('link',{name:'First retained page'});
 fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 const signal=videoApi.listPage.mock.calls[1][0].signal;
 view.rerender(show(true));expect(signal.aborted).toBe(false);
 await act(async()=>finish({items:[{id:'r2',title:'Second retained page',packageId}],nextCursor:null}));
 videoApi.listPage.mockResolvedValueOnce({items:[{id:'r1',title:'First retained page',packageId}],nextCursor:'r1'}).mockResolvedValueOnce({items:[{id:'r2',title:'Second retained page',packageId}],nextCursor:null});
 view.rerender(show(false));expect(await screen.findByRole('link',{name:'Second retained page'})).toBeVisible();
});


it.each([10,100])('shows batched progress on %i ordinary cards without resume or per-card requests',async count=>{
 state.auth='authenticated';state.access='available';videoApi.continueWatching.mockReset();videoApi.progress.mockReset();
 const items=Array.from({length:count},(_,index)=>({id:`card-${index}`,title:`Card ${index}`,packageId,durationSeconds:120,uploadedAt:'2026-11-01T00:00:00Z',playbackProgress:index===0?{mediaVersion:`vod:${packageId}`,positionSeconds:30,completed:false}:index===1?{mediaVersion:`vod:${packageId}`,positionSeconds:114,completed:true}:index===2?null:undefined}));
 videoApi.listPage.mockResolvedValue({items,nextCursor:null});
 const view=render(<PlaybackProvider locale="en" labels={{resume:'Historical resume',live:'Live',close:'Close',removeResume:'Remove',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'}}><MemberVideoZone locale="en" messages={messages} hero={null} view="list"/></PlaybackProvider>);
 await screen.findByRole('link',{name:'Card 0'});
 const progress=screen.getAllByRole('progressbar');expect(progress).toHaveLength(2);
 expect(screen.getByRole('progressbar',{name:'Card 0 — Playback position'})).toHaveAttribute('value','25');expect(screen.getByRole('progressbar',{name:'Card 0 — Playback position'})).toHaveAttribute('aria-valuetext','0:30 / 2:00');
 expect(screen.getByRole('progressbar',{name:'Card 1 — Playback position'})).toHaveAttribute('value','100');
 expect(view.container.querySelectorAll('article[id^="recording-"]')).toHaveLength(count);
 expect(screen.queryByRole('complementary',{name:'Historical resume'})).toBeNull();
 expect(videoApi.listPage).toHaveBeenCalledOnce();expect(videoApi.continueWatching).not.toHaveBeenCalled();expect(videoApi.progress).not.toHaveBeenCalled();expect(videoApi.grant).not.toHaveBeenCalled();expect(view.container.querySelector('video, audio')).toBeNull();
});

it('merges new card progress on focus without replacing the existing card or polling',async()=>{
 state.auth='authenticated';state.access='available';
 const item={id:'r1',title:'Focus progress',packageId,durationSeconds:120,uploadedAt:'2026-11-01T00:00:00Z',playbackProgress:{mediaVersion:`vod:${packageId}`,positionSeconds:30,completed:false}};
 videoApi.listPage.mockResolvedValue({items:[item],nextCursor:null});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);
 const link=await screen.findByRole('link',{name:'Focus progress'});expect(screen.getByRole('progressbar')).toHaveAttribute('value','25');
 videoApi.listPage.mockResolvedValue({items:[{...item,playbackProgress:{...item.playbackProgress,positionSeconds:60}}],nextCursor:null});
 fireEvent(window,new Event('focus'));
 await waitFor(()=>expect(screen.getByRole('progressbar')).toHaveAttribute('value','50'));
 expect(screen.getByRole('link',{name:'Focus progress'})).toBe(link);expect(videoApi.listPage).toHaveBeenCalledTimes(2);
});

it.each([403, 401])('drops denied recording pages on focus (%i) without restoring a late batch', async status => {
  state.auth='authenticated';state.access='available';
  const late = Promise.withResolvers<unknown>();
  videoApi.liveList.mockResolvedValue([{id:'live',captureId:packageId,title:'Live now',liveState:'live'}]);
  videoApi.upcoming.mockResolvedValue({items:[{recordingId:'scheduled',title:'Next meeting',view:'waiting',stateRevision:1,scheduledAt:'2026-10-20T00:00:00Z'}],nextCursor:null});
  videoApi.listPage
    .mockResolvedValueOnce({items:[{id:'one',title:'First recording'}],nextCursor:'older'})
    .mockResolvedValueOnce({items:[{id:'two',title:'Older recording'}],nextCursor:'old-tail'})
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce({items:[{id:'partial',title:'Partial refresh'}],nextCursor:'refresh-page'})
    .mockRejectedValueOnce(new HhcWebApiError(status,'denied','Denied'))
    .mockResolvedValueOnce({items:[{id:'new',title:'New recording'}],nextCursor:'fresh'})
    .mockResolvedValueOnce({items:[],nextCursor:null});
  const view = render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Load more'}));
  await screen.findByRole('link',{name:'Older recording'});
  fireEvent.click(screen.getByRole('button',{name:'Load more'}));
  await act(async()=>{fireEvent(window,new Event('focus'));});
  expect(videoApi.listPage.mock.calls[2][0].signal.aborted).toBe(true);
  expect(screen.getByRole('alert')).toHaveTextContent('Recordings are temporarily unavailable.');
  expect(view.container.querySelector('a[href$="/one"],a[href$="/two"],a[href$="/partial"]')).toBeNull();
  expect(screen.queryByRole('button',{name:'Load more'})).toBeNull();
  expect(screen.getByRole('link',{name:/^Live now/})).toBeVisible();
  expect(screen.getByRole('link',{name:'Next meeting'})).toBeVisible();
  if (status === 401) expect(replace).toHaveBeenCalledWith('/en');
  else expect(replace).not.toHaveBeenCalled();
  fireEvent(window,new Event('focus'));
  expect(videoApi.listPage).toHaveBeenCalledTimes(5);
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  await screen.findByRole('link',{name:'New recording'});
  expect(videoApi.listPage.mock.calls[5][0]).toMatchObject({q:'faith'});
  expect(videoApi.listPage.mock.calls[5][0].cursor).toBeUndefined();
  await act(async()=>late.resolve({items:[{id:'late',title:'Late recording'}],nextCursor:'obsolete'}));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText('Late recording')).toBeNull();
  expect(screen.queryByText('Older recording')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Load more'}));
  await waitFor(()=>expect(videoApi.listPage).toHaveBeenLastCalledWith(expect.objectContaining({cursor:'fresh'})));
});

it('retains the loaded page and cursor on a transient refresh error but clears them on denied pagination', async () => {
  state.auth='authenticated';state.access='available';
  videoApi.listPage
    .mockResolvedValueOnce({items:[{id:'one',title:'First recording'}],nextCursor:'older'})
    .mockRejectedValueOnce(new HhcWebApiError(503,'unavailable','Unavailable'))
    .mockRejectedValueOnce(new HhcWebApiError(403,'forbidden','Denied'))
    .mockResolvedValueOnce({items:[{id:'new',title:'New recording'}],nextCursor:null});
  render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
  const first = await screen.findByRole('link',{name:'First recording'});
  await act(async()=>{fireEvent(document,new Event('visibilitychange'));});
  expect(screen.getByRole('link',{name:'First recording'})).toBe(first);
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Load more'}));});
  expect(videoApi.listPage).toHaveBeenLastCalledWith(expect.objectContaining({cursor:'older'}));
  expect(screen.queryByText('First recording')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Recordings are temporarily unavailable.');
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  expect(await screen.findByRole('link',{name:'New recording'})).toBeVisible();
  expect(videoApi.listPage.mock.calls[3][0].cursor).toBeUndefined();
});

it('discards a delayed foreground refresh when the replacement page after a live event is denied', async () => {
  vi.useFakeTimers();
  state.auth='authenticated';state.access='available';
  const late = Promise.withResolvers<unknown>();
  videoApi.liveList.mockResolvedValueOnce([{id:'live',captureId:packageId,title:'Live now',liveState:'live'}]);
  videoApi.listPage
    .mockResolvedValueOnce({items:[{id:'one',title:'First recording'}],nextCursor:'older'})
    .mockReturnValueOnce(late.promise)
    .mockRejectedValueOnce(new HhcWebApiError(403,'forbidden','Denied'));
  render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
  await act(async()=>{});
  expect(screen.getByRole('link',{name:'First recording'})).toBeVisible();
  fireEvent(window,new Event('focus'));
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  await act(async()=>late.resolve({items:[{id:'late',title:'Late recording'}],nextCursor:'obsolete'}));
  expect(screen.queryByText('First recording')).toBeNull();
  expect(screen.queryByText('Late recording')).toBeNull();
  expect(screen.queryByRole('button',{name:'Load more'})).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Recordings are temporarily unavailable.');
});

it('serializes a delayed focus refresh before load-more and keeps both pages',async()=>{
 state.auth='authenticated';state.access='available';const first={id:'r1',title:'Refresh first',packageId},second={id:'r2',title:'Refresh second',packageId};
 let finish!:(value:unknown)=>void;
 videoApi.listPage.mockResolvedValueOnce({items:[first],nextCursor:'C'}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValue({items:[second],nextCursor:null});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);await screen.findByRole('link',{name:'Refresh first'});
 const more=screen.getByRole('button',{name:'Load more'});fireEvent(window,new Event('focus'));fireEvent.click(more);
 expect(videoApi.listPage).toHaveBeenCalledTimes(2);
 await act(async()=>finish({items:[first],nextCursor:'C'}));fireEvent.click(screen.getByRole('button',{name:'Load more'}));
 expect(await screen.findByRole('link',{name:'Refresh second'})).toBeVisible();expect(screen.getByRole('link',{name:'Refresh first'})).toBeVisible();
});

it('cancels an older load-more when focus refresh takes the list generation',async()=>{
 state.auth='authenticated';state.access='available';const first={id:'r1',title:'Race first',packageId},second={id:'r2',title:'Race second',packageId};
 let finish!:(value:unknown)=>void;
 videoApi.listPage.mockResolvedValueOnce({items:[first],nextCursor:'C'}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce({items:[first],nextCursor:'C'}).mockResolvedValue({items:[second],nextCursor:null});
 render(<MemberVideoZone locale="en" messages={messages} hero={null} view="list"/>);await screen.findByRole('link',{name:'Race first'});fireEvent.click(screen.getByRole('button',{name:'Load more'}));const signal=videoApi.listPage.mock.calls[1][0].signal;
 fireEvent(window,new Event('focus'));await waitFor(()=>expect(screen.getByRole('button',{name:'Load more'})).toBeEnabled());expect(signal.aborted).toBe(true);
 await act(async()=>finish({items:[second],nextCursor:null}));expect(screen.queryByRole('link',{name:'Race second'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Load more'}));expect(await screen.findByRole('link',{name:'Race second'})).toBeVisible();expect(screen.getByRole('link',{name:'Race first'})).toBeVisible();
});

it.each([false,true])('offers an in-page retry at the saved VOD position after prior audio fallback=%s',async withAudio=>{
 state.auth='authenticated';state.access='available';
 const recording={id:'r1',title:'Recoverable VOD',packageId,durationSeconds:200};
 list.mockResolvedValue([recording]);videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording,live:null});
 videoApi.grant.mockResolvedValue({packageId,audio:withAudio?{version:'aac-hls-v1',playlistPath:'audio/aac-hls-v1/index.m3u8'}:undefined,expiresAt:new Date(Date.now()+3600000).toISOString()});videoApi.exchange.mockResolvedValue(playbackUrl);
 const labels={resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
 const view=render(<PlaybackProvider locale="en" labels={labels}><MemberVideoZone locale="en" messages={messages} hero={null} view="watch" recordingId="r1"/></PlaybackProvider>);
 const first=await screen.findByLabelText('Recoverable VOD',{selector:'video'});
 await waitFor(()=>expect(first).toHaveAttribute('src',playbackUrl));
 if(withAudio){
  const audio=view.container.querySelector('audio')!;fireEvent.error(audio);
  await waitFor(()=>expect(view.container.querySelector('audio')).toBeNull());
  expect(screen.queryByRole('alert')).toBeNull();
 }
 const video=view.container.querySelector('video')!;
 await waitFor(()=>expect(video).toHaveAttribute('src',playbackUrl));
 Object.defineProperties(video,{readyState:{configurable:true,value:4},error:{configurable:true,value:{code:3}}});
 video.currentTime=65;fireEvent.timeUpdate(video);fireEvent.error(video);
 expect(await screen.findByRole('alert')).toHaveTextContent('Cannot play');
 fireEvent.click(screen.getByRole('button',{name:'Retry'}));
 await waitFor(()=>expect(videoApi.grant).toHaveBeenCalledTimes(2));
 const rebuilt=await screen.findByLabelText('Recoverable VOD',{selector:'video'}) as HTMLVideoElement;
 expect(rebuilt).not.toBe(video);fireEvent.loadedMetadata(rebuilt);
 expect(rebuilt.currentTime).toBe(65);
 view.unmount();
});

it('filters between All, Live, and Videos in the library while displaying church channel identity',async()=>{
 state.auth='authenticated';state.access='available';
 list.mockResolvedValue([{id:'vod-1',publicId:'v0000000001',title:'Sunday Sermon VOD',packageId,uploadedAt:'2026-10-18T00:00:00Z'}]);
 videoApi.liveList.mockResolvedValue([{id:'live-1',publicId:'L0000000001',captureId:packageId,title:'Sunday Worship Live',liveState:'live',createdAt:'2026-10-19T00:00:00Z'}]);
 videoApi.upcoming.mockResolvedValue({items:[{recordingId:'up-1',publicId:'U0000000001',title:'Prayer Night Scheduled',view:'waiting',stateRevision:1,scheduledAt:'2026-10-20T12:00:00Z'}],nextCursor:null});

 render(<MemberVideoZone locale="zh-Hant" messages={{...messages,channelName:'哈利路亞家教會',filters:{label:'影片分類',all:'全部',live:'直播',vod:'錄影'}}} hero={null} view="list"/>);

 expect(await screen.findByRole('link',{name:'Sunday Sermon VOD'})).toBeVisible();
 expect(screen.getByRole('link',{name:/^Sunday Worship Live/})).toBeVisible();
 expect(screen.getByRole('link',{name:'Prayer Night Scheduled'})).toBeVisible();
 expect(screen.getAllByText('哈利路亞家教會').length).toBeGreaterThanOrEqual(3);

 const filterToolbar=screen.getByRole('toolbar',{name:'影片分類'});
 expect(filterToolbar).toBeVisible();

 fireEvent.click(screen.getByRole('button',{name:'直播'}));
 expect(screen.getByRole('link',{name:/^Sunday Worship Live/})).toBeVisible();
 expect(screen.getByRole('link',{name:'Prayer Night Scheduled'})).toBeVisible();
 expect(screen.queryByRole('link',{name:'Sunday Sermon VOD'})).toBeNull();

 fireEvent.click(screen.getByRole('button',{name:'錄影'}));
 expect(await screen.findByRole('link',{name:'Sunday Sermon VOD'})).toBeVisible();
 expect(screen.queryByRole('link',{name:/^Sunday Worship Live/})).toBeNull();
 expect(screen.queryByRole('link',{name:'Prayer Night Scheduled'})).toBeNull();

 fireEvent.click(screen.getByRole('button',{name:'全部'}));
 expect(screen.getByRole('link',{name:/^Sunday Worship Live/})).toBeVisible();
 expect(screen.getByRole('link',{name:'Prayer Night Scheduled'})).toBeVisible();
 expect(screen.getByRole('link',{name:'Sunday Sermon VOD'})).toBeVisible();
});

it('reads the watch catalog once on entry and refreshes it on the next live poll', async () => {
  state.auth = 'authenticated'; state.access = 'available';
  list.mockResolvedValue([{id: 'r1', title: 'Watch catalog', packageId}]);
  let poll: (() => void) | undefined;
  const schedule = globalThis.setTimeout.bind(globalThis);
  vi.spyOn(window, 'setTimeout').mockImplementation((callback, delay, ...args) => {
    if (delay === 30000) {
      poll = callback as () => void;
      return schedule(() => {}, delay);
    }
    return schedule(callback, delay, ...args);
  });
  render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1" view="watch" />);
  await waitFor(() => expect(poll).toBeDefined());
  expect(videoApi.list).toHaveBeenCalledTimes(1);
  await act(async () => poll!());
  expect(videoApi.list).toHaveBeenCalledTimes(2);
});

it('removes denied watch recommendations and player links while retaining authorized playback, live and upcoming', async () => {
  vi.useFakeTimers();
  state.auth='authenticated';state.access='available';
  const recording = {id:'r1',title:'Current recording',packageId,uploadedAt:'2026-11-02T00:00:00Z'};
  const newer = {id:'newer',title:'Newer recording',uploadedAt:'2026-11-03T00:00:00Z'};
  const older = {id:'older',title:'Older recording',uploadedAt:'2026-11-01T00:00:00Z'};
  videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording});
  videoApi.grant.mockResolvedValue({packageId,expiresAt:new Date(Date.now()+3600000).toISOString()});
  videoApi.exchange.mockResolvedValue(playbackUrl);
  videoApi.liveList.mockResolvedValue([{id:'live',captureId:packageId,title:'Live now',liveState:'live'}]);
  videoApi.upcoming.mockResolvedValue({items:[{recordingId:'scheduled',title:'Next meeting',view:'waiting',stateRevision:1,scheduledAt:'2026-10-20T00:00:00Z'}],nextCursor:null});
  videoApi.list.mockResolvedValueOnce([newer,recording,older])
    .mockRejectedValueOnce(new HhcWebApiError(503,'unavailable','Unavailable'))
    .mockRejectedValueOnce(new HhcWebApiError(403,'forbidden','Denied'))
    .mockResolvedValueOnce([recording,older]);
  const labels = {...messages,previousVideo:'Previous video',nextVideo:'Next video'};
  const view = render(<MemberVideoZone locale="en" messages={labels} hero={null} recordingId="r1" view="watch"/>);
  await act(async()=>{});
  const player = screen.getByLabelText('Current recording',{selector:'video'});
  expect(view.container.querySelector('a[aria-label="Previous video"]')).toHaveAttribute('href','/en/member-videos/newer');
  expect(view.container.querySelector('a[aria-label="Next video"]')).toHaveAttribute('href','/en/member-videos/older');
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByRole('link',{name:'Older recording'})).toBeVisible();
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(view.container.querySelector('a[href$="/newer"],a[href$="/older"]')).toBeNull();
  expect(screen.getByRole('link',{name:/^Live now/})).toBeVisible();
  expect(screen.getByRole('link',{name:'Next meeting'})).toBeVisible();
  expect(screen.getByLabelText('Current recording',{selector:'video'})).toBe(player);
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Retry'}));});
  expect(screen.getByRole('link',{name:'Older recording'})).toBeVisible();
  expect(screen.queryByText('Newer recording')).toBeNull();
  expect(videoApi.grant).toHaveBeenCalledOnce();
  expect(replace).not.toHaveBeenCalled();
});

it('rejects a late initial watch catalog after a denied poll and recovers on the next successful poll', async () => {
  vi.useFakeTimers();
  state.auth='authenticated';state.access='available';
  const initial = Promise.withResolvers<unknown>();
  const recording = {id:'r1',title:'Current recording',packageId};
  videoApi.watch.mockResolvedValue({recordingId:'r1',view:'vod',recording});
  videoApi.list.mockReturnValueOnce(initial.promise)
    .mockRejectedValueOnce(new HhcWebApiError(403,'forbidden','Denied'))
    .mockResolvedValueOnce([recording,{id:'fresh',title:'Fresh recommendation'}]);
  render(<MemberVideoZone locale="en" messages={messages} hero={null} recordingId="r1" view="watch"/>);
  await act(async()=>{});
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  await act(async()=>initial.resolve([recording,{id:'stale',title:'Stale recommendation'}]));
  expect(screen.queryByText('Stale recommendation')).toBeNull();
  expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(screen.getByRole('link',{name:'Fresh recommendation'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'Retry'})).toBeNull();
});

it('rechecks member access without reloading a shared video page', () => {
  state.auth = 'authenticated';
  state.access = 'unavailable';
  render(<MemberVideoZone publicId="aB_012-xyzQ" locale="en" messages={messages} hero={null}/>);
  fireEvent.click(screen.getByRole('button', {name: messages.retry}));
  expect(retryAccess).toHaveBeenCalledOnce();
  expect(replace).not.toHaveBeenCalled();
});

it('offers the Videos filter only for usable recordings and retries upcoming alone', async () => {
  state.auth='authenticated';state.access='available';
  videoApi.upcoming.mockRejectedValueOnce(new HhcWebApiError(503,'unavailable','Unavailable'));
  videoApi.listPage.mockResolvedValueOnce({items:[{id:'one',title:'First recording'}],nextCursor:'older'});
  render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
  await act(async()=>{});
  expect(screen.getByText(/Upcoming broadcasts.*Videos/)).toBeVisible();
  expect(screen.queryByRole('link',{name:'First recording'})).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Videos'}));
  expect(screen.getByRole('link',{name:'First recording'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'All'}));
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  expect(await screen.findByRole('link',{name:'First recording'})).toBeVisible();
  expect(videoApi.upcoming).toHaveBeenCalledTimes(2);
  expect(videoApi.listPage).toHaveBeenCalledTimes(1);
  expect(videoApi.liveList).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'Load more'}));
  await waitFor(()=>expect(videoApi.listPage).toHaveBeenLastCalledWith(expect.objectContaining({q:'faith',cursor:'older'})));
});

it('recovers a failed recording refresh when the live event ends before the initial page resolves', async () => {
  vi.useFakeTimers();
  state.auth='authenticated';state.access='available';
  const original=Promise.withResolvers<unknown>();
  videoApi.listPage.mockReturnValueOnce(original.promise).mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({items:[{id:'event',title:'Latest recording'}],nextCursor:null});
  videoApi.liveList.mockResolvedValueOnce([{id:'event',captureId:packageId,title:'Live before',liveState:'live'}]);
  const view=render(<MemberVideoZone view="list" query="faith" locale="en" messages={messages} hero={null}/>);
  await act(async()=>{});
  await act(async()=>vi.advanceTimersByTimeAsync(30000));
  expect(view.container.querySelector('[data-loading-layout]')).toBeNull();
  expect(screen.getByText(/Recordings are temporarily unavailable/)).toBeVisible();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Retry'}));});
  expect(videoApi.listPage).toHaveBeenCalledTimes(3);
  expect(videoApi.listPage).toHaveBeenLastCalledWith(expect.objectContaining({q:'faith'}));
  expect(videoApi.liveList).toHaveBeenCalledTimes(2);
  await act(async()=>original.resolve({items:[{id:'stale',title:'Stale recording'}],nextCursor:null}));
  expect(screen.getByRole('link',{name:'Latest recording'})).toBeVisible();
  expect(screen.queryByText('Stale recording')).toBeNull();
});

it('does not advertise Videos when no recording is available', async () => {
  state.auth='authenticated';state.access='available';
  videoApi.upcoming.mockRejectedValueOnce(new Error('Offline'));
  render(<MemberVideoZone view="list" locale="zh-Hant" messages={messages} hero={null}/>);
  await act(async()=>{});
  expect(screen.getByText('預告暫時無法載入。')).toBeVisible();
  expect(screen.queryByText(/可切換/)).toBeNull();
  expect(screen.getAllByRole('button',{name:'Retry'})).toHaveLength(1);
});

it('retries live independently without replacing the recording pages or cursor', async () => {
  state.auth='authenticated';state.access='available';
  videoApi.liveList.mockRejectedValueOnce(new Error('Offline'));
  videoApi.listPage.mockResolvedValueOnce({items:[{id:'one',title:'First recording'}],nextCursor:'older'})
    .mockResolvedValueOnce({items:[{id:'two',title:'Second recording'}],nextCursor:'more'});
  render(<MemberVideoZone view="list" locale="en" query="faith" messages={messages} hero={null}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Load more'}));
  await screen.findByRole('link',{name:'Second recording'});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Retry'}));});
  expect(screen.queryByText(/Live broadcasts are temporarily unavailable/)).toBeNull();
  expect(videoApi.liveList).toHaveBeenCalledTimes(2);
  expect(videoApi.listPage).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('link',{name:'Second recording'})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Load more'}));
  await waitFor(()=>expect(videoApi.listPage).toHaveBeenLastCalledWith(expect.objectContaining({q:'faith',cursor:'more'})));
});

it('keeps the live card while retrying a failed recording page and removes duplicates on success', async () => {
  state.auth='authenticated';state.access='available';
  videoApi.liveList.mockResolvedValue([{id:'event',captureId:packageId,title:'Live now',liveState:'live'}]);
  videoApi.listPage.mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({items:[{id:'event',title:'Duplicate recording'},{id:'one',title:'Other recording'}],nextCursor:null});
  render(<MemberVideoZone view="list" locale="en" messages={messages} hero={null}/>);
  const live=await screen.findByRole('link',{name:/^Live now/});
  expect(screen.getByText('Recordings are temporarily unavailable.')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  expect(await screen.findByRole('link',{name:'Other recording'})).toBeVisible();
  expect(screen.getByRole('link',{name:/^Live now/})).toBe(live);
  expect(screen.queryByText('Duplicate recording')).toBeNull();
  expect(videoApi.liveList).toHaveBeenCalledTimes(1);
  expect(videoApi.upcoming).toHaveBeenCalledTimes(1);
});

it('withdraws copied VOD links from the mini player on library denial without interrupting playback', async () => {
  const {usePersistentPlayback} = await import('./PlaybackProvider');
  let controls!: ReturnType<typeof usePersistentPlayback>;
  function Probe() { controls = usePersistentPlayback(); return null; }
  state.auth = 'authenticated';
  state.access = 'available';
  videoApi.listPage.mockResolvedValueOnce({items: [
    {id: 'r1', title: 'Selected recording', packageId},
    {id: 'r2', title: 'Other recording', packageId}
  ], nextCursor: null}).mockRejectedValueOnce(new HhcWebApiError(403, 'forbidden', 'Denied'));
  const labels = {resume:'Resume',live:'Live',close:'Close',removeResume:'Dismiss',expand:'Expand',minimize:'Minimize',move:'Move',resize:'Resize'};
  render(<PlaybackProvider locale="en" labels={labels}><Probe/><MemberVideoZone locale="en" messages={messages} hero={null} view="list"/></PlaybackProvider>);
  const selected = await screen.findByRole('link', {name: 'Selected recording'});
  fireEvent.click(selected);
  await act(async () => {
    controls?.start({key:'r1', href:selected.getAttribute('href')!, title:'Selected recording', player:<video aria-label="Active media"/>});
    controls?.markStarted('r1');
  });
  const video = screen.getByLabelText('Active media');
  fireEvent.click(screen.getByRole('button', {name:'Expand video list'}));
  expect(screen.getAllByRole('link', {name:'Other recording'})).toHaveLength(2);
  await act(async () => { fireEvent(window, new Event('focus')); });
  expect(screen.queryByText('Other recording')).toBeNull();
  expect(screen.queryByRole('navigation', {name:'Video list'})).toBeNull();
  expect(screen.getByLabelText('Active media')).toBe(video);
});
