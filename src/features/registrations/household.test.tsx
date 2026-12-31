import {act,render,waitFor,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import type {AnnualWindow} from './AnnualDates';
import type {Auth} from './annual';
import {annualRequest} from './annualTransport';
import {SharedEntries} from './SharedEntries';
import type {AnnualPeopleProps} from './AnnualPeople';
import {FamilyInvites} from './FamilyInvites';
import {mayAppend,useHousehold,type FamilyData} from './household';

vi.mock('./AnnualPeople',()=>({AnnualPeople:()=><span>受限名單</span>}));
vi.mock('./annualTransport',()=>({annualRequest:vi.fn()}));

it('allows an original applicant to add a guest despite an incomplete shared order',()=>{
  const data:FamilyData={registered:true,supported:true,open:true,linked:[],items:[{
    scopeId:crypto.randomUUID(),name:'',relationship:'',direction:'sent',linkResult:'none',
    state:'incomplete',confirmed:false,expiresAt:'2099-01-01T00:00:00Z',
  }]};
  expect(mayAppend(data)).toBe(true);
  expect(mayAppend({...data,registered:false})).toBe(false);
  expect(mayAppend({...data,open:false})).toBe(false);
  expect(mayAppend({...data,supported:false})).toBe(false);
  expect(mayAppend(undefined)).toBe(false);
});

const auth={} as Auth;
const labels=getMessages('zh-Hant').registrations;
function Sender({row}:{row:AnnualWindow}){
  const family=useHousehold(auth,row,0,true);
  return <>
    <FamilyInvites family={family} labels={labels} locale="zh-Hant" busy={false}/>
    <SharedEntries family={family} row={row} auth={auth} labels={labels} locale="zh-Hant" resume={0}
      api={{} as AnnualPeopleProps['api']} reportRooms={()=>{}}/>
  </>;
}

it.each([0,401,403,410])('masks peers before a delayed list after a revision change or denial (%i)',async status=>{
  vi.useFakeTimers();
  try{
    const row={eventId:crypto.randomUUID(),eventVersion:crypto.randomUUID()} as AnnualWindow;
    const pending=Promise.withResolvers<unknown>();
    const entryId=crypto.randomUUID();
    const send=vi.mocked(annualRequest).mockResolvedValueOnce({
      registered:true,supported:true,open:true,linked:[],revision:'before',
      items:[{scopeId:crypto.randomUUID(),direction:'sent',name:'測試會員',state:'active',entries:[entryId]}],
    }).mockResolvedValueOnce({
      stayPending:false,receipt:{entryId,entryVersion:crypto.randomUUID(),mode:'live'},
      participants:[{subjectId:crypto.randomUUID(),revision:crypto.randomUUID(),kind:'self',position:1}],
    }).mockImplementationOnce(async()=>{
      if(status)throw {status};
      return {revision:'after'};
    }).mockReturnValueOnce(pending.promise);
    const {container}=render(<><input aria-label="本人" defaultValue="草稿"/><Sender row={row}/></>);
    await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
    const own=within(container).getByLabelText('本人');
    own.focus();
    expect(within(container).getByText(labels.co.active)).toBeVisible();
    expect(within(container).getByText('受限名單')).toBeVisible();
    await act(async()=>{await vi.advanceTimersByTimeAsync(10001);});
    if(status) expect(within(container).queryByText('受限名單')).toBeNull();
    else expect(within(container).getByText('受限名單')).not.toBeVisible();
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({command:expect.objectContaining({task:'list'})}),auth,expect.anything());
    expect(within(container).queryByText(labels.co.active)).toBeNull();
    expect(own).toHaveFocus();
    expect(own).toHaveValue('草稿');
    await act(async()=>{pending.resolve({items:[],linked:[],revision:'after'});});
    expect(within(container).queryByText(labels.co.active)).toBeNull();
    expect(within(container).queryByText('受限名單')).toBeNull();
  }finally{
    vi.useRealTimers();
  }
});

// Run the real foreground polling interval concurrently. Only the remote
// acceptance and the progress/list transport are simulated. No private data.
it('shows accepted invitations within 15s at p95 on synthetic foreground senders',async()=>{
  const samples=Array.from({length:20},(_,index)=>({
    row:{eventId:crypto.randomUUID(),eventVersion:crypto.randomUUID()} as AnnualWindow,
    scopeId:crypto.randomUUID(),offset:index*450,accepted:0,response:0,visible:0,
  }));
  const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  vi.mocked(annualRequest).mockImplementation(async q=>{
    const {task,eventId}=q.command as {task:string;eventId:string};
    const sample=samples.find(s=>s.row.eventId===eventId)!;
    if(task==='progress'){
      await delay(80);
      sample.response=performance.now();
      return {revision:sample.accepted?'after':'before'};
    }
    if(task!=='list')throw Error('Unexpected household mutation');
    if(sample.accepted)await delay(120);
    return {registered:true,supported:true,open:true,linked:[],revision:sample.accepted?'after':'before',
      items:[{scopeId:sample.scopeId,direction:'sent',name:'測試會員',expiresAt:'2099-01-01T00:00:00Z',
        state:sample.accepted?'active':'pending'}]};
  });
  const {container}=render(<>{samples.map(s=><div key={s.scopeId}><Sender row={s.row}/></div>)}</>);
  await waitFor(()=>expect(within(container).getAllByText(labels.co.pending)).toHaveLength(samples.length));
  const replies=samples.map(async s=>{await delay(s.offset);s.accepted=performance.now();});
  await waitFor(()=>{
    samples.forEach((s,i)=>{
      if(s.visible)return;
      const label=within(container.children[i] as HTMLElement).queryByText(labels.co.active);
      if(label){
        expect(label).toBeVisible();
        s.visible=performance.now();
      }
    });
    expect(samples.every(s=>s.visible>s.response&&s.response>s.accepted&&s.accepted>0)).toBe(true);
  },{timeout:16000,interval:100});
  await Promise.all(replies);
  const p95=(from:'accepted'|'response')=>samples.map(s=>s.visible-s[from]).sort((a,b)=>a-b)[Math.ceil(samples.length*0.95)-1];
  console.info('Synthetic foreground household latency (ms)',{
    samples:samples.length,acceptanceToVisibleP95:Math.ceil(p95('accepted')),progressToVisibleP95:Math.ceil(p95('response')),
  });
  expect(p95('accepted')).toBeLessThanOrEqual(15000);
  expect(p95('response')).toBeLessThanOrEqual(15000);
},20000);
