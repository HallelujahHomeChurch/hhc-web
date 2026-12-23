import {act,fireEvent,renderHook,waitFor} from '@testing-library/react';
import {beforeEach,it,expect,vi} from 'vitest';
import type {Auth} from './annual';
import {annualRequest} from './annualTransport';
import {useProtectedDraft} from './ProtectedDraft';

const session=vi.hoisted(()=>({owner:'a'}));
vi.mock('@/components/layout/AccountControl',()=>({useAccountIdentity:()=>session.owner}));
vi.mock('./annualTransport',()=>({annualRequest:vi.fn()}));
const auth={} as Auth;
const target={eventId:crypto.randomUUID(),eventVersion:crypto.randomUUID(),kind:'signup' as const};
const restore=vi.fn(()=>true);
const response={get expiresAt(){return new Date(Date.now()+1200000).toISOString();}};
function useFixture(value:string){
  return useProtectedDraft({target,auth,version:'v1',values:value?{field:value}:undefined,enabled:true,restore});
}
beforeEach(()=>{
  sessionStorage.clear();
  vi.clearAllMocks();
  session.owner='a';
});
it('retires late saves on undo and clear, reattempting an unconfirmed removal on reconnect',async()=>{
  const second=Promise.withResolvers<typeof response>();
  const ids:string[]=[];
  let offline=false;
  vi.mocked(annualRequest).mockImplementation(async b=>{
    const q=b.command as {task:string;operationId:string};
    if(q.task==='draftSave'){
      ids.push(q.operationId);
      return ids.length===2?second.promise:response;
    }
    if(offline)throw Error();
    return {removed:true};
  });
  const page=renderHook(useFixture,{initialProps:'A'});
  await waitFor(()=>expect(page.result.current.status).toBe('saved'),{timeout:2500});
  const key=sessionStorage.key(0)!;
  page.rerender('B');
  await waitFor(()=>expect(ids).toHaveLength(2),{timeout:2500});
  page.rerender('A');
  await act(async()=>second.resolve(response));
  expect(sessionStorage.getItem(key)).toBe(ids[0]);
  expect(page.result.current.status).toBe('saved');
  offline=true;
  page.rerender('');
  await waitFor(()=>expect(sessionStorage.getItem(key)).toBeNull());
  expect(sessionStorage.getItem(key+'.drop')).toBe(ids[0]);
  offline=false;
  fireEvent(window,new Event('online'));
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
},8000);
it('isolates owners and rejects a stale or revoked draft before restoring any values',async()=>{
  const load=vi.fn();
  vi.mocked(annualRequest).mockImplementation(async b=>{
    const q=b.command as {task:string};
    if(q.task==='draftLoad'){load();throw {status:403};}
    return response;
  });
  const original=renderHook(useFixture,{initialProps:'synthetic'});
  await waitFor(()=>expect(original.result.current.status).toBe('saved'),{timeout:2600});
  original.unmount();
  session.owner='b';
  const other=renderHook(useFixture,{initialProps:''});
  await waitFor(()=>expect(other.result.current.blocked).toBe(false));
  expect(other.result.current.offered).toBe(false);
  expect(load).not.toHaveBeenCalled();
  other.unmount();
  session.owner='a';
  const same=renderHook(useFixture,{initialProps:''});
  await waitFor(()=>expect(same.result.current.offered).toBe(true));
  await act(async()=>same.result.current.load());
  expect(same.result.current.status).toBe('changed');
  expect(restore).not.toHaveBeenCalled();
  sessionStorage.clear();
});

it.each(['same','changed','revoked'])('N17 reads an old name-editor stamp only for the same live revisions (%s)',async(mode)=>{
  let previous='';
  const reads:string[]=[];
  vi.mocked(annualRequest).mockImplementation(async b=>{
    const q=b.command as {task:string;stamp:string};
    if(q.task==='draftSave'){previous=q.stamp;return response;}
    if(q.task==='draftLoad'){
      reads.push(q.stamp);
      if(mode==='revoked')throw {status:403};
      if(q.stamp!==previous)throw {status:412};
      return {...response,values:{field:'prior'}};
    }
    return {removed:true};
  });
  const original=renderHook(()=>useProtectedDraft({target,auth,version:['revision',false],values:{field:'prior'},enabled:true,restore}));
  await waitFor(()=>expect(original.result.current.status).toBe('saved'),{timeout:3500});
  original.unmount();
  const next=renderHook(()=>useProtectedDraft({target,auth,version:[mode==='changed'?'other':'revision',true],
    previousNameEditor:true,enabled:true,restore}));
  await waitFor(()=>expect(next.result.current.offered).toBe(true));
  await act(async()=>next.result.current.load());
  expect(reads).toHaveLength(mode==='revoked'?1:2);
  if(mode==='same'){
    expect(reads[1]).toBe(previous);
    expect(restore).toHaveBeenCalledWith({field:'prior'});
  }else{
    expect(reads).not.toContain(previous);
    expect(restore).not.toHaveBeenCalled();
    expect(next.result.current.status).toBe('changed');
  }
  next.unmount();
},8000);
