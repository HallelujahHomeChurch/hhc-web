import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import type {ComponentProps} from 'react';
import {getMessages} from '@/i18n/messages';
import {SettlementNotices} from './SettlementNotices';

const labels = getMessages('zh-Hant').registrations;
const t = labels.fees;
const item = {title:'合成場次', eventId:crypto.randomUUID(), publication:crypto.randomUUID(),
  publishedAt:'2025-01-01T00:00:00Z', expiresAt:'2099-01-01T00:00:00Z', status:'published', notified:false};
const row = {self:true, code:'12345678-01', mode:'office', booking:'issued', fee:10000, other:0, received:10000,
  share:9000, personal:0, advanced:0, collected:0, refunded:0, balance:9000, notified:false};
const detail = {...item, office:4, row};

function mount(query: ReturnType<typeof vi.fn>) {
  const api = {query} as unknown as ComponentProps<typeof SettlementNotices>['api'];
  return render(<SettlementNotices locale="zh-Hant" api={api} labels={labels}/>);
}

it('only requests amounts after opening, then marks the same publication on explicit acknowledgement', async () => {
  const query = vi.fn().mockResolvedValueOnce({items:[item]}).mockResolvedValueOnce(detail)
    .mockResolvedValueOnce({...detail, row:{...row, notified:true}});
  mount(query);
  const open = await screen.findByText(t.show);
  expect(query).toHaveBeenCalledOnce();
  expect(query.mock.calls[0][0]).toEqual({annualSettlement:true});
  expect(screen.queryByText(/NT\$/)).toBeNull();
  fireEvent.click(open);
  expect(await screen.findByText('NT$ 9,000')).toBeVisible();
  const request = {annualSettlement:true,eventId:item.eventId,publication:item.publication};
  expect(query.mock.calls[1][0]).toEqual(request);
  fireEvent.click(screen.getByText(t.ack));
  expect(await screen.findByText(t.notified)).toBeVisible();
  expect(query.mock.calls[2][0]).toEqual({...request, acknowledge:true});
  fireEvent.click(screen.getByText(t.hide));
  expect(screen.queryByText(/NT\$/)).toBeNull();
  expect(screen.getByText(t.notified)).toBeVisible();
});

it.each([0,-2500])('distinguishes refunds and settled balances (%s)', async balance => {
  const query = vi.fn().mockResolvedValueOnce({items:[item]}).mockResolvedValueOnce({...detail,
    row:{...row, balance, advanced:9000-balance}});
  mount(query);
  fireEvent.click(await screen.findByText(t.show));
  expect(await screen.findByText(balance ? t.refund : t.balanced)).toBeVisible();
});

it.each([{row:{...row,self:false}}, {publication:crypto.randomUUID()}, {status:'draft'}, {row:{...row,balance:null}}])(
  'does not disclose another participant, stale amounts or unpublished results', async override => {
    const query = vi.fn().mockResolvedValueOnce({items:[item]}).mockResolvedValueOnce({...detail,...override});
    mount(query);
    fireEvent.click(await screen.findByText(t.show));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.changed);
    expect(screen.queryByText(/NT\$/)).toBeNull();
    expect(query).toHaveBeenCalledTimes(2);
  },
);

it('requires a fresh list after a lost acknowledgement and never replays it', async () => {
  const query = vi.fn().mockResolvedValueOnce({items:[item]}).mockResolvedValueOnce(detail)
    .mockRejectedValueOnce(Error()).mockResolvedValueOnce({items:[]});
  mount(query);
  fireEvent.click(await screen.findByText(t.show));
  fireEvent.click(await screen.findByText(t.ack));
  fireEvent.click(await screen.findByText(labels.retry));
  await waitFor(()=>expect(query).toHaveBeenCalledTimes(4));
  expect(query.mock.calls[3][0]).toEqual({annualSettlement:true});
  expect(screen.queryByText(/NT\$/)).toBeNull();
});
