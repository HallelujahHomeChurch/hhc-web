import {fireEvent, render, screen} from '@testing-library/react';
import {beforeEach, expect, it, vi} from 'vitest';
import {getMessages} from '@/i18n/messages';
import {RegistrationDirectory} from './RegistrationDirectory';

const api = vi.hoisted(() => ({owner: 'a', query: vi.fn(), list: vi.fn(), auth: {}, login: vi.fn()}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountAuth: () => ({status: api.owner ? 'authenticated' : 'anonymous'}),
  useAccountIdentity: () => api.owner,
  useAccountSignIn: () => api.login,
  useAccountAuthorization: () => api.auth
}));
vi.mock('@hallelujahhomechurch/operations-client', () => ({createRegistrationWindowsClient: () => ({me: {query: api.query}})}));
vi.mock('./client', () => ({publicClient: () => api}));
const directory = () => <RegistrationDirectory locale="zh-Hant" labels={getMessages('zh-Hant').registrations}/>;
const row = {title: '年會', layout: [], eventId: crypto.randomUUID(), opensAt:'2098-01-01', closesAt:'2099-01-01', mode:'trial', phase:'scheduled'};

beforeEach(() => {
  vi.clearAllMocks();
  api.owner = 'a';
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

it('shows trial consequences, filters receipts and clears rows when switching accounts', async () => {
  const {rerender} = render(directory());
  expect(await screen.findByText('開始試報')).toHaveAttribute('href', expect.stringContaining('/registrations#event-' + row.eventId));
  expect(screen.getByText(/不列入正式名單/)).toBeVisible();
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
  api.query.mockResolvedValue({rows:[{...row, mode:'none', phase:'paused', receipt:{state:'confirmed'}}]});
  render(directory());
  fireEvent.click(screen.getByText('我的報名'));
  expect(await screen.findByText('查看回執')).toBeVisible();
  expect(screen.queryByText('立即報名')).toBeNull();
});
