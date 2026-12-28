import {afterEach,expect,it,vi} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {HhcWebApiError} from '@hallelujahhomechurch/hhc-web-client';
import {useBroadcastWatch} from './useBroadcastWatch';
import type {createMemberVideoApi} from './api';
afterEach(()=>{cleanup();vi.useRealTimers();});
it('drops playback authority when watch access is revoked',async()=>{
 const watch=vi.fn().mockRejectedValue(new HhcWebApiError(403,'forbidden','forbidden'));
 const api={watch} as unknown as ReturnType<typeof createMemberVideoApi>;
 const {result}=renderHook(()=>useBroadcastWatch(api,'r1',0));
 await waitFor(()=>expect(result.current.denied).toBe(true));
 expect(result.current.watch).toBeNull();
});
it('resolves an unlisted scheduled ID directly and cancels the read on unmount',async()=>{
 const watch=vi.fn().mockResolvedValue({recordingId:'outside-page',view:'waiting'});
 const api={watch} as unknown as ReturnType<typeof createMemberVideoApi>;
 const {result,unmount}=renderHook(()=>useBroadcastWatch(api,'outside-page',0));
 await waitFor(()=>expect(result.current.watch?.recordingId).toBe('outside-page'));
 const signal=watch.mock.calls[0][1] as AbortSignal;unmount();expect(signal.aborted).toBe(true);
});
it('aborts a hung watch, retries on backoff and ignores its late answer even after a denial',async()=>{
 vi.useFakeTimers();
 let resolve!:(watch:unknown)=>void;
 const watch=vi.fn().mockImplementationOnce(()=>new Promise(done=>{resolve=done;}))
  .mockResolvedValueOnce({recordingId:'r1',view:'live',live:{captureId:'c1'}})
  .mockRejectedValue(new HhcWebApiError(403,'forbidden','denied'));
 const api={watch} as unknown as ReturnType<typeof createMemberVideoApi>;
 const {result}=renderHook(()=>useBroadcastWatch(api,'r1',0));
 await act(()=>vi.advanceTimersByTimeAsync(15000));
 expect(watch.mock.calls[0][1].aborted).toBe(true);
 expect(result.current.error).toBe(true);
 await act(()=>vi.advanceTimersByTimeAsync(26000));
 expect(watch).toHaveBeenCalledTimes(1);
 await act(()=>vi.advanceTimersToNextTimerAsync());
 expect(result.current.watch?.view).toBe('live');
 expect(watch.mock.calls[1][1].aborted).toBe(false);
 await act(()=>vi.advanceTimersByTimeAsync(5000));
 await act(async()=>resolve({recordingId:'r1',view:'live',live:{captureId:'old'}}));
 expect(result.current.playbackEnded).toBe(true);
 expect(result.current.watch).toBeNull();
 expect(result.current.lastLive).toBeNull();
});
it('releases a stalled watch on reconnect, without overlapping requests or leaking timers',async()=>{
 vi.useFakeTimers();
 const watch=vi.fn().mockImplementationOnce(()=>new Promise(()=>{})).mockResolvedValue({view:'live'});
 const api={watch} as unknown as ReturnType<typeof createMemberVideoApi>;
 const {result,unmount}=renderHook(()=>useBroadcastWatch(api,'r1',0));
 await act(()=>vi.advanceTimersByTimeAsync(15000));
 await act(async()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
 expect(result.current.watch?.view).toBe('live');
 unmount();
 await act(()=>vi.advanceTimersByTimeAsync(300000));
 expect(watch).toHaveBeenCalledTimes(2);
});
