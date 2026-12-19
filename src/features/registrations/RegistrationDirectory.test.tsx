import {fireEvent, render, screen} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {RegistrationDirectory} from './RegistrationDirectory';

const api = vi.hoisted(() => ({owner: 'a', query: vi.fn(), list: vi.fn(), auth: {}, client: vi.fn(), login: vi.fn()}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountAuth: () => ({status: api.owner === 'offline' ? 'unavailable' : api.owner ? 'authenticated' : 'anonymous'}),
  useAccountIdentity: () => api.owner,
  useAccountSignIn: () => api.login,
  useAccountAuthorization: () => api.auth
}));
vi.mock('@hallelujahhomechurch/operations-client', () => ({createRegistrationWindowsClient: api.client}));
vi.mock('./client', () => ({publicClient: () => api}));
const directory = () => <RegistrationDirectory locale="zh-Hant" labels={getMessages('zh-Hant').registrations}/>;
const row = {title: '年會', layout: [], eventId: crypto.randomUUID(), opensAt:'2098-01-01', closesAt:'2099-01-01', mode:'trial', phase:'scheduled'};

beforeEach(() => {
  history.replaceState(null, '', location.pathname);
  vi.clearAllMocks();
  api.owner = 'a';
  api.client.mockReturnValue({me: {query: api.query}});
  api.query.mockResolvedValue({rows:[row]});
});

it('limits guests to the public projection and sign-in', async () => {
  api.owner = '';
  api.list.mockResolvedValue({rows:[{visibleUntil:'2099-01-01', endsAt:'2099-01-02', layout:[{kind:'heading',text:'公開聚會'}]}]});
  render(directory());
  expect(await screen.findByText('公開聚會')).toBeVisible();
  expect(api.query).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('我的報名'));
  expect(api.login).toHaveBeenCalledOnce();
});

it('uses the same sign-up action for trial, filters receipts and clears rows when switching accounts', async () => {
  const {rerender} = render(directory());
  expect(await screen.findByText('報名')).toHaveAttribute('href', expect.stringContaining('/registrations#event-' + row.eventId));
  expect(screen.queryByText(/尚未開放|試報|不列入正式名單/)).toBeNull();
  fireEvent.click(screen.getByText('我的報名'));
  expect(screen.queryByText('年會')).toBeNull();
  fireEvent.click(screen.getByText('活動列表'));
  api.owner = 'b';
  api.query.mockResolvedValue({rows:[]});
  rerender(directory());
  expect(screen.queryByText('年會')).toBeNull();
  expect(await screen.findByText('目前沒有活動。')).toBeVisible();
});

it('keeps confirmed receipts accessible during a pause', async () => {
  api.query.mockResolvedValue({rows:[{...row, mode:'none', phase:'paused', receipt:{state:'confirmed',mode:'live',entryId:'abcd1234-40cf-4aaf-96e7-5cd7b911230e',submittedAt:'2098-01-01T06:00:00Z'}}]});
  render(directory());
  fireEvent.click(screen.getByText('我的報名'));
  expect(await screen.findByText('查看回執')).toBeVisible();
  fireEvent.click(screen.getByText('查看回執'));
  expect(screen.getByText(/ABCD1234/)).toBeVisible();
  expect(screen.getByText(/14:00/)).toBeVisible();
  expect(screen.getByText('管理我的報名')).toHaveAttribute('href', expect.stringContaining('/registrations#event-' + row.eventId));
  expect(screen.queryByText('報名')).toBeNull();
});

it('keeps sign-in visible when public listings are disabled', async () => {
  api.owner = '';
  api.list.mockRejectedValue({status: 404});
  render(directory());
  fireEvent.click(await screen.findByText('登入查看報名資格'));
  expect(api.login).toHaveBeenCalledOnce();
  expect(screen.queryByText('目前沒有活動。')).toBeNull();
});

it('offers recovery when the session cannot be resolved', () => {
  api.owner = 'offline';
  render(directory());
  expect(screen.getByRole('alert')).toBeVisible();
  expect(screen.getByText('重新整理')).toBeVisible();
  expect(api.query).not.toHaveBeenCalled();
});


it('keeps registration POSTs same-origin without suppressing WebKit Origin or disclosing a page path', async () => {
  render(directory());
  await screen.findByText('報名');
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
  try {
    await api.client.mock.calls[0][0].fetcher('/api/operations/me/registrations/windows/query', {method: 'POST'});
    const options = request.mock.calls.at(-1)?.[1];
    expect(options).toMatchObject({mode: 'same-origin', referrerPolicy: 'strict-origin', redirect: 'error', cache: 'no-store'});
    expect(options).not.toHaveProperty('referrer');
  } finally {
    request.mockRestore();
  }
});

it('lands on receipts for an old account bookmark and keeps the authenticated records route reachable', async () => {
  const before = location.href;
  try {
    history.replaceState(null, '', '#mine');
    render(directory());
    expect(await screen.findByText('查看所有報名紀錄')).toHaveAttribute('href', expect.stringContaining('/registrations#records'));
    expect(screen.getByText('我的報名')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByText('活動列表'));
    expect(location.hash).toBe('');
    expect(await screen.findByText('報名')).toBeVisible();
  } finally { history.replaceState(null, '', before); }
});

it('shows the last accepted second in Taipei for an exclusive midnight cutoff', async () => {
  api.query.mockResolvedValue({rows:[{...row, opensAt:'2026-12-20T04:00:00Z', closesAt:'2026-12-31T16:00:00Z'}]});
  render(directory());
  expect(await screen.findByText(/23:59:59/)).toHaveTextContent(/2026.*12.*31.*23:59:59/);
});

it('renders compact rows, leaving paragraphs for the event page', async () => {
  const layout = [{Kind:'schedule',Text:'4/3–4/8'}, {Kind:'location',Text:'吉隆坡'}, {Kind:'paragraph',Text:'詳細行程與注意事項'}];
  api.query.mockResolvedValue({rows:[{...row, layout, mode:'live', phase:'open'},
    {...row, eventId:crypto.randomUUID(), title:'第二場', mode:'none'}]});
  render(directory());
  expect(await screen.findAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('4/3–4/8')).toBeVisible();
  expect(screen.getByText('吉隆坡')).toBeVisible();
  expect(screen.queryByText('詳細行程與注意事項')).toBeNull();
  expect(screen.getByRole('link',{name:'報名'})).toHaveAttribute('href',expect.stringContaining(row.eventId));
  expect(screen.getByText(/開放/)).toBeVisible();
});
