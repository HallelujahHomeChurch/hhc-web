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
