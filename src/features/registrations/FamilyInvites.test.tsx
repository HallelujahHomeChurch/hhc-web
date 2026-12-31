import {act,fireEvent,render,waitFor,screen,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import type {AnnualWindow} from './AnnualDates';
import type {Auth} from './annual';
import {annualRequest} from './annualTransport';
import {FamilyInvites} from './FamilyInvites';
import {useHousehold} from './household';

vi.mock('./annualTransport',()=>({annualRequest:vi.fn()}));

const row={eventId:crypto.randomUUID(),eventVersion:crypto.randomUUID()} as AnnualWindow;
const auth={} as Auth;
const labels=getMessages('zh-Hant').registrations;
const c=labels.co;
const linkId=crypto.randomUUID();
const dependents=[{name:'測試孩子',kind:'child'},{name:'測試長輩',kind:'elder'}];
const link={linkId,displayName:'測試配偶',canJoint:true,confirmationId:'offer',dependents};
const item={scopeId:crypto.randomUUID(),state:'pending',name:'測試配偶',direction:'received',
  expiresAt:'2099-01-01T00:00:00Z',joint:true,confirmationId:'response',dependents};
function Form({resume=0,inviteOnly=true}:{resume?:number;inviteOnly?:boolean}){
  const family=useHousehold(auth,row,resume,true);
  return <><input aria-label="draft"/><FamilyInvites inviteOnly={inviteOnly} family={family} labels={labels} locale="zh-Hant" busy={false}/></>;
}
function setup(items:object[]=[item],offer=link,inviteOnly=true,requests:object[]=[]){
  const calls:Record<string,unknown>[]=[];
  const data={items,requests,linked:[offer],registered:true,supported:true,open:true,revision:'one'};
  vi.mocked(annualRequest).mockImplementation(async q=>{
    const cmd=q.command as Record<string,unknown>;
    calls.push(cmd);
    if(cmd.task==='list')return structuredClone(data);
    if(cmd.task==='progress')return {revision:data.revision};
    return {state:'active'};
  });
  return {calls,data,...render(<Form inviteOnly={inviteOnly}/>)};
}
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it('only sends a named selection without creating a group',async()=>{
  const {calls}=setup([]);
  fireEvent.click(await screen.findByText('＋ '+c.invite));
  fireEvent.click(await screen.findByText('測試配偶'));
  const dialog=within(screen.getByRole('dialog'));
  expect(dialog.getByText(c.sendJoint)).toBeDisabled();
  fireEvent.click(dialog.getByRole('checkbox',{name:/測試長輩/}));
  expect(dialog.getByRole('checkbox',{name:/測試孩子/})).not.toBeChecked();
  await act(async()=>{fireEvent.click(dialog.getByText(c.sendJoint));});
  expect(calls.find(q=>q.task==='assist')).toMatchObject({linkId,relationship:'spouse',consent:true,joint:true,confirmationId:'offer',jointIndices:[1]});
  expect(calls.some(q=>q.task==='invite')).toBe(false);
});
it('keeps a named grant independent of the original group',async()=>{
  const {calls}=setup([{...item,state:'active',joint:false,linkId,canJoint:true}]);
  await screen.findByText(c.active);
  fireEvent.click(await screen.findByText('＋ '+c.invite));
  fireEvent.click(await screen.findByText(c.upgrade));
  const dialog=within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('checkbox',{name:/測試長輩/}));
  await act(async()=>{fireEvent.click(dialog.getByText(c.sendJoint));});
  expect(calls.find(q=>q.task==='assist')).not.toHaveProperty('scopeId');
  expect(calls.find(q=>q.task==='assist')).toMatchObject({joint:true,confirmationId:'offer',jointIndices:[1]});
});
it.each([false,true])('requires a separate decision for the displayed scope (%s)',async joint=>{
  const {calls}=setup();
  fireEvent.click(await screen.findByText(c.respond));
  const confirm=screen.getByRole('button',{name:c.accept});
  fireEvent.click(confirm,{detail:2});
  expect(calls.some(q=>q.task==='accept')).toBe(false);
  fireEvent.click(screen.getByText(c.later));
  fireEvent.click(screen.getByText(c.respond));
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  if(joint)fireEvent.click(screen.getByRole('checkbox'));
  await act(async()=>{fireEvent.click(screen.getByText(joint?c.acceptJoint:c.accept));});
  const accept=calls.find(q=>q.task==='accept');
  expect(accept).toMatchObject({scopeId:item.scopeId,confirmationId:'response',consent:true});
  if(joint)expect(accept).toHaveProperty('joint',true);
  else expect(accept).not.toHaveProperty('joint');
});
it('withdraws only the named upgrade proposal',async()=>{
  const proposal={...item,direction:'sent',upgrade:true};
  const {calls}=setup([{...item,scopeId:crypto.randomUUID(),state:'active',joint:false},proposal]);
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  const withdraw=await screen.findByText(c.withdraw+' · '+proposal.name);
  await act(async()=>{fireEvent.click(withdraw);});
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(proposal.name));
  expect(calls.filter(q=>q.task!=='list')).toEqual([expect.objectContaining({scopeId:item.scopeId,task:'withdraw'})]);
  expect(screen.getByText(c.active)).toBeVisible();
});
it('polls only revisions, preserves draft focus and masks on failure or background',async()=>{
  vi.useFakeTimers();
  const {calls,data,rerender}=setup();
  const tick=async(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
  await tick(0);
  const draft=screen.getByLabelText('draft');
  fireEvent.change(draft,{target:{value:'未送出'}});
  draft.focus();
  await tick(10000);
  expect(calls.map(q=>q.task)).toEqual(['list','progress']);
  data.revision='two';
  data.items=[{...item,state:'active'}];
  await tick(10000);
  expect(screen.getByText(c.active)).toBeVisible();
  expect(calls.map(q=>q.task)).toEqual(['list','progress','progress','list']);
  expect(draft).toHaveFocus();
  expect(draft).toHaveValue('未送出');
  vi.mocked(annualRequest).mockRejectedValueOnce({status:503});
  await tick(10000);
  expect(screen.queryByText(c.active)).toBeNull();
  expect(screen.getByText(c.unavailable)).toBeVisible();
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
  fireEvent(document,new Event('visibilitychange'));
  await tick(90000);
  expect(calls).toHaveLength(4);
  hidden.mockReturnValue(false);
  rerender(<Form resume={1}/>);
  await tick(0);
  expect(screen.getByText(c.active)).toBeVisible();
  expect(draft).toHaveValue('未送出');
});
it('discovers new tasks from an empty list and discards stale confirmations',async()=>{
  vi.useFakeTimers();
  const {data,calls}=setup([]);
  await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  data.revision='two';
  data.items=[item];
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);});
  fireEvent.click(screen.getByText(c.respond));
  fireEvent.click(screen.getByRole('checkbox'));
  data.revision='three';
  data.items=[{...item,confirmationId:'changed'}];
  await act(async()=>{await vi.advanceTimersByTimeAsync(10000);});
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(calls.some(q=>q.task==='accept')).toBe(false);
});
it.each(['review','ready'])('never requests fresh joint access on %s',async state=>{
  const {calls}=setup([{...item,state}]);
  fireEvent.click(await screen.findByText(state==='ready'?c.resume:c.respond));
  const dialog=within(screen.getByRole('dialog'));
  expect(dialog.queryByRole('checkbox')).toBeNull();
  const task=state==='ready'?'resume':'approve';
  await act(async()=>{fireEvent.click(dialog.getByText(c[task]));});
  const command=calls.find(q=>q.task===task);
  expect(command).toMatchObject({confirmationId:item.confirmationId,scopeId:item.scopeId});
  expect(command).not.toHaveProperty('joint');
});

it('blocks old invitations without a fresh confirmation',async()=>{
  const {calls}=setup([{...item,confirmationId:undefined}]);
  expect(await screen.findByText(c.incomplete)).toBeVisible();
  expect(screen.queryByText(c.respond)).toBeNull();
  expect(calls.map(q=>q.task)).toEqual(['list']);
});

it('shows only the proposed subset to the recipient',async()=>{
  setup([{...item,dependents:[dependents[1]]}]);
  fireEvent.click(await screen.findByText(c.respond));
  const dialog=within(screen.getByRole('dialog'));
  expect(dialog.getByText(/測試長輩/)).toBeVisible();
  expect(dialog.queryByText(/測試孩子/)).toBeNull();
  expect(dialog.getAllByRole('checkbox')).toHaveLength(1);
});

it('never grants access to unselected future dependents',async()=>{
  const {calls}=setup([],{...link,dependents:[]});
  fireEvent.click(await screen.findByText('＋ '+c.invite));
  const dialog=within(screen.getByRole('dialog'));
  expect(await dialog.findByText(/測試配偶/)).toBeVisible();
  expect(dialog.queryByRole('checkbox')).toBeNull();
  expect(dialog.queryByText(c.sendJoint)).toBeNull();
  expect(calls.some(q=>q.task==='assist')).toBe(false);
});

it('renders no separate management section or second invitation action for an empty household', async()=>{
  setup([],link,false);
  await waitFor(()=>expect(screen.queryByRole('region')).toBeNull());
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByText('查看家人與停止協助')).toBeNull();
});

it('confirms the profile relationship without granting access to an entry',async()=>{
  const {calls}=setup([],link,false,[{linkId,displayName:'新家人'}]);
  const relation=await screen.findByLabelText(c.relation);
  fireEvent.change(relation,{target:{value:'spouse'}});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:c.linkAction}));});
  expect(calls.find(q=>q.task==='confirmFamily')).toMatchObject({linkId,relationship:'spouse',consent:true});
  expect(calls.some(q=>q.task==='invite'||q.task==='assist')).toBe(false);
});

it('identifies each pending person by order position before stopping help',async()=>{
  const pending={...item,state:'binding',direction:'sent',dependentOnly:true};
  const second=crypto.randomUUID();
  const {calls}=setup([pending,{...pending,scopeId:second}].map((p,i)=>({...p,dependents:[{...dependents[0],position:i+2}]})));
  const row=await screen.findByText(/測試孩子 #3/);
  await act(async()=>{fireEvent.click(within(row.closest('li')!).getByText(c.stop));});
  expect(calls.filter(q=>q.task==='stop')).toEqual([expect.objectContaining({scopeId:second})]);
});
