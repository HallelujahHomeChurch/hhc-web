vi.mock('./VideoInteractions',()=>({VideoInteractions:({children}:{children:import('react').ReactNode})=><>{children}</>}));
import {StrictMode,type ComponentProps} from 'react';
import type {HlsPlayerProps} from '@hallelujahhomechurch/ui/player';
import {act,cleanup,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {HhcWebApiError,type MemberLivePlayback} from '@hallelujahhomechurch/hhc-web-client';
import {LiveRecordingPlayer,englishLiveLabels} from './LiveRecordingPlayer';
const player=vi.hoisted(()=>({props:null as HlsPlayerProps|null}));
vi.mock('./HlsPlayer',()=>({HlsPlayer:(props:HlsPlayerProps)=>{player.props=props;return <div data-testid="live-video"><video ref={node=>{props.videoRef.current=node;if(node)node.pause=vi.fn();}}/></div>;}}));
const id='11111111-1111-4111-8111-111111111111',capture='a'.repeat(32);
function setup(state='live'){
 const api={liveGrant:vi.fn(async(_id:string,_capture:string,scope:string,signal?:AbortSignal):Promise<MemberLivePlayback>=>{signal?.throwIfAborted();const now=Date.now();return({recordingId:id,captureId:capture,playbackScopeId:scope,mediaUrl:`https://media.alive.org.tw/videos/${id}/captures/${capture}/sessions/${scope}/master.m3u8`,exchangeCredential:'test',serverNow:new Date(now).toISOString(),issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),captureExpiresAt:new Date(now+86400000).toISOString(),replayUntil:null,stopAcceptedAt:null,terminalReason:null,liveState:'live',progress:{revision:3,firstSequence:0,lastSequence:2,mediaEndSeconds:90,lastAdvancedAt:null,endedAt:null,ended:false},watermarkCode:'trace'});}),exchangeLive:vi.fn(async(g:MemberLivePlayback)=>g.mediaUrl),clearLive:vi.fn().mockResolvedValue(undefined)};
 const props={api,recording:{id,captureId:capture,title:'Live gathering',liveState:state,progress:{lastSequence:state==='starting'?0:2,mediaEndSeconds:90}},labels:{play:'Play',retry:'Retry',playError:'Error',loading:'Loading'},liveLabels:englishLiveLabels,locale:'en'} as unknown as ComponentProps<typeof LiveRecordingPlayer>;
 return {api,props};
}
afterEach(()=>{cleanup();vi.useRealTimers();});
it('automatically prepares live entry under StrictMode without duplicate exchange or a primary play gate',async()=>{
 const {api,props}=setup();const view=render(<StrictMode><LiveRecordingPlayer {...props}/></StrictMode>);
 expect(screen.queryByRole('button',{name:'Play'})).not.toBeInTheDocument();
 await screen.findByTestId('live-video');expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 const calls=api.liveGrant.mock.calls.length;
 view.rerender(<StrictMode><LiveRecordingPlayer {...props} recording={{...props.recording,progress:{...props.recording.progress,mediaEndSeconds:180}}}/></StrictMode>);
 expect(api.liveGrant).toHaveBeenCalledTimes(calls);
});
it.each(['failed','expired','aborted'])('does not prepare a terminal %s entry',async state=>{
 const {api,props}=setup(state);render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});expect(api.liveGrant).not.toHaveBeenCalled();
});
it('prepares once when a starting capture becomes ready after bounded retries are exhausted',async()=>{
 vi.useFakeTimers();const {api,props}=setup('starting'),grant=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockRejectedValue(new HhcWebApiError(409,'capture_conflict','Not ready'));
 const view=render(<LiveRecordingPlayer {...props}/>);await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(api.liveGrant.mock.calls.length).toBeGreaterThan(1);expect(api.liveGrant.mock.calls.length).toBeLessThan(8);
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Retry'})).toBeEnabled();
 const calls=api.liveGrant.mock.calls.length;await act(()=>vi.advanceTimersByTimeAsync(120000));expect(api.liveGrant).toHaveBeenCalledTimes(calls);
 api.liveGrant.mockImplementation(grant);
 view.rerender(<LiveRecordingPlayer {...props} recording={{...props.recording,liveState:'live',progress:{...props.recording.progress,lastSequence:2}}}/>);
 await act(async()=>{});expect(screen.getByTestId('live-video')).toBeVisible();expect(api.liveGrant).toHaveBeenCalledTimes(calls+1);
});
it('keeps a non-readiness conflict visible for explicit retry',async()=>{
 const {api,props}=setup();api.liveGrant.mockRejectedValue(new HhcWebApiError(409,'capture_conflict','Conflict'));
 render(<LiveRecordingPlayer {...props}/>);expect(await screen.findByRole('alert')).toHaveTextContent('Error');
});
it('a late exchange cleanup cannot clear the newly active same-scope cookie',async()=>{
 const {api,props}=setup();let release!:()=>void,cookie=false;
 api.exchangeLive.mockImplementationOnce(async grant=>{await new Promise<void>(resolve=>{release=resolve;});cookie=true;return grant.mediaUrl;});
 api.exchangeLive.mockImplementation(async grant=>{cookie=true;return grant.mediaUrl;});api.clearLive.mockImplementation(async()=>{cookie=false;});
 const view=render(<LiveRecordingPlayer {...props}/>);await waitFor(()=>expect(api.exchangeLive).toHaveBeenCalledTimes(1));
 view.rerender(<LiveRecordingPlayer {...props} api={{...api} as unknown as ComponentProps<typeof LiveRecordingPlayer>['api']}/>);
 await act(async()=>{release();});await screen.findByTestId('live-video');expect(cookie).toBe(true);
 view.unmount();await act(async()=>{});expect(cookie).toBe(false);
});

it('uses only the existing same-session low rendition for live background playback',async()=>{
 const {props}=setup();render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 expect(player.props?.backgroundAudioUrl).toBe(new URL('480p/index.m3u8',player.props!.playbackUrl).href);
 expect(player.props?.playbackMode).toBe('live');expect(player.props?.playbackMediaRef).toBeDefined();
 expect(player.props?.playbackPauseRef).toBeDefined();
});
it('stops through the shared authority command when a live renewal is revoked',async()=>{
 vi.useFakeTimers();const {api,props}=setup();render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const stop=vi.fn();player.props!.playbackPauseRef!.current=stop;
 api.liveGrant.mockRejectedValue(new HhcWebApiError(403,'forbidden','Denied'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(stop).toHaveBeenCalledTimes(1);expect(screen.queryByTestId('live-video')).toBeNull();
});

it('rebuilds a stuck unlock once after a fresh exchange and leaves a second error for explicit recovery',async()=>{
 const {api,props}=setup();render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 const bookmark={time:20,paused:false,rate:1.5,quality:'720p' as const,intent:'dvr' as const};
 act(()=>player.props!.onError(bookmark,'foreground-return'));
 await waitFor(()=>expect(api.exchangeLive).toHaveBeenCalledTimes(2));
 expect(player.props?.recoverForeground).toBe(true);expect(player.props?.resume).toMatchObject(bookmark);
 act(()=>player.props!.onError(bookmark,'foreground-rebuild'));
 expect(await screen.findByRole('button',{name:'Retry'})).toBeVisible();expect(api.exchangeLive).toHaveBeenCalledTimes(2);
});

it('waits at the published end and retries the same capture when output advances',async()=>{
 const {api,props}=setup();
 const input={...props,liveLabels:{...props.liveLabels,waitingSignal:'Waiting for output'}};
 const view=render(<LiveRecordingPlayer {...input}/>);await screen.findByTestId('live-video');
 act(()=>player.props!.onError({time:90,paused:false,rate:1,quality:'auto',intent:'followLive'},'foreground-return'));
 expect(screen.getByRole('status')).toHaveTextContent('Waiting for output');expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 view.rerender(<LiveRecordingPlayer {...input} recording={{...props.recording,progress:{...props.recording.progress,mediaEndSeconds:100}}}/>);
 await waitFor(()=>expect(api.exchangeLive).toHaveBeenCalledTimes(2));
 expect(screen.queryByText('Waiting for output')).not.toBeInTheDocument();
});

it('withholds the previous player while an unavailable projection rechecks the same viewer scope',async()=>{
 const {api,props}=setup();const view=render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 const issue=api.liveGrant.getMockImplementation()!;
 let finish!:()=>void;
 api.liveGrant.mockImplementationOnce(async(...args)=>{await new Promise<void>(resolve=>{finish=resolve;});return issue(...args);});
 view.rerender(<LiveRecordingPlayer {...props} verifyRevision={7}/>);
 expect(screen.queryByTestId('live-video')).toBeNull();
 await act(async()=>finish());expect(await screen.findByTestId('live-video')).toBeVisible();
 expect(api.liveGrant.mock.calls[0][2]).toEqual(api.liveGrant.mock.calls[1][2]);
});

it('restores the player after revalidation initially fails and a background renewal succeeds',async()=>{
 vi.useFakeTimers();const {api,props}=setup();const view=render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 api.liveGrant.mockRejectedValueOnce(new Error('offline'));
 view.rerender(<LiveRecordingPlayer {...props} verifyRevision={8}/>);await act(async()=>{});
 expect(screen.queryByTestId('live-video')).toBeNull();
 await act(()=>vi.advanceTimersByTimeAsync(5500));
 expect(screen.getByTestId('live-video')).toBeVisible();
});

it('offers retry when the live grant request stalls before the player is mounted',async()=>{
 vi.useFakeTimers();const {api,props}=setup();
 api.liveGrant.mockImplementationOnce((_id,_capture,_scope,signal)=>new Promise((_resolve,reject)=>{
  signal!.addEventListener('abort',()=>reject(new Error('Request aborted')),{once:true});
 }));
 render(<LiveRecordingPlayer {...props}/>);await act(()=>vi.advanceTimersByTimeAsync(15000));
 expect(screen.getByRole('button',{name:'Retry'})).toBeEnabled();expect(screen.queryByTestId('live-video')).toBeNull();
 await act(async()=>screen.getByRole('button',{name:'Retry'}).click());
 expect(screen.getByTestId('live-video')).toBeVisible();
});

it('requires a grant issued after the ambiguous watch response even if a renewal was already in flight',async()=>{
 vi.useFakeTimers();const {api,props}=setup();const view=render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const issue=api.liveGrant.getMockImplementation()!;
 let finishOld!:()=>void,finishFresh!:()=>void;
 api.liveGrant.mockImplementationOnce(async(...args)=>{await new Promise<void>(resolve=>{finishOld=resolve;});return issue(...args);});
 api.liveGrant.mockImplementationOnce(async(...args)=>{await new Promise<void>(resolve=>{finishFresh=resolve;});return issue(...args);});
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 view.rerender(<LiveRecordingPlayer {...props} verifyRevision={9}/>);
 await act(async()=>finishOld());expect(screen.queryByTestId('live-video')).toBeNull();
 await act(async()=>finishFresh());expect(screen.getByTestId('live-video')).toBeVisible();
});

it.each([true,false])('reauthorizes after a 141s outage and restores DVR intent paused=%s',async paused=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const issue=api.liveGrant.getMockImplementation()!;
 const bookmark={time:45,paused,rate:1.5,quality:'720p' as const,intent:'dvr' as const};
 act(()=>player.props!.onBookmark!(bookmark));
 const video=screen.getByTestId('live-video');
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 expect(screen.getByTestId('live-video')).toBe(video);
 expect(screen.getByRole('status')).toHaveTextContent('Reconnecting');
 // A simultaneous media error belongs to the player about to be unloaded.
 act(()=>player.props!.onError(bookmark));
 await act(()=>vi.advanceTimersByTimeAsync(60000));
 expect(screen.queryByTestId('live-video')).toBeNull();
 expect(screen.getByRole('status')).toHaveTextContent('Reconnecting');
 expect(screen.getByRole('button',{name:'Retry'})).toBeEnabled();
 expect(api.clearLive).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(81000));
 expect(screen.queryByTestId('live-video')).toBeNull();
 api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(30500));
 expect(screen.getByTestId('live-video')).not.toBe(video);
 expect(screen.queryByRole('alert')).toBeNull();
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(player.props?.recoverForeground).toBe(!paused);
 expect(player.props?.resume).toMatchObject(bookmark);
 expect(player.props?.live?.canFollow).toBe(true);
 expect(api.liveGrant.mock.calls.at(-1)?.[2]).toBe(api.liveGrant.mock.calls[0][2]);
});

it('never exchanges an old account grant after the account-bound subtree remounts',async()=>{
 vi.useFakeTimers();const {api,props}=setup(),issue=api.liveGrant.getMockImplementation()!;
 let finish!:()=>void;
 api.liveGrant.mockImplementationOnce(async(...args)=>{
  const grant=await issue(...args);await new Promise<void>(resolve=>{finish=resolve;});return grant;
 });
 const view=render(<LiveRecordingPlayer key="first" {...props}/>);await act(async()=>{});
 view.rerender(<LiveRecordingPlayer key="next" {...props}/>);await act(async()=>finish());
 expect(api.liveGrant.mock.calls[0][3]?.aborted).toBe(true);
 expect(api.liveGrant.mock.calls[0][2]).not.toEqual(api.liveGrant.mock.calls[1][2]);
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 expect(api.exchangeLive.mock.calls[0][0].playbackScopeId).toBe(api.liveGrant.mock.calls[1][2]);
});

it('shows catching up only after verified output advances faster than real time, and ages out stale evidence',async()=>{
 vi.useFakeTimers();const {props}=setup('recovering');
 const frame=(sequence:number,end:number,seconds:number)=><LiveRecordingPlayer {...props}
  recording={{...props.recording,progress:{...props.recording.progress,lastSequence:sequence,mediaEndSeconds:end,lastAdvancedAt:new Date(seconds*1000).toISOString()}}}/>;
 const view=render(frame(4,120,20));await act(async()=>{});
 expect(screen.queryByText('Live delayed, catching up')).toBeNull();
 view.rerender(frame(4,120,21));view.rerender(frame(5,130,32));
 expect(screen.queryByText('Live delayed, catching up')).toBeNull();
 view.rerender(frame(8,160,42));
 expect(screen.getByRole('status')).toHaveTextContent('Live delayed, catching up');
 view.rerender(frame(8,160,42));
 expect(screen.getByRole('status')).toHaveTextContent('Live delayed, catching up');
 await act(()=>vi.advanceTimersByTimeAsync(30000));
 expect(screen.queryByText('Live delayed, catching up')).toBeNull();
});

it('drops a pending live-edge rebuild when expiry unloads the old player',async()=>{
 vi.useFakeTimers();const {api,props}=setup(),issue=api.liveGrant.getMockImplementation()!;
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 act(()=>player.props!.onError({time:90,paused:false,rate:1,quality:'auto',intent:'followLive'},'foreground-return'));
 await act(()=>vi.advanceTimersByTimeAsync(60000));
 api.liveGrant.mockImplementation(async(...args)=>{
  const grant=await issue(...args);return {...grant,progress:{...grant.progress,mediaEndSeconds:100}};
 });
 await act(()=>vi.advanceTimersByTimeAsync(31000));
 expect(screen.getByTestId('live-video')).toBeVisible();
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(screen.queryByRole('alert')).toBeNull();
});

it('141s outage recovers before grant expiry after fatal HLS error',async()=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const original=screen.getByTestId('live-video'), issue=api.liveGrant.getMockImplementation()!;
 const b={time:45,paused:false,rate:1,quality:'720p' as const,intent:'dvr' as const};
 await act(()=>vi.advanceTimersByTimeAsync(120000));
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 await act(()=>vi.advanceTimersByTimeAsync(120000));act(()=>player.props!.onError(b));
 await act(()=>vi.advanceTimersByTimeAsync(21000));api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(30000));
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(screen.getByTestId('live-video')).not.toBe(original);expect(screen.queryByRole('alert')).toBeNull();
});
it.each([true,false])('recovery while hidden defers the DVR restore until foreground, paused=%s',async paused=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const issue=api.liveGrant.getMockImplementation()!;
 const b={time:45,paused,rate:1.5,quality:'720p' as const,intent:'dvr' as const};
 act(()=>player.props!.onBookmark!(b));
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
 const visibility=vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
 try{
 await act(()=>vi.advanceTimersByTimeAsync(381000));api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(30500));
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(screen.queryByTestId('live-video')).toBeNull();
 hidden.mockReturnValue(false);visibility.mockReturnValue('visible');
 await act(async()=>{document.dispatchEvent(new Event('visibilitychange'));await vi.advanceTimersByTimeAsync(5000)});
 expect(screen.getByTestId('live-video')).toBeVisible();expect(player.props?.recoverForeground).toBe(!paused);
 expect(player.props?.resume).toMatchObject(b);
 }finally{hidden.mockRestore();visibility.mockRestore();}
});

it('interrupted insufficient segments become playable',async()=>{
 vi.useFakeTimers();const {api,props}=setup('starting'),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockRejectedValue(new HhcWebApiError(409,'capture_conflict','Not ready'));
 const view=render(<LiveRecordingPlayer {...props}/>);await act(()=>vi.advanceTimersByTimeAsync(91000));
 view.rerender(<LiveRecordingPlayer {...props} recording={{...props.recording,liveState:'interrupted'}}/>);
 await act(()=>vi.advanceTimersByTimeAsync(6000));
 api.liveGrant.mockImplementation(issue);
 view.rerender(<LiveRecordingPlayer {...props} recording={{...props.recording,liveState:'live',progress:{...props.recording.progress,lastSequence:3}}}/>);
 await act(()=>vi.advanceTimersByTimeAsync(1000));
 expect(screen.getByTestId('live-video')).toBeVisible();
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersByTimeAsync(239000));
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
});
it('short preparation followed by 141s of 503',async()=>{
 vi.useFakeTimers();const {api,props}=setup('starting'),issue=api.liveGrant.getMockImplementation()!;
 api.liveGrant.mockRejectedValue(new HhcWebApiError(409,'capture_conflict','Not ready'));
 const view=render(<LiveRecordingPlayer {...props}/>);await act(()=>vi.advanceTimersByTimeAsync(40000));
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 view.rerender(<LiveRecordingPlayer {...props} recording={{...props.recording,liveState:'live',progress:{...props.recording.progress,lastSequence:3}}}/>);
 await act(()=>vi.advanceTimersByTimeAsync(141000));
 api.liveGrant.mockImplementation(issue);await act(()=>vi.advanceTimersByTimeAsync(60000));
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
});

it('keeps the retry control inside the visible watch surface during and after retries',async()=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props} surfaceOnly/>);await act(async()=>{});
 api.liveGrant.mockRejectedValue(new HhcWebApiError(503,'unavailable','Unavailable'));
 for(const ms of [300000,220000]){
  await act(()=>vi.advanceTimersByTimeAsync(ms));
  const button=screen.getByRole('button',{name:'Retry'});
  expect(button.closest('[data-live-notice]')).toHaveClass('absolute');
  expect(button).toBeEnabled();
 }
});

it('rechecks readiness if the last pending preparation returns 409 after the watch advances',async()=>{
 const {api,props}=setup('starting');
 let fail!:()=>void;
 api.liveGrant.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=()=>reject(new HhcWebApiError(409,'capture_conflict','Not ready'));}));
 const view=render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 view.rerender(<LiveRecordingPlayer {...props} recording={{...props.recording,liveState:'live',progress:{...props.recording.progress,lastSequence:3}}}/>);
 await act(async()=>fail());
 expect(screen.getByTestId('live-video')).toBeVisible();
 expect(api.liveGrant).toHaveBeenCalledTimes(2);
});
it.each(['online','renewal'])('repairs a fatal media error once on %s without requiring an earlier failed renewal',async trigger=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const original=screen.getByTestId('live-video');
 const b={time:25,paused:false,rate:1.5,quality:'720p' as const,intent:'dvr' as const};
 const online=()=>window.dispatchEvent(new Event('online'));
 await act(()=>vi.advanceTimersByTimeAsync(30000));
 act(()=>player.props!.onError(b));
 if(trigger==='online'){
  await act(()=>vi.advanceTimersByTimeAsync(141000));
  await act(async()=>{online();online();});
 }else await act(()=>vi.advanceTimersByTimeAsync(210000));
 const replacement=screen.getByTestId('live-video');
 expect(replacement).not.toBe(original);
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(player.props?.recoverForeground).toBe(true);
 expect(player.props?.resume).toMatchObject(b);
 act(()=>player.props!.onError(b));
 await act(async()=>{online();online();});
 await act(()=>vi.advanceTimersByTimeAsync(480000));
 expect(api.exchangeLive).toHaveBeenCalledTimes(4);
 expect(screen.getByTestId('live-video')).toBe(replacement);
 await act(async()=>screen.getByRole('button',{name:'Retry'}).click());
 expect(screen.getByTestId('live-video')).not.toBe(replacement);
});
it('keeps the backoff after a failed early repair and stops at denial',async()=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 api.liveGrant.mockRejectedValueOnce(new Error('offline')).mockRejectedValue(new HhcWebApiError(403,'forbidden','Denied'));
 act(()=>player.props!.onError());
 for(let n=0;n<4;n++)await act(async()=>{window.dispatchEvent(new Event('online'));});
 expect(api.liveGrant).toHaveBeenCalledTimes(2);
 await act(()=>vi.advanceTimersByTimeAsync(5500));
 expect(screen.queryByTestId('live-video')).toBeNull();
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
});
it.each([true,false])('uses the latest DVR intent after revalidation even if the watch returns to live, paused=%s',async paused=>{
 const {api,props}=setup(),issue=api.liveGrant.getMockImplementation()!;
 const view=render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 const b={time:32,paused,rate:1.5,quality:'720p' as const,intent:'dvr' as const};
 act(()=>player.props!.onBookmark!(b));
 let finish!:()=>void;
 api.liveGrant.mockImplementationOnce(async(...args)=>{await new Promise<void>(resolve=>{finish=resolve;});return issue(...args);});
 view.rerender(<LiveRecordingPlayer {...props} verifyRevision={8}/>);
 view.rerender(<LiveRecordingPlayer {...props}/>);
 expect(screen.queryByTestId('live-video')).toBeNull();
 await act(async()=>finish());
 expect(screen.getByTestId('live-video')).toBeVisible();
 expect(player.props?.recoverForeground).toBe(!paused);
 expect(player.props?.resume).toMatchObject(b);
});
it('keeps retry inside the fullscreen player and moves it back when the player unloads',async()=>{
 vi.useFakeTimers();const {api,props}=setup();render(<LiveRecordingPlayer {...props} surfaceOnly/>);await act(async()=>{});
 const root=screen.getByTestId('live-video');
 root.dataset.fullscreen='viewport';
 act(()=>player.props!.onError());
 expect(root).toContainElement(screen.getByRole('button',{name:'Retry'}));
 api.liveGrant.mockRejectedValue(new Error('offline'));
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 expect(screen.queryByTestId('live-video')).toBeNull();
 expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
});
it('earns another recovery after ten seconds actually played, not a seek or timer',async()=>{
 vi.useFakeTimers();const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 const b={time:25,paused:false,rate:1,quality:'720p' as const,intent:'dvr' as const};
 const outage=async()=>{
  act(()=>player.props!.onError(b));
  await act(async()=>{window.dispatchEvent(new Event('online'));});
 };
 await outage();
 const video=player.props!.videoRef.current!;
 player.props!.playbackMediaRef!.current=video;
 Object.defineProperty(video,'paused',{value:false});
 for(let i=0;i<=10;i++){
  video.currentTime=45+i;
  act(()=>{video.dispatchEvent(new Event('timeupdate'));vi.advanceTimersByTime(1000);});
 }
 await outage();
 expect(api.exchangeLive).toHaveBeenCalledTimes(3);
 expect(screen.queryByRole('alert')).toBeNull();
 const next=player.props!.videoRef.current!;
 player.props!.playbackMediaRef!.current=next;
 // Chromium can report a played range starting at zero immediately after
 // restoring a DVR position. Neither it nor elapsed wall time proves progress.
 Object.defineProperties(next,{played:{value:{length:1,start:()=>0,end:()=>75}},paused:{value:false}});
 act(()=>{next.dispatchEvent(new Event('timeupdate'));});
 next.currentTime=75;
 await act(()=>vi.advanceTimersByTimeAsync(15000));
 act(()=>{next.dispatchEvent(new Event('timeupdate'));});
 await outage();
 expect(api.exchangeLive).toHaveBeenCalledTimes(3);
 expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
});
it('leaves an exhausted replay tail for explicit retry',async()=>{
 vi.useFakeTimers();const {api,props}=setup('ended');
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 act(()=>player.props!.onError({time:90,paused:false,rate:1,quality:'auto',intent:'followLive'}));
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 expect(api.exchangeLive).toHaveBeenCalledTimes(1);
 expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
});
it('keeps a revalidated player mounted when the watch becomes available again',async()=>{
 const {api,props}=setup();
 const view=render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 view.rerender(<LiveRecordingPlayer {...props} verifyRevision={13}/>);
 const verified=await screen.findByTestId('live-video');
 view.rerender(<LiveRecordingPlayer {...props}/>);
 expect(screen.getByTestId('live-video')).toBe(verified);
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
});
it('does not start another automatic repair after a foreground rebuild immediately fails',async()=>{
 const {api,props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 await act(async()=>player.props!.onError(undefined,'foreground-return'));
 act(()=>player.props!.onError());
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
});
it('leaves native video fullscreen to show the recovery action',async()=>{
 const {props}=setup();
 render(<LiveRecordingPlayer {...props}/>);await screen.findByTestId('live-video');
 const exit=vi.fn();
 Object.assign(player.props!.videoRef.current!,{webkitDisplayingFullscreen:true,webkitExitFullscreen:exit});
 act(()=>player.props!.onError());
 expect(exit).toHaveBeenCalledTimes(1);
 expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
});
it('counts a repair that crossed grant expiry against the same recovery budget',async()=>{
 vi.useFakeTimers();const {api,props}=setup(),issue=api.liveGrant.getMockImplementation()!;
 render(<LiveRecordingPlayer {...props}/>);await act(async()=>{});
 api.liveGrant.mockRejectedValue(new Error('offline'));
 await act(()=>vi.advanceTimersByTimeAsync(240000));
 act(()=>player.props!.onError());
 await act(()=>vi.advanceTimersByTimeAsync(60000));
 expect(screen.queryByTestId('live-video')).toBeNull();
 api.liveGrant.mockImplementation(issue);
 await act(()=>vi.advanceTimersByTimeAsync(31000));
 expect(screen.getByTestId('live-video')).toBeVisible();
 act(()=>player.props!.onError());
 await act(async()=>{window.dispatchEvent(new Event('online'));});
 expect(api.exchangeLive).toHaveBeenCalledTimes(2);
 expect(screen.getByRole('button',{name:'Retry'})).toBeEnabled();
});
