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
const response={get expiresAt(){return new Date(Date.now()+1200000).toISOString();}};
const restore=vi.fn<(values:{field:string})=>boolean|null>(()=>true);
const request=vi.mocked(annualRequest);
type Command={task:string;operationId:string;stamp:string;data:{field:string}};
const commands=(task:string)=>request.mock.calls.map(([b])=>b.command as Command).filter(q=>q.task===task);
function useFixture({field,section,version='v1',subjectId,ready=true,legacy}:{
  field?:string;section?:string;version?:unknown;subjectId?:string;ready?:boolean;legacy?:boolean;
}){
  return useProtectedDraft({target:{...target,subjectId},auth,version,previousNameEditor:legacy,values:field?{field}:undefined,
    enabled:true,restoreWhen:ready?(section??'signup'):undefined,restore});
}
async function seed(options:Parameters<typeof useFixture>[0]={}){
  const page=renderHook(useFixture,{initialProps:{...options,field:'prior'}});
  await waitFor(()=>expect(commands('draftSave')).toHaveLength(1),{timeout:3000});
  const key=sessionStorage.key(0)!;
  const save=commands('draftSave')[0];
  await waitFor(()=>expect(sessionStorage.getItem(key)).toBe(save.operationId));
  page.unmount();
  return {key,save};
}
beforeEach(()=>{
  sessionStorage.clear();
  request.mockReset();
  restore.mockReset().mockReturnValue(true);
  session.owner='a';
  request.mockImplementation(async b=>{
    const q=b.command as Command;
    if(q.task==='draftSave')return response;
    if(q.task==='draftDrop')return {removed:true};
    const saved=commands('draftSave').find(s=>s.operationId===q.operationId);
    if(!saved||saved.stamp!==q.stamp)throw {status:412};
    return {...response,values:saved.data};
  });
});

it('retires a late save on undo and retries unconfirmed removal after reconnect',async()=>{
  const second=Promise.withResolvers<typeof response>();
  const original=request.getMockImplementation()!;
  let offline=false;
  request.mockImplementation(async (b,...args)=>{
    const q=b.command as Command;
    if(q.task==='draftSave'&&commands('draftSave').length===2)return second.promise;
    if(offline)throw Error();
    return original(b,...args);
  });
  const page=renderHook(useFixture,{initialProps:{field:'prior'}});
  await waitFor(()=>expect(commands('draftSave')).toHaveLength(1),{timeout:3000});
  const key=sessionStorage.key(0)!;
  page.rerender({field:'B'});
  await waitFor(()=>expect(commands('draftSave')).toHaveLength(2),{timeout:3000});
  page.rerender({field:'prior'});
  await act(async()=>second.resolve(response));
  const first=commands('draftSave')[0].operationId;
  expect(sessionStorage.getItem(key)).toBe(first);
  offline=true;
  page.rerender({field:''});
  await waitFor(()=>expect(sessionStorage.getItem(key)).toBeNull());
  expect(sessionStorage.getItem(key+'.drop')).toBe(first);
  offline=false;
  fireEvent(window,new Event('online'));
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
},8000);

it.each(['same','changed','revoked','expired'])('checks authority, expiry and the legacy name-editor stamp (%s)',async(mode)=>{
  const {save,key}=await seed({version:['revision',false]});
  const original=request.getMockImplementation()!;
  request.mockImplementation(async(b,...args)=>{
    if((b.command as Command).task==='draftLoad'){
      if(mode==='revoked')throw {status:403};
      if(mode==='expired')return {expiresAt:'2000-01-01',values:save.data};
    }
    return original(b,...args);
  });
  renderHook(useFixture,{initialProps:{version:[mode==='changed'?'other':'revision',true],legacy:true}});
  if(mode==='same'){
    await waitFor(()=>expect(restore).toHaveBeenCalledWith({field:'prior'}));
    expect(commands('draftLoad')[1].stamp).toBe(save.stamp);
    expect(sessionStorage.getItem(key)).toBe(save.operationId);
  }else{
    await waitFor(()=>expect(sessionStorage.getItem(key)).toBeNull());
    expect(commands('draftLoad').map(q=>q.stamp)).not.toContain(save.stamp);
    expect(restore).not.toHaveBeenCalled();
  }
});

it.each(['owner','signout','subject','version','input'])('ignores a late read after changing %s',async(change)=>{
  const subjectId=crypto.randomUUID();
  const {save}=await seed({subjectId});
  const pending=Promise.withResolvers<unknown>();
  const original=request.getMockImplementation()!;
  request.mockImplementation(async(b,...args)=>{
    const q=b.command as Command;
    if(q.task!=='draftLoad')return original(b,...args);
    if(q.stamp!==save.stamp)throw {status:412};
    return pending.promise;
  });
  const page=renderHook(useFixture,{initialProps:{subjectId}});
  await waitFor(()=>expect(commands('draftLoad')).toHaveLength(1));
  const signal=request.mock.calls.find(([b])=>(b.command as Command).task==='draftLoad')![2];
  if(change==='owner')session.owner='b';
  if(change==='signout')session.owner='';
  page.rerender({subjectId:change==='subject'?crypto.randomUUID():subjectId,
    ...(change==='version'?{version:'v2'}:change==='input'?{field:'new',ready:false}:{})});
  expect(signal.aborted).toBe(true);
  await act(async()=>pending.resolve({...response,values:save.data}));
  expect(restore).not.toHaveBeenCalled();
  if(change==='owner'||change==='signout'||change==='subject')expect(commands('draftLoad')).toHaveLength(1);
});

it('preserves an envelope after a transient read failure until new input is acknowledged',async()=>{
  const {save,key}=await seed();
  const next=Promise.withResolvers<typeof response>();
  const original=request.getMockImplementation()!;
  request.mockImplementation(async(b,...args)=>{
    const q=b.command as Command;
    if(q.task==='draftLoad')throw {status:503};
    if(q.task==='draftSave')return next.promise;
    return original(b,...args);
  });
  const page=renderHook(useFixture,{initialProps:{}});
  await waitFor(()=>expect(commands('draftLoad')).toHaveLength(1));
  expect(sessionStorage.getItem(key)).toBe(save.operationId);
  page.rerender({field:'new',ready:false});
  await waitFor(()=>expect(commands('draftSave')).toHaveLength(2),{timeout:3000});
  const newId=commands('draftSave')[1].operationId;
  expect(sessionStorage.getItem(key)).toBe(`${newId}/${save.operationId}`);
  await act(async()=>next.resolve(response));
  expect(sessionStorage.getItem(key)).toBe(newId);
  expect(restore).not.toHaveBeenCalled();
  await act(async()=>page.result.current.discard());
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
},8000);

it('keeps storage failures local to the draft on save, reconnect and discard', async () => {
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full'); });
  try {
    const page = renderHook(useFixture, {initialProps:{field:'current'}});
    await waitFor(() => expect(blocked).toHaveBeenCalled(), {timeout:4000});
    expect(commands('draftSave')).toHaveLength(0);
    const deny = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied'); });
    try {
      fireEvent(window, new Event('online'));
      act(() => page.result.current.discard());
      expect(deny).toHaveBeenCalled();
      expect(restore).not.toHaveBeenCalled();
    } finally { deny.mockRestore(); }
    page.unmount();
  } finally { blocked.mockRestore(); }
}, 8000);

it('joins a pending draft write when leaving and ignores the old timer',async()=>{
  const saved=Promise.withResolvers<typeof response>();
  request.mockImplementationOnce(()=>saved.promise);
  const page=renderHook(()=>useFixture({field:'latest'}));
  await waitFor(()=>expect(commands('draftSave')).toHaveLength(1),{timeout:3000});
  const flushed=page.result.current.flush();
  saved.resolve(response);
  expect(await flushed).toBe(true);
  expect(commands('draftSave')).toHaveLength(1);
});

it('checks the restored expiry on return and refuses to leave after a rejected renewal', async () => {
  const {save} = await seed();
  const expires = Date.now() + 60_000;
  request.mockResolvedValueOnce({expiresAt:new Date(expires).toISOString(), values:save.data});
  const page = renderHook(useFixture, {initialProps:{}});
  await waitFor(() => expect(restore).toHaveBeenCalledOnce());
  page.rerender({field:'prior'});
  expect(await page.result.current.flush()).toBe(true);
  expect(commands('draftSave')).toHaveLength(1);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expires);
  try {
    request.mockRejectedValueOnce({status:403});
    expect(await page.result.current.flush()).toBe(false);
    expect(commands('draftSave')).toHaveLength(2);
    expect(commands('draftSave')[1].operationId).not.toBe(save.operationId);
    expect(commands('draftLoad')).toHaveLength(1);
  } finally { clock.mockRestore(); }
});
