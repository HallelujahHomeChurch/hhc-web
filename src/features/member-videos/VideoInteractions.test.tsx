import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {VideoInteractions} from './VideoInteractions';
import type {createMemberVideoApi} from './api';
beforeEach(()=>{Object.defineProperty(window,'matchMedia',{configurable:true,value:vi.fn(()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}))});});
function api(){return {interactions:vi.fn().mockResolvedValue({liked:false,likes:2,commentsEnabled:true}),metrics:vi.fn().mockResolvedValue({currentViewers:3,totalViews:8}),comments:vi.fn().mockResolvedValue({items:[]}),createComment:vi.fn(),setLike:vi.fn().mockResolvedValue({liked:true,likes:3,commentsEnabled:true})};}
it('retries an uncertain comment with the same identity and renders markup as plain text',async()=>{
 const client=api();client.createComment.mockRejectedValueOnce(new Error('lost')).mockResolvedValue({});
 render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false} liveMetrics/>);
 fireEvent.change(await screen.findByLabelText('Add a comment'),{target:{value:'<script>hello</script>'}});
 fireEvent.click(screen.getByRole('button',{name:'Comment'}));await screen.findByRole('alert');
 expect(screen.getByLabelText('Add a comment')).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Retry'}));
 await waitFor(()=>expect(client.createComment).toHaveBeenCalledTimes(2));expect(client.createComment.mock.calls[0][1]).toEqual(client.createComment.mock.calls[1][1]);
 expect(await screen.findByText('3 watching now')).toBeInTheDocument();
});
it('uses desired-state likes, and never displays unavailable metrics as zero',async()=>{
 const client=api();client.metrics.mockRejectedValue(new Error('unavailable'));
 render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false}/>);
 fireEvent.click(await screen.findByRole('button',{name:/2\s*Like/}));await waitFor(()=>expect(client.setLike).toHaveBeenCalledWith('r1',{liked:true}));expect(screen.queryByText('0 views')).toBeNull();
});
it('ignores a poll started before an acknowledged like',async()=>{
 const {act}=await import('@testing-library/react');const client=api();vi.useFakeTimers();
 try {
  render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false} liveMetrics/>);
  await act(async()=>{});
  let finish!:(v:unknown)=>void;client.interactions.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000)});
  fireEvent.click(screen.getByRole('button',{name:/2\s*Like/}));await act(async()=>{});
  await act(async()=>finish({liked:false,likes:2,commentsEnabled:true}));
  expect(screen.getByRole('button',{name:/3\s*Like/})).toHaveAttribute('aria-pressed','true');
  fireEvent.click(screen.getByRole('button',{name:/3\s*Like/}));await act(async()=>{});
  expect(client.setLike).toHaveBeenLastCalledWith('r1',{liked:false});
 } finally {vi.useRealTimers()}
});
it('reconciles a committed edit after its response is lost while preserving the draft',async()=>{
 const client=api();const comment={id:'c1',text:'Original',revision:1,mine:true,displayName:'Member',createdAt:'2026-10-15T10:00:00Z',replyCount:0,directChildCount:0,descendantReplyCount:0,deleted:false};
 client.comments.mockResolvedValue({items:[comment]});const updateComment=vi.fn().mockImplementation(async()=>{client.comments.mockResolvedValue({items:[{...comment,text:'Changed',revision:2}]});throw Error('Response lost')});
 render(<VideoInteractions api={{...client,updateComment} as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false}/>);
 fireEvent.click(await screen.findByLabelText('Comment actions'));fireEvent.click(screen.getByRole('button',{name:'Edit'}));fireEvent.change(screen.getByLabelText('Edit'),{target:{value:'Changed'}});fireEvent.click(screen.getByRole('button',{name:'Save'}));
 await waitFor(()=>expect(screen.queryByRole('button',{name:'Save'})).toBeNull());expect(screen.getByText('Changed',{selector:'p'})).toBeInTheDocument();expect(updateComment).toHaveBeenCalledOnce();
});

it('settles metrics independently from the comment summary without showing unavailable first',async()=>{
 const {act}=await import('@testing-library/react');const client=api();
 let stats!:(value:unknown)=>void,summary!:(value:unknown)=>void;
 client.metrics.mockImplementation(()=>new Promise(resolve=>{stats=resolve}));
 client.interactions.mockImplementation(()=>new Promise(resolve=>{summary=resolve}));
 const view=render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false}/>);
 expect(screen.queryByText('Viewing statistics unavailable')).not.toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout="video-interactions"]')).not.toBeNull();
 await act(async()=>stats({totalViews:0,currentViewers:0}));
 expect(screen.getByText('0 views')).toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout="video-interactions"]')).not.toBeNull();
 await act(async()=>summary({liked:false,likes:0,commentCount:0,commentsEnabled:true}));
 await screen.findByLabelText('Add a comment');
 expect(view.container.querySelector('[data-loading-layout="video-interactions"]')).toBeNull();
});

it('keeps the last valid metrics when a later poll fails',async()=>{
 const {act}=await import('@testing-library/react');const client=api();vi.useFakeTimers();
 try {
  render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false}/>);
  await act(async()=>{});expect(screen.getByText('8 views')).toBeInTheDocument();
  client.metrics.mockRejectedValue(new Error('offline'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000)});
  expect(screen.getByText('8 views')).toBeInTheDocument();
 }finally{vi.useRealTimers()}
});

it('replaces first-load metrics placeholders with unavailable after a failed request',async()=>{
 const client=api();client.metrics.mockRejectedValue(new Error('unavailable'));
 const view=render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false}/>);
 expect(screen.queryByText('Viewing statistics unavailable')).not.toBeInTheDocument();
 expect(await screen.findByText('Viewing statistics unavailable')).toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout="video-interactions"]')).toBeNull();
});

it.each(['ready','unavailable'] as const)('keeps one recommendation list while interactions become %s',async state=>{
 const client=api();let finish!:(value:unknown)=>void,fail!:(reason:unknown)=>void;
 client.interactions.mockReturnValue(new Promise((resolve,reject)=>{finish=resolve;fail=reject;}));
 render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Meeting" locale="en" live={false} recommendations={<nav aria-label="Other videos">Recommended recording</nav>}/>);
 expect(screen.getAllByRole('navigation',{name:'Other videos'})).toHaveLength(1);
 if(state==='ready')finish({liked:false,likes:2,commentsEnabled:true});else fail({code:'recording_interactions_unavailable'});
 await waitFor(()=>expect(document.querySelector('[data-loading-layout="video-interactions"]')).toBeNull());
 expect(screen.getAllByRole('navigation',{name:'Other videos'})).toHaveLength(1);
 if(state==='ready'){
  const recommendations=screen.getByRole('navigation',{name:'Other videos'}),comments=await screen.findByRole('region',{name:/Comments/});
  expect(recommendations.compareDocumentPosition(comments)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 }else expect(screen.queryByRole('textbox')).toBeNull();
});

it('suppresses comments and their loading skeleton during live broadcasts while reporting viewer count and channel identity',async()=>{
 const client=api();const onViewerCount=vi.fn();
 let finishInteractions!:(value:unknown)=>void;
 client.interactions.mockReturnValueOnce(new Promise(resolve=>{finishInteractions=resolve;}));
 const view=render(<VideoInteractions api={client as unknown as ReturnType<typeof createMemberVideoApi>} id="r1" title="Sunday Live" channelName="哈利路亞家教會" locale="zh-Hant" live onViewerCount={onViewerCount} recommendations={<nav aria-label="推薦影片">下一部</nav>}/>);
 expect(screen.getByText('哈利路亞家教會')).toBeInTheDocument();
 expect(view.container.querySelector('[data-loading-layout="video-interactions"]')).toBeNull();
 expect(screen.getAllByRole('navigation',{name:'推薦影片'})).toHaveLength(1);
 finishInteractions({liked:false,likes:12,commentCount:5,commentsEnabled:true});
 expect(await screen.findByText('3 人正在觀看')).toBeInTheDocument();
 expect(onViewerCount).toHaveBeenCalledWith(3);
 expect(screen.queryByLabelText('發表留言')).toBeNull();
 expect(screen.queryByRole('region',{name:/則留言/})).toBeNull();
 expect(client.comments).not.toHaveBeenCalled();
});

it('keeps the polling interval when the parent receives the live viewer count', async () => {
  const {act} = await import('@testing-library/react');
  const client = api();
  const props = {api: client as unknown as ReturnType<typeof createMemberVideoApi>, id: 'r1', title: 'Live', locale: 'en', live: true};
  vi.useFakeTimers();
  try {
    const initial = vi.fn(), next = vi.fn();
    const view = render(<VideoInteractions {...props} onViewerCount={initial}/>);
    await act(async () => {});
    expect(initial).toHaveBeenCalledWith(3);
    view.rerender(<VideoInteractions {...props} onViewerCount={next}/>);
    await act(async () => {});
    expect(client.metrics).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(client.metrics).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledWith(3);
  } finally {
    vi.useRealTimers();
  }
});

it('presents the mobile summary before icon actions and keeps the count in sync', async () => {
  vi.mocked(window.matchMedia).mockImplementation(query => ({
    matches: query.includes('max-width'), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }) as unknown as MediaQueryList);
  render(<VideoInteractions api={api() as unknown as ReturnType<typeof createMemberVideoApi>}
    id="r1" title="Meeting" locale="zh-Hant" description="完整說明" live={false}/>);
  const count = await screen.findByText('2 個讚');
  const like = screen.getByRole('button', {name: '按讚'});
  expect(count.compareDocumentPosition(like) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('8 次觀看')).toBeInTheDocument();
  fireEvent.click(like);
  expect(await screen.findByText('3 個讚')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: '顯示更多'}));
  expect(screen.getByRole('button', {name: '收合'})).toHaveAttribute('aria-expanded', 'true');
});
