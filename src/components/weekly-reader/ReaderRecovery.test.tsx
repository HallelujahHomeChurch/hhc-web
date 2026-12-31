import {useState, type ComponentProps} from 'react';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {readerFixture} from '@/features/weekly-reader/test-fixture';
import {ReaderRecovery} from './ReaderRecovery';
const value = readerFixture();
const mocks = vi.hoisted(() => ({prepare: vi.fn(), finish: vi.fn(), choose: vi.fn(), read: vi.fn(), identity: vi.fn()}));
vi.mock('@/features/weekly-reader/upgrade', () => ({prepareReaderUpgrade: mocks.prepare, finishReaderUpgrade: mocks.finish}));
vi.mock('@/features/weekly-reader/offline-store', () => ({supportsOfflineReader: () => true, getOfflineIdentity: mocks.identity, readPrivateBinding: mocks.read, bindOnlinePrivate: vi.fn(), chooseReaderRecovery: mocks.choose}));
const api = {open: vi.fn(), renew: vi.fn(), current: vi.fn(), privateState: vi.fn(), mutate: vi.fn()};
const props = {api, value, selector: {accountId: 'account-a', issueNumber: 1739, series: 'general' as const, contentLocale: 'zh-Hant' as const}, messages: getMessages('en').weeklyReader, onUpdated: vi.fn(), onFailure: vi.fn()};
function RecoveryHarness(props: Omit<ComponentProps<typeof ReaderRecovery>, 'drafts' | 'onDraftsChange'>) {
  const [drafts, onDraftsChange] = useState<Record<string, string>>({});
  return <ReaderRecovery {...props} drafts={drafts} onDraftsChange={onDraftsChange}/>;
}
const cloud = {accountId: 'account-a', documentId: value.document.documentId, appliedRevision: 2, currentRevision: 2, notes: [], highlights: [], progress: null, conflicts: []};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.identity.mockResolvedValue({accountId: 'account-a', epoch: 1}); mocks.read.mockResolvedValue({epoch: 1, revision: 1, onlineOnly: false, replica: null});
  mocks.prepare.mockResolvedValue({value, state: cloud, queue: [], mutations: [], recovery: [], previousRevision: 1}); mocks.finish.mockResolvedValue({value, state: cloud});
});
it.each(['keep-reading', 'close', 'back'] as const)('retains edited recovery text after %s and reopening', async how => {
  const mutation = {mutationId: 'draft-note', documentRevision: 1, createdAt: '', kind: 'editNote', baseVersion: 1, payload: {noteId: 'note', text: 'Original local text'}};
  mocks.prepare.mockResolvedValue({value, state: {...cloud, notes: [{id: 'note', text: 'Cloud text', version: 2, sentenceIds: ['s0'], deleted: false}]}, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: mutation.mutationId, reason: 'note_conflict'}], previousRevision: 1});
  const closeRef = {current: null as (() => boolean) | null};
  render(<RecoveryHarness {...props} closeRef={closeRef}/>);
  fireEvent.click(screen.getByRole('button', {name: props.messages.reviewSync}));
  const input = await screen.findByRole('textbox', {name: props.messages.noteText});
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, {target: {value: 'My newly merged text'}});
  if (how === 'back') act(() => {closeRef.current?.();});
  else fireEvent.click(screen.getByRole('button', {name: how === 'close' ? props.messages.noteClose : props.messages.keepReading}));
  fireEvent.click(screen.getByRole('button', {name: props.messages.reviewSync}));
  expect(await screen.findByRole('textbox', {name: props.messages.noteText})).toHaveValue('My newly merged text');
  const unload = new Event('beforeunload', {cancelable: true});
  window.dispatchEvent(unload); expect(unload.defaultPrevented).toBe(true);
  expect(mocks.choose).not.toHaveBeenCalled();
});
it('shows the original historical range while requiring a fresh location after revision change', async () => {
  const mutation = {mutationId: 'historical', documentRevision: 1, createdAt: '', kind: 'restoreHighlight', payload: {historyId: 'history', sentenceIds: ['s0'], color: 'red', ranges: [{sentenceId: 's0', start: 0, end: 1}]}};
  const current = {...value, document: {...value.document, revision: 2}};
  const history = [{id: 'history', highlight: {sentenceId: 'old', quote: '甲😀乙', active: false, version: 1, updatedAt: '', color: 'red', segments: [{start: 1, end: 2, color: 'red'}]}}];
  mocks.prepare.mockResolvedValue({value: current, state: {...cloud, highlightHistory: history}, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: mutation.mutationId, reason: 'mapping_unavailable'}], previousRevision: 1});
  render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  expect(await screen.findByText('😀')).toBeInTheDocument();
  expect(screen.getByRole('button', {name: 'Keep local'})).toBeDisabled();
  expect(screen.getByRole('radio', {name: props.messages.redHighlight})).toBeChecked();
});
it('requires a new native range after revision change and retains only its exact offsets', async () => {
  const mutation = {mutationId: 'partial-old', documentRevision: 1, createdAt: '', kind: 'setHighlight', payload: {sentenceIds: ['s0'], color: 'yellow', ranges: [{sentenceId: 's0', start: 1, end: 3}]}};
  const current = {...value, document: {...value.document, revision: 2}};
  mocks.prepare.mockResolvedValue({value: current, state: cloud, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: mutation.mutationId, reason: 'mapping_unavailable'}], previousRevision: 1});
  const {container} = render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  const keep = await screen.findByRole('button', {name: 'Keep local'});
  await waitFor(() => expect(screen.queryByText(props.messages.syncSyncing)).not.toBeInTheDocument());
  expect(keep).toBeDisabled();
  expect(screen.getByText('容0')).toBeInTheDocument();
  const sentence = container.ownerDocument.querySelector('[data-sentence-id="s0"]')!;
  fireEvent.pointerDown(sentence);
  const native = document.createRange(); native.setStart(sentence.firstChild!, 0); native.setEnd(sentence.firstChild!, 2);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(native);
  fireEvent(document, new Event('selectionchange'));
  expect(keep).not.toBeDisabled();
  fireEvent.pointerDown(keep); fireEvent.click(keep);
  await waitFor(() => expect(mocks.choose).toHaveBeenCalled());
  expect(mocks.choose.mock.calls[0][2]).toMatchObject({documentRevision: 2, payload: {sentenceIds: ['s0'], ranges: [{sentenceId: 's0', start: 0, end: 2}]}});
});
it('requires explicit mobile clause reselection without silently enlarging a historical partial range', async () => {
  const mutation = {mutationId: 'partial-mobile', documentRevision: 1, createdAt: '', kind: 'setHighlight', payload: {sentenceIds: ['s0'], color: 'yellow', ranges: [{sentenceId: 's0', start: 1, end: 3}]}};
  const current = structuredClone(value); current.document.revision=2;
  const component=current.document.content.components[1];
  if(component.type!=='backSummary')throw new Error('fixture');
  component.items[0].blocks[0].sentences[0].spans=[{text:'甲😀，乙。丙。',fontRole:'body'}];
  mocks.prepare.mockResolvedValue({value: current, state: cloud, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: mutation.mutationId, reason: 'mapping_unavailable'}], previousRevision: 1});
  const {container} = render(<RecoveryHarness {...props} mobile/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  const keep = await screen.findByRole('button', {name: 'Keep local'});
  await waitFor(() => expect(screen.queryByText(props.messages.syncSyncing)).not.toBeInTheDocument());
  expect(keep).toBeDisabled();
  expect(mocks.choose).not.toHaveBeenCalled();
  fireEvent.click(container.ownerDocument.querySelector('[data-sentence-id="s1"][data-fragment-start="3"]')!);
  expect(keep).toBeEnabled();
  fireEvent.click(keep);
  await waitFor(() => expect(mocks.choose).toHaveBeenCalled());
  expect(mocks.choose.mock.calls[0][2]).toMatchObject({documentRevision: 2, payload: {sentenceIds: ['s1'], ranges: [{sentenceId: 's1', start: 3, end: 5}]}});
});
it('requires explicit acceptance before switching and retains the reader on cancellation or failure', async () => {
  render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  await screen.findByRole('button', {name: 'Apply and synchronize'});
  expect(mocks.finish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: 'Keep reading'}));
  expect(props.onUpdated).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  mocks.finish.mockRejectedValueOnce(new TypeError('offline'));
  fireEvent.click(await screen.findByRole('button', {name: 'Apply and synchronize'}));
  await waitFor(() => expect(props.onFailure).toHaveBeenCalled());
  expect(props.onUpdated).not.toHaveBeenCalled();
});
it('reselects a queued note anchor without editing or duplicating its private text', async () => {
  const mutation = {mutationId: 'reanchor-old', documentRevision: 1, createdAt: '', kind: 'reanchorNote', baseVersion: 1, payload: {noteId: 'note', sentenceIds: ['s0'], ranges: [{sentenceId: 's0', start: 1, end: 3}]}};
  const current = {...value, document: {...value.document, revision: 2}};
  const note = {id: 'note', text: 'Private unchanged', quote: 'Original preserved', version: 3, deleted: false, sentenceIds: [], inactiveAnchors: [], reanchorRequired: true};
  mocks.prepare.mockResolvedValue({value: current, state: {...cloud, notes: [note]}, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: mutation.mutationId, reason: 'mapping_unavailable'}], previousRevision: 1});
  const {container} = render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  const keep = await screen.findByRole('button', {name: 'Keep local'});
  await waitFor(() => expect(screen.queryByText(props.messages.syncSyncing)).not.toBeInTheDocument());
  expect(keep).toBeDisabled();
  expect(screen.getByText('Original preserved')).toBeInTheDocument();
  expect(screen.queryByRole('textbox', {name: 'Note'})).not.toBeInTheDocument();
  const sentence = container.ownerDocument.querySelector('[data-sentence-id="s1"]')!;
  fireEvent.pointerDown(sentence);
  const native = document.createRange(); native.setStart(sentence.firstChild!, 0); native.setEnd(sentence.firstChild!, 2);
  document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(native);
  fireEvent(document, new Event('selectionchange'));
  fireEvent.pointerDown(keep); fireEvent.click(keep);
  await waitFor(() => expect(mocks.choose).toHaveBeenCalled());
  expect(mocks.choose.mock.calls[0][2]).toMatchObject({kind: 'reanchorNote', baseVersion: 3, documentRevision: 2, payload: {noteId: 'note', sentenceIds: ['s1'], ranges: [{sentenceId: 's1', start: 0, end: 2}]}});
});

it('does not lose an unsaved action on revision update and confirms its original ID before manual recovery', async () => {
  mocks.read.mockResolvedValue(null);
  const current = {...value, document: {...value.document, revision: 2}};
  api.current.mockResolvedValue(current); api.privateState.mockResolvedValue({state: cloud});
  const pending = {mutationId: 'original', createdAt: new Date().toISOString(), documentRevision: 1, kind: 'createNote' as const, payload: {noteId: 'note-original', sentenceIds: ['s0'], text: 'Keep my private draft'}};
  const onPendingChange = vi.fn();
  api.mutate.mockImplementation(async (_selector, _value, mutations) => ({state: cloud, results: [{mutationId: mutations[0].mutationId, status: mutations[0].mutationId === 'original' ? 'revision_changed' : 'applied', revision: 2}]}));
  render(<RecoveryHarness {...props} pendingMutation={pending} onPendingChange={onPendingChange}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Confirm and retry'}));
  expect(api.mutate.mock.calls[0][2][0]).toEqual(pending);
  expect(await screen.findByRole('textbox', {name: 'Note'})).toHaveValue('Keep my private draft');
  expect(screen.queryByRole('button', {name: 'Apply and synchronize'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Keep local'}));
  await screen.findByRole('button', {name: 'Apply and synchronize'});
  expect(api.mutate.mock.calls[1][2][0].mutationId).not.toBe('original');
  expect(api.mutate.mock.calls[1][2][0].payload.text).toBe(pending.payload.text);
  expect(onPendingChange).toHaveBeenLastCalledWith(null, expect.objectContaining({status: 'applied'}), expect.objectContaining({kind: 'createNote'}));
});
it('shows local and cloud note text and records an explicit cloud choice without discarding on cancel', async () => {
  const mutation = {mutationId: 'old', documentRevision: 1, createdAt: '', kind: 'editNote', baseVersion: 1, payload: {noteId: 'note', text: 'Local text'}};
  mocks.prepare.mockResolvedValue({value, state: {...cloud, notes: [{id: 'note', text: 'Cloud text', version: 2, sentenceIds: ['s0'], deleted: false}]}, queue: [{mutation, sent: true, result: {status: 'note_conflict'}}], mutations: [], recovery: [{mutationId: 'old', reason: 'note_conflict'}], previousRevision: 1});
  render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  expect(await screen.findByDisplayValue('Local text')).toBeInTheDocument();
  expect(screen.getByText('Cloud text')).toBeInTheDocument();
  expect(screen.queryByRole('button', {name: 'Apply and synchronize'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', {name: 'Keep cloud'}));
  await waitFor(() => expect(mocks.choose).toHaveBeenCalledWith(props.selector, 'old', null, 1, expect.any(Array)));
});
it('keeps the authorized original quote visible when its sentence was removed', async () => {
  const mutation = {mutationId: 'removed', documentRevision: 1, createdAt: '', kind: 'createNote', payload: {noteId: 'note', sentenceIds: ['s0'], text: 'My draft'}};
  const current = {...value, document: {...value.document, content: {...value.document.content, components: []}, revision: 2}};
  mocks.prepare.mockResolvedValue({value: current, state: cloud, queue: [{mutation, sent: true}], mutations: [], recovery: [{mutationId: 'removed', reason: 'removed_anchor'}], previousRevision: 1});
  render(<RecoveryHarness {...props}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  expect(await screen.findByText('內容0。')).toBeInTheDocument();
  expect(screen.getByDisplayValue('My draft')).toBeInTheDocument();
});
it('resolves a cloud color conflict without replacing a pending private note', async () => {
  mocks.read.mockResolvedValue(null);
  api.current.mockResolvedValue({...value, document: {...value.document, revision: 2}});
  const conflict = {id: 'color-conflict', sources: [{sentenceId: 's0', color: 'red', quote: 'Original quote'}]};
  let resolved = false;
  api.privateState.mockImplementation(async () => ({state: {...cloud, conflicts: resolved ? [] : [conflict]}}));
  const pending = {mutationId: 'pending-note', createdAt: new Date().toISOString(), documentRevision: 1, kind: 'createNote' as const, payload: {noteId: 'note-a', sentenceIds: ['s0'], text: 'Keep this note'}};
  const onPendingChange = vi.fn();
  api.mutate.mockImplementation(async (_selector, _value, mutations) => {
    const mutation = mutations[0];
    if (mutation.kind === 'resolveHighlightMigrationConflict') resolved = true;
    return {state: cloud, results: [{mutationId: mutation.mutationId, status: resolved ? 'applied' : 'revision_changed', revision: 2}]};
  });
  render(<RecoveryHarness {...props} pendingMutation={pending} onPendingChange={onPendingChange}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Confirm and retry'}));
  fireEvent.click(await screen.findByRole('button', {name: props.messages.yellowHighlight}));
  expect(await screen.findByDisplayValue('Keep this note')).toBeInTheDocument();
  expect(onPendingChange).not.toHaveBeenCalled();
  expect(api.mutate.mock.calls[0][2][0]).toEqual(pending);
  expect(api.mutate.mock.calls[1][2][0].kind).toBe('resolveHighlightMigrationConflict');
});
it('shows exact partial conflict snippets and confirms replacement of the full target', async () => {
  const confirm = vi.fn().mockResolvedValue(false);
  const conflict = {id: 'partial-conflict', sentenceIds: ['s0'], sources: [{sentenceId: 'old', color: 'red', quote: 'ABCDE', segments: [{start: 1, end: 3, color: 'blue'}]}]};
  mocks.prepare.mockResolvedValue({value, state: {...cloud, conflicts: [conflict]}, queue: [], mutations: [], recovery: [], previousRevision: 1});
  render(<RecoveryHarness {...props} onConfirm={confirm}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  expect(await screen.findByText('BC')).toHaveAttribute('data-color', 'blue');
  expect(screen.getByText('內容0。')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(props.messages.syncSyncing)).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', {name: props.messages.yellowHighlight}));
  expect(confirm).toHaveBeenCalled(); expect(mocks.choose).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', {name: props.messages.yellowHighlight})).toBeEnabled());
  confirm.mockResolvedValue(true);
  fireEvent.click(screen.getByRole('button', {name: props.messages.yellowHighlight}));
  await waitFor(() => expect(mocks.choose).toHaveBeenCalled());

});

it('publishes the final replayed state before updating the reader value', async () => {
  const final = {...cloud, progress: {pageId: 'p2', recordedAt: '', updatedAt: ''}};
  mocks.finish.mockResolvedValueOnce({value, state: final});
  const onState = vi.fn();
  render(<RecoveryHarness {...props} onState={onState}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Apply and synchronize'}));
  await waitFor(() => expect(props.onUpdated).toHaveBeenCalledWith(value));
  expect(onState).toHaveBeenLastCalledWith(final);
  expect(onState.mock.invocationCallOrder.at(-1)).toBeLessThan(props.onUpdated.mock.invocationCallOrder.at(-1)!);
});
it('does not republish an old direct prepared snapshot on Apply', async () => {
  mocks.read.mockResolvedValueOnce(null); api.current.mockResolvedValueOnce(value); api.privateState.mockResolvedValueOnce({state: cloud});
  const onState = vi.fn();
  render(<RecoveryHarness {...props} onState={onState}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  const apply = await screen.findByRole('button', {name: 'Apply and synchronize'});
  expect(onState).toHaveBeenCalledOnce();
  fireEvent.click(apply);
  await waitFor(() => expect(props.onUpdated).toHaveBeenCalledWith(value));
  expect(onState).toHaveBeenCalledOnce();
  expect(mocks.finish).not.toHaveBeenCalled();
});

it.each(['unmount', 'suspended', 'account'] as const)('rejects delayed partial-color confirmation after %s drift', async drift => {
  let finish!: (accepted: boolean) => void;
  const onConfirm = vi.fn(() => new Promise<boolean>(resolve => {finish = resolve;}));
  const conflict = {id: 'partial', sentenceIds: ['s0'], sources: [{sentenceId: 'old', color: 'red', quote: 'ABCDE', segments: [{start: 1, end: 3, color: 'blue'}]}]};
  mocks.prepare.mockResolvedValue({value, state: {...cloud, conflicts: [conflict]}, queue: [], mutations: [], recovery: [], previousRevision: 1});
  const view = render(<RecoveryHarness {...props} onConfirm={onConfirm}/>);
  fireEvent.click(screen.getByRole('button', {name: props.messages.reviewSync}));
  await screen.findByText('BC');
  await waitFor(() => expect(screen.getByRole('button', {name: props.messages.yellowHighlight})).toBeEnabled());
  fireEvent.click(screen.getByRole('button', {name: props.messages.yellowHighlight}));
  fireEvent.click(screen.getByRole('button', {name: props.messages.yellowHighlight})); expect(onConfirm).toHaveBeenCalledOnce();
  if (drift === 'unmount') view.unmount();
  else view.rerender(<RecoveryHarness {...props} onConfirm={onConfirm} suspended={drift === 'suspended'} selector={drift === 'account' ? {...props.selector, accountId: 'account-b'} : props.selector}/>);
  await act(async () => finish(true)); expect(mocks.choose).not.toHaveBeenCalled();
});

it('routes unknown bookmark retries through the supplied private executor rather than direct recovery API writes',async()=>{
 mocks.read.mockResolvedValue(null);const mutation={mutationId:'unknown-bookmark',kind:'renameBookmark' as const,documentRevision:1,createdAt:new Date().toISOString(),baseVersion:1,payload:{bookmarkId:'bookmark-a',name:'Retained name'}};
 api.current.mockResolvedValue(value);api.privateState.mockResolvedValue({state:{...cloud,appliedRevision:1,currentRevision:1,bookmarks:[]}});const onBookmarkRetry=vi.fn().mockResolvedValue({mutationId:mutation.mutationId,status:'applied',revision:1});
 render(<RecoveryHarness {...props} pendingMutation={mutation} onBookmarkRetry={onBookmarkRetry}/>);fireEvent.click(screen.getByRole('button',{name:props.messages.reviewSync}));const retry=await screen.findByRole('button',{name:props.messages.confirmRetry});await waitFor(()=>expect(retry).toBeEnabled());fireEvent.click(retry);await waitFor(()=>expect(onBookmarkRetry).toHaveBeenCalledOnce());expect(api.mutate).not.toHaveBeenCalled();
});


it('lets the shared shell close idle inline Recovery while preserving its decisions', async () => {
  mocks.prepare.mockResolvedValue({value, state: cloud, queue: [], mutations: [], recovery: [], previousRevision: 1});
  const closeRef = {current: null as (() => boolean) | null};
  const onOpenChange = vi.fn();
  render(<RecoveryHarness {...props} inline closeRef={closeRef} onOpenChange={onOpenChange}/>);
  fireEvent.click(screen.getByRole('button', {name: 'Review synchronization'}));
  await waitFor(() => expect(screen.queryByText(props.messages.syncSyncing)).not.toBeInTheDocument());
  act(() => {expect(closeRef.current?.()).toBe(true);});
  expect(onOpenChange).toHaveBeenLastCalledWith(false);
  expect(mocks.choose).not.toHaveBeenCalled();
});
it('lets readers update with unresolved originals retained instead of requiring every item first',async()=>{
 const mutation={mutationId:'retained',documentRevision:1,createdAt:'',kind:'createNote',payload:{noteId:'note',sentenceIds:['s0'],text:'Offline note'}};
 mocks.prepare.mockResolvedValue({value,state:cloud,queue:[{mutation,sent:false,sourceQuote:'Old original'}],mutations:[],recovery:[{mutationId:'retained',reason:'removed_anchor'}],previousRevision:1});
 render(<RecoveryHarness {...props}/>);fireEvent.click(screen.getByRole('button',{name:props.messages.reviewSync}));
 expect(await screen.findByText('Old original')).toBeVisible();
 const filter = screen.getByRole('searchbox', {name: props.messages.search});
 const option = screen.getAllByRole('checkbox', {checked: false})[0];
 const label = option.closest('label')!.textContent!;
 fireEvent.click(option);
 fireEvent.change(filter, {target: {value: 'no matching anchor'}});
 expect(screen.queryByLabelText(label)).toBeNull();
 fireEvent.click(screen.getByRole('button', {name: props.messages.clearSearch}));
 expect(filter).toHaveFocus();
 expect(screen.getByLabelText(label)).toBeChecked();
 fireEvent.click(await screen.findByRole('button',{name:props.messages.updateRetainContext}));
 await waitFor(()=>expect(mocks.finish).toHaveBeenCalledWith(api,props.selector,expect.anything(),1,expect.any(AbortSignal),undefined,undefined,true));
 expect(props.onUpdated).toHaveBeenCalled();expect(mocks.choose).not.toHaveBeenCalled();
});
