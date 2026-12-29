import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import type {createRegistrationWindowsClient} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {RoomCode,RoomGroups} from './PersonalRoom';
import type {Person} from './participantChanges';

const labels=getMessages('zh-Hant').registrations;
const eventId=crypto.randomUUID(),entryId=crypto.randomUUID(),groupId=crypto.randomUUID();
const stay={choice:'friends' as const,groupId,effective:true,people:3};
const subjectId=crypto.randomUUID(),revision=crypto.randomUUID();
const member={subjectId,revision,position:2,stay} as unknown as Person;

it('counts each effective group once, including external guests without exposing their names',()=>{
  const {rerender}=render(<RoomGroups labels={labels} people={[
    {name:'家人甲',stay},{name:'家人乙',stay},{name:'等待中',stay:{...stay,awaitingHost:true}},
    {name:'家人丙',stay:{...stay,groupId:crypto.randomUUID(),people:2}},
  ]}/>);
  expect(screen.getAllByText(/同房組目前/)).toHaveLength(2);
  expect(screen.getByText(/同房組目前有 3 人 · 另 1 人（姓名未顯示）/)).toBeVisible();
  expect(screen.queryByText(/等待中/)).toBeNull();
  rerender(<RoomGroups labels={labels} people={[{name:'甲',stay:{...stay,people:1}},
    {name:'乙',stay:{...stay,effective:undefined}}]}/>);
  expect(screen.queryByText(labels.room.title)).toBeNull();
});
it('does not invent an external guest count from different revisions of a shared room',()=>{
  const {rerender}=render(<RoomGroups labels={labels} people={[
    {name:'甲',stay}, {name:'乙',stay:{...stay,people:1}},
  ]}/>);
  expect(screen.getByRole('alert')).toHaveTextContent(labels.room.refresh);
  expect(screen.queryByText(/同房組目前/)).toBeNull();
  rerender(<RoomGroups labels={labels} people={[
    {name:'甲',stay},{name:'乙',stay},{name:'舊邀請',stay:{...stay,invitationInvalid:true}},
  ]}/>);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/舊邀請/)).toBeNull();
  expect(screen.getByText(/另 1 人（姓名未顯示）/)).toBeVisible();
});

function setup(query:ReturnType<typeof vi.fn>){
  const api={personStay:query} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const refresh=vi.fn();
  const ui=render(<RoomCode {...{api,eventId,entryId,member,labels,refresh}}/>);
  expect(query).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(labels.room.manage));
  return {...ui,refresh};
}
it('requests an individual code only on demand and confirms a rotation against the displayed revision',async()=>{
  const status={groupId,revision,people:2,canInvite:true,canRevoke:true,code:'ABCDEFGHIJKLMNOP'};
  const query=vi.fn().mockResolvedValueOnce(status).mockResolvedValueOnce({...status,revision:crypto.randomUUID(),code:'PONMLKJIHGFEDCBA'});
  const {refresh}=setup(query);
  expect(await screen.findByText(status.code)).toBeVisible();
  fireEvent.click(screen.getByText(labels.party.invite));
  expect(query).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText(labels.party.confirmInvite));
  await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
  expect(query.mock.calls.map(([q])=>q)).toEqual(['stayStatus','stayInvite'].map(action=>({eventId,entryId,person:{subjectId,revision,action}})));
  expect(screen.queryByText(status.code)).toBeNull();
});
it('never shows a mismatched invitation when rereading status',async()=>{
  const query=vi.fn().mockResolvedValue({revision,people:1,groupId:crypto.randomUUID(),code:'ABCDEFGHIJKLMNOP',canInvite:true,canRevoke:false});
  const {refresh}=setup(query);
  fireEvent.click(await screen.findByText(labels.retry));
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByText('ABCDEFGHIJKLMNOP')).toBeNull();
  await screen.findByText(labels.retry);
  expect(query.mock.calls.map(([q])=>q.person.action)).toEqual(['stayStatus','stayStatus']);
  expect(screen.queryByText('ABCDEFGHIJKLMNOP')).toBeNull();
});
it('recovers an individual invitation on retry without a roster change',async()=>{
  const status={groupId,revision,people:2,canInvite:true,canRevoke:true,code:'ABCDEFGHIJKLMNOP'};
  const query=vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce(status);
  setup(query);
  fireEvent.click(await screen.findByText(labels.retry));
  expect(await screen.findByText(status.code)).toBeVisible();
  expect(query.mock.calls.map(([q])=>q.person.action)).toEqual(['stayStatus','stayStatus']);
});
it('reads status instead of replaying a failed invitation change',async()=>{
  const status={groupId,revision,people:2,canInvite:true,canRevoke:true,code:'ABCDEFGHIJKLMNOP'};
  const query=vi.fn().mockResolvedValueOnce(status).mockRejectedValueOnce(Error()).mockResolvedValueOnce(status);
  setup(query);
  fireEvent.click(await screen.findByText(labels.party.invite));
  fireEvent.click(screen.getByText(labels.party.confirmInvite));
  fireEvent.click(await screen.findByText(labels.retry));
  expect(await screen.findByText(status.code)).toBeVisible();
  expect(query.mock.calls.map(([q])=>q.person.action)).toEqual(['stayStatus','stayInvite','stayStatus']);
});
it('keeps inherited and withdrawn permissions read only',async()=>{
  setup(vi.fn().mockResolvedValue({revision,people:2,groupId,canInvite:false,canRevoke:false}));
  expect(await screen.findByText(labels.room.following)).toBeVisible();
  expect(screen.queryByText(labels.party.invite)).toBeNull();
});
it.each(['invite','revoke'] as const)('never offers the old primary code while refreshing after %s',async action=>{
  const primary={choice:'friends' as const,locked:false,revision,groupId,people:2,code:'ABCDEFGHIJKLMNOP'};
  const next={...primary,revision:crypto.randomUUID(),code:action==='invite'?'PONMLKJIHGFEDCBA':undefined};
  const stay=vi.fn().mockResolvedValue(next);
  const api={stay} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const refresh=vi.fn();
  render(<RoomCode {...{api,eventId,entryId,member,labels,refresh,primary}}/>);
  fireEvent.click(screen.getByText(labels.party[action]));
  fireEvent.click(screen.getByText(action==='invite'?labels.party.confirmInvite:labels.party.confirmRevoke));
  await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());
  expect(screen.queryByText(primary.code)).toBeNull();
  if(next.code)expect(screen.getByText(next.code)).toBeVisible();
  else expect(screen.queryByText(labels.party.copyCode)).toBeNull();
});

const primary={choice:'friends' as const,locked:false,revision,groupId,people:2,code:'ABCDEFGHIJKLMNOP'};
function changePrimary(stay:ReturnType<typeof vi.fn>,action:'invite'|'revoke'){
  const api={stay} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  render(<RoomCode {...{api,eventId,entryId,member,labels,refresh:vi.fn(),primary}}/>);
  fireEvent.click(screen.getByText(labels.party[action]));
  fireEvent.click(screen.getByText(action==='invite'?labels.party.confirmInvite:labels.party.confirmRevoke));
}
it('keeps the previous code hidden through failed, mismatched and locked status retries',async()=>{
  const stay=vi.fn().mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error())
    .mockResolvedValueOnce({...primary,groupId:crypto.randomUUID()})
    .mockResolvedValueOnce({...primary,locked:true}).mockResolvedValueOnce(primary);
  changePrimary(stay,'invite');
  for(let i=0;i<4;i++){
    const retry=await screen.findByText(labels.retry);
    expect(screen.queryByText(primary.code)).toBeNull();
    fireEvent.click(retry);
  }
  expect(await screen.findByText(primary.code)).toBeVisible();
  expect(stay.mock.calls.slice(1).map(([q])=>q.stay)).toEqual(Array(4).fill({action:'status'}));
});
it.each(['invite','revoke'] as const)('checks status once after a lost %s response',async action=>{
  vi.useFakeTimers();
  try{
    const code=action==='invite'?'PONMLKJIHGFEDCBA':undefined;
    const stay=vi.fn().mockReturnValueOnce(new Promise(()=>{}))
      .mockResolvedValueOnce({...primary,revision:crypto.randomUUID(),code});
    changePrimary(stay,action);
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    expect(stay.mock.calls.map(([q])=>q.stay)).toEqual([{action,revision},{action:'status'}]);
    expect(stay.mock.calls[0][1].aborted).toBe(true);
    expect(screen.queryByText(primary.code)).toBeNull();
    expect(screen.getByText(code??labels.party.invite)).toBeVisible();
  }finally{vi.useRealTimers()}
});
it('allows retry when individual status hangs',async()=>{
  vi.useFakeTimers();
  try{
    const query=vi.fn().mockReturnValueOnce(new Promise(()=>{}))
      .mockResolvedValueOnce({revision,people:2,groupId,canInvite:false,canRevoke:false});
    setup(query);
    await act(()=>vi.advanceTimersByTimeAsync(30000));
    await act(async()=>{fireEvent.click(screen.getByText(labels.retry))});
    expect(screen.getByText(labels.room.following)).toBeVisible();
    expect(query.mock.calls.map(([q])=>q.person.action)).toEqual(['stayStatus','stayStatus']);
  }finally{vi.useRealTimers()}
});

it.each([['spouse','配偶'],['mother','母親'],['other:private','家人'],['unknown','家人']])(
  'uses the viewer term %s only for a confirmed room peer and keeps avatar initials', (relationship,term)=>{
    const room={...stay,choice:'family' as const};
    const people=[{name:'林小明',kind:'self' as const,position:1,stay:room},{name:'林小華',kind:'child' as const,position:2,stay:room}];
    const primary={...room,familyRoomPeers:[{name:'陳美惠',relationship}]};
    render(<RoomGroups labels={labels} people={people} primary={primary}/>);
    expect(screen.getByText('陳美惠（'+term+'）').parentElement).toHaveTextContent('林小明（本人）、林小華（孩子）、陳美惠（'+term+'）');
    expect(screen.getByText('惠')).toBeVisible();
    expect(screen.queryByText(/private|另筆報名/)).toBeNull();
  },
);

it('counts distinct authorized subjects even when display names match and masks inconsistent peers',()=>{
  const self={name:'同名',stay:{...stay,choice:'family' as const},subjectId,entryId,position:1};
  const child={...self,subjectId:crypto.randomUUID(),position:2};
  const people=[self,child,{...child}];
  const {rerender}=render(<RoomGroups labels={labels} people={people}/>);
  expect(screen.getByText('同名').parentElement).toHaveTextContent('同名、同名');
  expect(screen.getByText(/另 1 人（姓名未顯示）/)).toBeVisible();
  const peers={choice:'family' as const,groupId,people:3,familyRoomPeers:[{name:'另一單'}]};
  rerender(<RoomGroups labels={labels} people={people} primary={peers}/>);
  expect(screen.getByText('另一單（家人）').parentElement).toHaveTextContent('同名、同名、另一單（家人）');
  expect(screen.queryByText(/姓名未顯示/)).toBeNull();
  rerender(<RoomGroups labels={labels} people={people} primary={{...peers,choice:'friends'}}/>);
  expect(screen.queryByText(/另一單/)).toBeNull();
  rerender(<RoomGroups labels={labels} people={people} primary={{...peers,people:2}}/>);
  expect(screen.queryByText(/另一單/)).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(labels.room.refresh);
  rerender(<RoomGroups labels={labels} people={people} primary={{...peers,groupId:crypto.randomUUID()}}/>);
  expect(screen.queryByText(/另一單/)).toBeNull();
});

it('overrides stale effective counts only after a new, consistent status, even on an older response with no peer field',()=>{
  const self={name:'合成會員',stay,subjectId,entryId,position:1};
  const primary={choice:'friends' as const,groupId,people:2};
  const retry=vi.fn();
  const {rerender}=render(<RoomGroups labels={labels} people={[self]} primary={primary} retry={retry}/>);
  expect(screen.queryByText(/另 2 人/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:labels.retry}));
  expect(retry).toHaveBeenCalledOnce();
  rerender(<RoomGroups labels={labels} people={[self]} primary={{...primary,people:3}} retry={retry}/>);
  expect(screen.getByText(/另 2 人/)).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('never uses the requested family group as evidence for an effective room',()=>{
  const self={name:'合成會員',stay:{...stay,choice:'family' as const},subjectId,entryId,position:1};
  const primary={choice:'family' as const,groupId:crypto.randomUUID(),people:3,familyRoomPeers:[{name:'合成家人'}]};
  render(<RoomGroups labels={labels} people={[self]} primary={primary}/>);
  expect(screen.queryByText(/合成家人|另 2 人|合成會員/)).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(labels.room.refresh);
});

it.each([
  {choice:'friends' as const,groupId:crypto.randomUUID()},
  {choice:'family' as const,groupId},
  {choice:'office' as const,groupId:undefined},
])('masks a stale group or choice without peer details (%j)',primary=>{
  const self={name:'合成會員',stay,subjectId,entryId,position:1};
  const retry=vi.fn();
  render(<RoomGroups labels={labels} people={[self]} primary={{...primary,people:3}} retry={retry}/>);
  expect(screen.queryAllByText(/合成會員|同房組目前|另 2 人/)).toHaveLength(0);
  expect(screen.getByRole('alert')).toHaveTextContent(labels.room.refresh);
  fireEvent.click(screen.getByRole('button',{name:labels.retry}));
  expect(retry).toHaveBeenCalledOnce();
});
