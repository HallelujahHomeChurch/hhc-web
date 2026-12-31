import {StrictMode} from 'react';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {createRegistrationWindowsClient, RegistrationStayResult} from '@hallelujahhomechurch/operations-client';
import {getMessages} from '@/i18n/messages';
import {sameStay, stayRequest, StayFields, StayInvitationDraft, StayRecord, useStaySelection} from './Stay';

const eventId = crypto.randomUUID();
const entryId = crypto.randomUUID();
const groupId = crypto.randomUUID();
const previewRevision = crypto.randomUUID();
const code = 'ABCDEFGHIJKLMN23';
const newCode = 'ABCDEFGHIJKLMN24';
const labels = getMessages('zh-Hant').registrations;
const family = {members: [], suggestFamily: false, familyLocked: false};
const current: RegistrationStayResult = {
  revision: crypto.randomUUID(), choice: 'friends', locked: false, people: 0, groupId, code,
};
const action = (text: string) => screen.getByRole('button', {name: text});
const click = (text: string) => fireEvent.click(action(text));

function setup(state = current) {
  const stay = vi.fn(async ({stay}) => {
    if (stay.action === 'family') return family;
    if (stay.action === 'status') return state;
    if (stay.action === 'preview') return {groupId, previewRevision, people: 1};
    if (stay.action === 'change') return {...current, revision: crypto.randomUUID()};
    return {...current, revision: crypto.randomUUID(), code: stay.action === 'invite' ? newCode : undefined};
  });
  const api = {stay} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const props = {api, labels, eventId, multiple: false, household: [], onStatus: vi.fn(),
    refresh: vi.fn(), blocked: false};
  const entryVersion = crypto.randomUUID();
  const element = () => (
    <StrictMode>
      <StayRecord locale="zh-Hant"
        {...props}
        receipt={{entryId, entryVersion, state: 'confirmed', mode: 'live', submittedAt: '2026-12-20'}}
      />
    </StrictMode>
  );
  const view = () => render(element());
  const initial = view();
  return {stay, view, initial, reload: () => initial.rerender(element())};
}

afterEach(() => vi.unstubAllGlobals());

it('shows the roommate group size without exposing a group ID or implying room approval', async () => {
  setup({...current, people: 1});
  expect(await screen.findByText('同房組目前有 1 人')).toBeVisible();
  expect(screen.queryByText(new RegExp(groupId.slice(0, 8)))).toBeNull();
  expect(screen.queryByText(/已核准 1 人/)).toBeNull();
  expect(screen.getByText(code)).toBeVisible();
});

it('reads the existing code after remount and copies code and URL without rotating', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}});
  const {stay, view, initial} = setup();
  expect(await screen.findByText(code)).toBeVisible();
  initial.unmount();
  view();
  expect(await screen.findByText(code)).toBeVisible();
  click('複製邀請連結');
  expect(writeText).toHaveBeenCalledWith(location.origin + location.pathname + '#event-' + eventId + '/' + code);
  click('複製邀請碼');
  expect(writeText).toHaveBeenCalledWith(code);
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
  expect(JSON.stringify(localStorage)).not.toContain(code);
  expect(JSON.stringify(sessionStorage)).not.toContain(code);
});

it('makes replacing and withdrawing an invitation explicit and updates what can be shared', async () => {
  const {stay} = setup();
  await screen.findByText(code);
  click('產生新邀請碼');
  click('返回');
  click('產生新邀請碼');
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
  click('確認產生新邀請碼');
  await screen.findByText(newCode);
  expect(screen.queryByText(code)).toBeNull();
  click('撤回我的邀請碼');
  expect(stay.mock.calls.at(-1)![0].stay.action).toBe('invite');
  click('確認撤回邀請碼');
  await waitFor(() => expect(screen.queryByText(newCode)).toBeNull());
  expect(screen.queryByText('複製邀請連結')).toBeNull();
  expect(stay.mock.calls.filter(([q]) => q.stay.action !== 'status')).toHaveLength(2);
});

it('keeps an older, unreadable invite valid until its owner confirms replacement', async () => {
  const old = {...current, code: undefined, inviteUnavailable: true};
  const {stay} = setup(old);
  await screen.findByText(/原邀請碼無法顯示/);
  expect(screen.queryByText('複製邀請碼')).toBeNull();
  click('產生新邀請碼');
  expect(action('確認產生新邀請碼')).toBeVisible();
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
});

it.each([{locked: true}, {familyLocked: true}, {awaitingHost: true}])('hides invitation when unavailable %j', async (flags) => {
  setup({...current, ...flags});
  await screen.findByText('住宿安排');
  expect(screen.queryByText(code)).toBeNull();
  expect(screen.queryByText('複製邀請連結')).toBeNull();
  expect(screen.queryByText('產生新邀請碼')).toBeNull();
});

it('creates a group from the same receipt and uses its returned code', async () => {
  const {stay} = setup({...current, choice: 'office', code: undefined, groupId: undefined});
  fireEvent.click(await screen.findByText('邀請同住人'));
  expect(await screen.findByLabelText('我來邀請')).toBeChecked();
  await waitFor(() => expect(action('送出住宿申請')).toBeEnabled());
  click('送出住宿申請');
  await screen.findByText(code);
  expect(stay.mock.calls.at(-1)![0]).toEqual({
    entryId, eventId, stay: {action: 'change', create: true, choice: 'friends', revision: current.revision},
  });
});

it('times out a stalled room change and status lookup without replaying the change', async () => {
  const {stay} = setup({...current, choice:'office', groupId:undefined, code:undefined});
  fireEvent.click(await screen.findByText(labels.party.inviteRoommate));
  await waitFor(() => expect(action(labels.party.requestStay)).toBeEnabled());
  stay.mockImplementationOnce(() => new Promise(() => {})).mockImplementationOnce(() => new Promise(() => {}));
  vi.useFakeTimers();
  try {
    click(labels.party.requestStay);
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(screen.getByText(labels.saveUnconfirmed)).toBeVisible();
    expect(action(labels.retry)).toBeEnabled();
    expect(stay.mock.calls.filter(([q]) => q.stay.action === 'change')).toHaveLength(1);
  } finally { vi.useRealTimers(); }
});

it('recovers a lost group creation from its pending marker without submitting again', async () => {
  const {stay}=setup({...current,choice:'office',groupId:undefined,code:undefined});
  fireEvent.click(await screen.findByText(labels.party.inviteRoommate));
  await waitFor(()=>expect(action(labels.party.requestStay)).toBeEnabled());
  const pending = {choice:'friends' as const, groupId, create:true};
  stay.mockRejectedValueOnce(new Error('lost response')).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({...current, revision: crypto.randomUUID(), pending});
  click(labels.party.requestStay);
  await waitFor(()=>expect(stay.mock.calls.at(-1)![0].stay.action).toBe('status'));
  click(labels.retry);
  expect(await screen.findByText(labels.originalEntry)).toBeVisible();
  expect(stay.mock.calls.filter(([q])=>q.stay.action==='change')).toHaveLength(1);
});

it('shows an expired invitation separately and prompts for a replacement', async () => {
  const expired = {...current, code: undefined, awaitingHost: true, invitationInvalid: true};
  setup(expired);
  fireEvent.click(await screen.findByText('輸入邀請碼'));
  expect(await screen.findByLabelText('同房邀請碼')).toHaveValue('');
  expect(screen.queryByText(labels.party.awaitingHost)).toBeNull();
});

it('shows the current arrangement and a separate warning for invalidated pending requests', async () => {
  const state = {...current, pending: {choice: 'friends' as const, groupId: crypto.randomUUID(), invitationInvalid: true}};
  setup(state);
  expect(await screen.findByText(labels.party.pendingInvalid)).toBeVisible();
  expect(screen.getByText(code)).toBeVisible();
  expect(screen.queryByText('輸入邀請碼')).toBeNull();
  expect(screen.queryByText('送出住宿申請')).toBeNull();
});

it('states that a pending group must be approved before sharing', async () => {
  const state = {...current, code: undefined, groupId: undefined, pending: {choice: 'friends' as const, groupId, create: true}};
  setup(state);
  expect(await screen.findByText(/安排生效後即可分享邀請碼/)).toBeVisible();
  expect(screen.queryByText('產生新邀請碼')).toBeNull();
  expect(screen.queryByText('複製邀請連結')).toBeNull();
});

it('shares a fragment-only invitation on supported devices and preserves manual copy on denial', async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  const writeText = vi.fn().mockRejectedValue(new Error());
  vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}, share});
  const {stay} = setup();
  await screen.findByText(code);
  click('分享邀請連結');
  expect(share).toHaveBeenCalledWith({
    title: labels.party.code, url: location.origin + location.pathname + '#event-' + eventId + '/' + code,
  });
  click('複製邀請碼');
  expect(await screen.findByText(labels.party.copyManually)).toBeVisible();
  expect(screen.getByText(code)).toBeVisible();
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
});

it('does not drop the current group when opening and closing the editor', async () => {
  const {stay} = setup();
  await screen.findByText(code);
  click('更正 · 住宿安排');
  expect(await screen.findByLabelText('稍後決定')).not.toBeChecked();
  expect(action('送出住宿申請')).toBeDisabled();
  fireEvent.click(screen.getByLabelText('稍後決定'));
  expect(screen.getByText(labels.party.moveWarning)).toBeVisible();
  await waitFor(() => expect(action('送出住宿申請')).toBeEnabled());
  const discard = vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  click('返回');
  expect(action('送出住宿申請')).toBeEnabled();
  expect(discard).toHaveBeenCalledWith(labels.party.discard);
  click('返回');
  discard.mockRestore();
  expect(await screen.findByText(code)).toBeVisible();
  expect(stay.mock.calls.every(([q]) => ['status', 'family'].includes(q.stay.action))).toBe(true);
});

it('refreshes a pending group after approval, preserves confirmation on identical data and observes rotation', async () => {
  const state = {...current, code: undefined, groupId: undefined, pending: {choice: 'friends' as const, groupId, create: true}};
  const {reload, stay} = setup(state);
  await screen.findByText(/安排生效後即可分享邀請碼/);
  stay.mockResolvedValue(current);
  reload();
  expect(await screen.findByText(code)).toBeVisible();
  click('產生新邀請碼');
  await act(async () => reload());
  expect(action('確認產生新邀請碼')).toBeVisible();
  stay.mockResolvedValue({...current, code: newCode, revision: crypto.randomUUID()});
  reload();
  expect(await screen.findByText(newCode)).toBeVisible();
  expect(screen.queryByText(code)).toBeNull();
  expect(screen.queryByText('確認產生新邀請碼')).toBeNull();
  expect(stay.mock.calls.every(([q]) => q.stay.action === 'status')).toBe(true);
});

it('ignores late directory refreshes during rotation and preserves the result of the write', async () => {
  const {reload, stay} = setup();
  await screen.findByText(code);
  let release!: () => void;
  stay.mockImplementationOnce(() => new Promise(resolve => {release = () => resolve(current)}));
  reload();
  click('產生新邀請碼');
  click('確認產生新邀請碼');
  await screen.findByText(newCode);
  await act(async () => release());
  expect(screen.getByText(newCode)).toBeVisible();
  expect(screen.queryByText(code)).toBeNull();
});

it('preserves input and defers status refresh during manual edits', async () => {
  const {reload, stay} = setup({...current, choice: 'office', code: undefined, groupId: undefined});
  fireEvent.click(await screen.findByText('輸入邀請碼'));
  const input = await screen.findByLabelText('同房邀請碼');
  fireEvent.change(input, {target: {value: 'ABCDEFG'}});
  expect(input).not.toHaveAttribute('aria-invalid', 'true');
  fireEvent.blur(input);
  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(input).toHaveAccessibleDescription(labels.validation.code);
  const count = stay.mock.calls.length;
  await act(async () => reload());
  expect(input).toHaveValue('ABCDEFG');
  fireEvent.change(input, {target:{value:newCode}});
  expect(input).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByText(labels.validation.code)).toBeNull();
  expect(stay).toHaveBeenCalledTimes(count);
});

it.each(['create', 'invitationInvalid'])('retains pending %s after code replacement and withdrawal', async (flag) => {
  const pending = {choice: 'friends' as const, groupId: crypto.randomUUID()};
  const {stay} = setup({...current, pending: {...pending, [flag]: true}});
  await screen.findByText(code);
  const hint = flag === 'create' ? /安排生效後即可分享邀請碼/ : labels.party.pendingInvalid;
  expect(screen.getByText(hint)).toBeVisible();
  stay.mockResolvedValueOnce({...current, pending, revision: crypto.randomUUID(), code: newCode});
  click('產生新邀請碼');
  click('確認產生新邀請碼');
  await screen.findByText(newCode);
  expect(screen.getByText(hint)).toBeVisible();
  stay.mockResolvedValueOnce({...current, pending, revision: crypto.randomUUID(), code: undefined});
  click('撤回我的邀請碼');
  click('確認撤回邀請碼');
  await screen.findByText(labels.party.revoked);
  expect(screen.getByText(hint)).toBeVisible();
});

it('keeps the active request alive while the registration list is refreshed', async () => {
  const {reload, stay} = setup();
  await screen.findByText(code);
  let finish!: () => void;
  stay.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({...current, revision: crypto.randomUUID(), code: newCode});
  }));
  click('產生新邀請碼');
  click('確認產生新邀請碼');
  const count = stay.mock.calls.length;
  await act(async () => reload());
  expect(stay).toHaveBeenCalledTimes(count);
  await act(async () => finish());
  expect(screen.getByText(newCode)).toBeVisible();
});

it('checks for a new code immediately on leaving the editor without showing the old code', async () => {
  const {stay, reload} = setup();
  await screen.findByText(code);
  click('更正 · 住宿安排');
  await screen.findByLabelText('稍後決定');
  stay.mockResolvedValue({...current, revision: crypto.randomUUID(), code: newCode});
  await act(async () => reload());
  click('返回');
  expect(screen.queryByText(code)).toBeNull();
  expect(await screen.findByText(newCode)).toBeVisible();
  expect(stay.mock.calls.at(-1)![0].stay.action).toBe('status');
});

it('clears withdrawal feedback when another device issues a new invitation', async () => {
  const {stay, reload} = setup();
  await screen.findByText(code);
  click('撤回我的邀請碼');
  click('確認撤回邀請碼');
  await screen.findByText(labels.party.revoked);
  stay.mockResolvedValue({...current, revision: crypto.randomUUID(), code: newCode});
  reload();
  await screen.findByText(newCode);
  expect(screen.queryByText(labels.party.revoked)).toBeNull();
});

it('opens a scoped stay editor and backs out without changing the booking',async()=>{
  const {stay}=setup(current);
  fireEvent.click(await screen.findByRole('button',{name:'更正 · 住宿安排'}));
  fireEvent.click(screen.getByText('返回'));
  await waitFor(() => expect(screen.getByRole('button',{name:'更正 · 住宿安排'})).toHaveFocus());
  expect(stay.mock.calls.every(([q])=>['status','family'].includes(q.stay.action))).toBe(true);
});

it.each(['multiple','sole','lost response','other person','already joined','awaiting host'])('binds an invitation preview to one eligible adult (%s)', async mode=>{
  const sole=mode==='sole';
  const person=vi.fn().mockResolvedValue({});
  const stay=vi.fn(async({stay})=>stay.action==='preview'?{groupId,people:1,previewRevision}:sole?{...current,groupId:undefined,code:undefined}:current);
  const query=vi.fn(), refresh=vi.fn();
  const api={stay,person,query} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const people=['甲','乙','孩子'].map((name,i)=>({
    name,subjectId:crypto.randomUUID(),position:i+1,revision:crypto.randomUUID(),state:'active',
    requiresCare:i===2,stay:(mode==='already joined'||mode==='awaiting host') && i===1
      ? {choice:'friends',groupId,effective:mode==='already joined',awaitingHost:mode==='awaiting host',canInvite:true}
      : {choice:'office',canInvite:i!==2&&(!sole||i===1)},
  })) as unknown as (import('./participantChanges').Person & {name:string})[];
  const {StayInvitationDraft}=await import('./Stay');
  render(<StayInvitationDraft value={newCode}>
    <StayRecord locale="zh-Hant" {...{api,eventId,labels,people}} integrated multiple household={[]}
      onStatus={vi.fn()} refresh={refresh} blocked={false}
      receipt={{entryId,entryVersion:crypto.randomUUID(),state:'confirmed',mode:'live',submittedAt:'2026-12-20'}}/>
  </StayInvitationDraft>);
  if(sole){
    expect(await screen.findByLabelText(labels.party.code)).toHaveValue(newCode);
    expect(screen.queryByRole('radio',{name:/2 · 乙/})).toBeNull();
  }else{
    const first=await screen.findByRole('radio',{name:/甲.*孩子/});
    expect(screen.queryByLabelText(labels.party.code)).toBeNull();
    fireEvent.click(first);
    click(labels.party.join);
    await waitFor(()=>expect(action(labels.party.requestStay)).toBeEnabled());
    fireEvent.click(screen.getByRole('radio',{name:/2 · 乙/}));
  }
  expect(action(labels.party.requestStay)).toBeDisabled();
  click(labels.party.join);
  if(mode==='already joined'||mode==='awaiting host'){
    expect(await screen.findByText(mode==='already joined'?labels.party.alreadyJoined:labels.party.awaitingHost)).toBeVisible();
    expect(screen.queryByText(new RegExp(labels.party.requestHint))).toBeNull();
    expect(action(labels.party.requestStay)).toBeDisabled();
    click(labels.party.requestStay);
    expect(person).not.toHaveBeenCalled();
    expect(stay.mock.calls.every(([q])=>['status','preview'].includes(q.stay.action))).toBe(true);
    return;
  }
  await waitFor(()=>expect(action(labels.party.requestStay)).toBeEnabled());
  expect(screen.queryByLabelText(labels.party.office)).toBeNull();
  expect(screen.queryByLabelText(labels.party.friends)).toBeNull();
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(true);
  try{click(labels.party.back);}finally{confirm.mockRestore();}
  const resume=await screen.findByRole('button',{name:labels.party.edit+' · '+labels.party.stay});
  expect(screen.queryByText(labels.party.inviteRoommate)).toBeNull();
  expect(screen.queryByText(labels.party.enterCode)).toBeNull();
  expect(screen.queryByText(code)).toBeNull();
  fireEvent.click(resume);
  expect(screen.getByLabelText(labels.party.code)).toHaveValue(newCode);
  if(!sole)expect(screen.getByRole('radio',{name:/2 · 乙/})).toBeChecked();
  expect(action(labels.party.requestStay)).toBeDisabled();
  click(labels.party.join);
  await waitFor(()=>expect(action(labels.party.requestStay)).toBeEnabled());
  expect(person).not.toHaveBeenCalled();
  if(mode==='lost response'||mode==='other person'){
    person.mockRejectedValueOnce(new Error('lost response'));
    const changed = mode==='other person'?0:1;
    const participants=people.map((p,i)=>i===changed?{...p,revision:crypto.randomUUID(),pendingStay:{choice:'friends',groupId}}:p);
    query.mockResolvedValue({rows:[{eventId,receipt:{entryId},participants}]});
  }
  click(labels.party.requestStay);
  await waitFor(()=>expect(person).toHaveBeenCalledWith({eventId,entryId,person:{
    action:'stay',choice:'friends',subjectId:people[1].subjectId,revision:people[1].revision,code:newCode,previewRevision,
  }},expect.any(AbortSignal)));
  expect(stay.mock.calls.every(([q])=>['status','preview'].includes(q.stay.action))).toBe(true);
  if(mode==='lost response'||mode==='other person'){
    expect(await screen.findByText(mode==='lost response'?labels.originalEntry:labels.saveNotSent)).toBeVisible();
    expect(query).toHaveBeenCalledOnce();
    expect(person).toHaveBeenCalledOnce();
  }
  expect(refresh).toHaveBeenCalledWith(mode==='other person' ? undefined : {entryId,subjectId:people[1].subjectId,groupId});
});

it('requires an explicit office fallback after a family suggestion failure',async()=>{
  const {stay}=setup();
  await screen.findByText(code);
  const change=action('更正 · 住宿安排');
  stay.mockRejectedValueOnce(new Error());
  fireEvent.click(change);
  await screen.findByText(labels.party.familyUnavailable);
  expect(screen.getByLabelText(labels.party.family)).toBeDisabled();
  const office=screen.getByLabelText(labels.party.office);
  expect(office).not.toBeChecked();
  fireEvent.click(office);
  expect(office).toBeChecked();
  expect(action('送出住宿申請')).toBeEnabled();
});

it('excludes joined adults from a follow-up and blocks a changed invitation even after preview', async () => {
  const stay = vi.fn(async ({stay}) => stay.action === 'preview'
    ? {groupId: crypto.randomUUID(), people: 1, previewRevision} : current);
  const person = vi.fn();
  const api = {stay, person} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const people = [1, 2, 3, 4].map(position => ({
    position, name: '成人' + position, subjectId: crypto.randomUUID(), revision: crypto.randomUUID(),
    firstTime: false, choice: 'independent' as const, state: 'active' as const,
    stay: {choice: 'friends' as const, canInvite: true, groupId: position === 2 ? groupId : crypto.randomUUID()},
  }));
  render(
    <StayInvitationDraft value={code}>
      <StayRecord api={api} labels={labels} locale="zh-Hant" eventId={eventId} multiple
        people={people} household={[]} onStatus={vi.fn()} refresh={vi.fn()} blocked={false}
        previousJoin={{entryId, subjectId: people[0].subjectId, groupId}}
        receipt={{entryId, entryVersion: crypto.randomUUID(), state: 'confirmed', mode: 'live', submittedAt: '2026-12-20'}}/>
    </StayInvitationDraft>,
  );
  const choices = await screen.findAllByRole('radio');
  expect(choices).toHaveLength(2);
  expect(choices[0]).toHaveAccessibleName(/3 · 成人3/);
  expect(choices[1]).toHaveAccessibleName(/4 · 成人4/);
  fireEvent.click(choices[0]);
  expect(action(labels.party.requestStay)).toBeDisabled();
  click(labels.party.join);
  expect(await screen.findByText(labels.stayInviteChanged)).toBeVisible();
  expect(action(labels.party.requestStay)).toBeDisabled();
  expect(person).not.toHaveBeenCalled();
});

it('keeps a single family retry by the prefilled code and still requires preview after recovery', async () => {
  const stay = vi.fn().mockRejectedValueOnce(Error()).mockResolvedValueOnce(family)
    .mockResolvedValueOnce({groupId, people: 2, previewRevision});
  const api = {stay} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  function Fields() {
    const selection = useStaySelection(api, eventId, true, [], 0);
    return <StayFields api={api} eventId={eventId} labels={labels} names={[]} familyUI={selection.familyUI}
      value={selection.stay} change={selection.changeStay} />;
  }
  render(<StayInvitationDraft.Provider value={code}><Fields /></StayInvitationDraft.Provider>);
  const input = screen.getByRole('textbox', {name: labels.party.code});
  await screen.findByText(labels.party.familyUnavailable);
  expect(input).toHaveValue(code);
  expect(input).toHaveAccessibleDescription(new RegExp(labels.party.familyUnavailable));
  expect(action(labels.party.join)).toBeDisabled();
  expect(screen.queryByText(labels.party.joinFirst)).toBeNull();
  fireEvent.change(input, {target: {value: newCode}});
  click(labels.retry);
  await waitFor(() => expect(action(labels.party.join)).toBeEnabled());
  expect(input).toHaveValue(newCode);
  expect(screen.getByText(labels.party.joinFirst)).toBeVisible();
  expect(stay.mock.calls.map(([q]) => q.stay.action)).toEqual(['family', 'family']);
  click(labels.party.join);
  expect(await screen.findByText(labels.party.joinHint)).toBeVisible();
  expect(stay.mock.calls.at(-1)?.[0].stay).toEqual({action: 'preview', code: newCode});
});

it('requires the exact approved preview revision before joining a room',()=>{
  const reviewed = {choice:'friends' as const, code, checked:true, previewGroupId:groupId};
  expect(()=>stayRequest(reviewed)).toThrow();
  expect(stayRequest({...reviewed,previewRevision})).toEqual({choice:'friends',code,previewRevision});
  expect(()=>stayRequest({...reviewed,previewRevision:'invalid'})).toThrow();
});

it('identifies a host wait separately from office review and leaves the effective arrangement visible',async()=>{
  const pending = {choice:'friends' as const,waitReason:'host' as const};
  setup({...current,choice:'office',code:undefined,groupId:undefined,pending});
  expect(await screen.findByText(/待同房發起人報名核准/)).toBeVisible();
  expect(screen.queryByText(/住宿變更待審/)).toBeNull();
  expect(screen.getByText(labels.party.office)).toBeVisible();
});

it.each(['organizer','inherited','solo','blocked','agent'])('keeps a family invitation inert until the applicant chooses it (%s)',async mode=>{
  const child=mode!=='solo' && mode!=='agent';
  const status={...current,choice:'family',groupId:crypto.randomUUID(),code:undefined,people:3,
    familyLocked:mode!=='organizer',canLeaveFamily:mode!=='blocked'};
  const person=vi.fn(), refresh=vi.fn();
  const stay=vi.fn(async({stay})=>{
    if(stay.action==='family')return {...family,familyLocked:status.familyLocked,canLeaveFamily:status.canLeaveFamily};
    if(stay.action==='preview')return {groupId,people:1,previewRevision};
    if(stay.action==='change')return {...current,revision:crypto.randomUUID()};
    return status;
  });
  const api={stay,person} as unknown as ReturnType<typeof createRegistrationWindowsClient>['me'];
  const people=(child?['會員甲','孩子乙']:['會員甲']).map((name,i)=>({
    name,subjectId:crypto.randomUUID(),position:i+1,state:'active',revision:crypto.randomUUID(),
    ...(mode==='agent' && {agentVersion:crypto.randomUUID()}),
    requiresCare:i!==0,familyLocked:status.familyLocked,stay:{choice:'family',groupId:status.groupId,effective:true},
  })) as unknown as (import('./participantChanges').Person & {name:string})[];
  render(<StayInvitationDraft value={newCode}>
    <StayRecord locale="zh-Hant" {...{api,eventId,labels,people}} integrated multiple={child}
      household={people.slice(1).map(p=>({...p,required:true}))} onStatus={vi.fn()} refresh={refresh} blocked={false}
      receipt={{entryId,entryVersion:crypto.randomUUID(),state:'confirmed',mode:'live',submittedAt:'2026-12-20'}}/>
  </StayInvitationDraft>);
  if(mode==='blocked'||mode==='agent'){
    expect(await screen.findByText(labels.party.familyLocked)).toBeVisible();
    expect(screen.queryByRole('button',{name:/改用此邀請/})).toBeNull();
    expect(screen.queryByLabelText(labels.party.code)).toBeNull();
    return;
  }
  const choose=await screen.findByRole('button',{name:child?/本人與需照顧的孩子改用此邀請/:/本人改用此邀請/});
  expect(stay.mock.calls.every(([q])=>['status','family'].includes(q.stay.action))).toBe(true);
  expect(screen.queryByLabelText(labels.party.code)).toBeNull();
  fireEvent.click(choose);
  expect(await screen.findByLabelText(labels.party.code)).toHaveValue(newCode);
  expect(screen.getByText(labels.room.leave)).toBeVisible();
  await waitFor(()=>expect(action(labels.party.join)).toBeEnabled());
  click(labels.party.join);
  await waitFor(()=>expect(action(labels.party.requestStay)).toBeEnabled());
  click(labels.party.requestStay);
  await waitFor(()=>expect(stay.mock.calls.filter(([q])=>q.stay.action==='change').map(([q])=>q.stay))
    .toEqual([{action:'change',revision:status.revision,choice:'friends',leaveFamily:true,code:newCode,previewRevision}]));
  expect(person).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalledWith(undefined,true);
});

it('requires the selected group for a personal return to family',()=>{
  const request = {choice:'family' as const,previewGroupId:groupId};
  expect(sameStay(request,{choice:'family',groupId:crypto.randomUUID()})).toBe(false);
  expect(sameStay(request,{choice:'family',groupId})).toBe(true);
});
