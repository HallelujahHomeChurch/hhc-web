import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {transferPost} from './post';
import {MemberPanel} from './MemberPanel';

it('checks an ambiguous write by its original id and never resends', async () => {
  const api = {
    ready: vi.fn().mockResolvedValue(true),
    send: vi.fn(async (_, prepared) => { prepared('one', Date.now()+600000); throw Error(); }),
    status: vi.fn().mockResolvedValue('pending'),
    revoke: vi.fn().mockResolvedValue('revoked')
  };
  render(<MemberPanel api={api} binding="one" locale="en"/>);
  fireEvent.change(await screen.findByRole('textbox'), {target: {value: 'test'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'fixture passphrase'}});
  fireEvent.click(screen.getByText('Send securely'));
  expect(screen.queryByText('Message sent')).toBeNull();
  fireEvent.click(await screen.findByText('Check status'));
  fireEvent.click(await screen.findByText('Revoke'));
  expect(await screen.findByText('Revoked')).toBeInTheDocument();
  expect(screen.getByText('Message revoked')).toBeVisible();
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.status.mock.calls[0][0]).toBe('one');
  expect(api.revoke.mock.calls[0][0]).toBe('one');
});

it('requires membership confirmation but never waits for an enrolled device', async () => {
  const api = {ready:vi.fn().mockResolvedValue(false),send:vi.fn(),status:vi.fn(),revoke:vi.fn()};
  const view = render(<MemberPanel checking api={api} binding="one" locale="en"/>);
  expect(api.ready).not.toHaveBeenCalled();
  expect(screen.queryByRole('textbox')).toBeNull();
  view.rerender(<MemberPanel api={api} binding="one" locale="en"/>);
  expect(await screen.findByRole('textbox')).toBeVisible();
  expect(screen.getByLabelText('Password')).toBeRequired();
  expect(api.ready).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
});

async function submitWith(error: Error, ttl = 600000) {
  const api = {
    ready: vi.fn().mockResolvedValue(true),
    send: vi.fn(async (_, prepared) => { prepared('original', Date.now()+ttl); throw error; }),
    status: vi.fn().mockRejectedValue(Object.assign(Error(), {status:403})),
    revoke: vi.fn()
  };
  render(<MemberPanel api={api} binding="one" locale="en"/>);
  fireEvent.change(await screen.findByRole('textbox'), {target:{value:'example'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'fixture passphrase'}});
  fireEvent.click(screen.getByText('Send securely'));
  return api;
}

it('shows days and a clock for long receipts, including the last day boundary', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  try {
    await submitWith(Error(), 7 * 86400000);
    expect(await screen.findByText('7 days 00:00:00')).toBeVisible();
    clock.mockReturnValue(now + 6 * 86400000);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText('1 day 00:00:00')).toBeVisible();
    clock.mockReturnValue(now + 6 * 86400000 + 1000);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText('23:59:59')).toBeVisible();
  } finally {
    clock.mockRestore();
  }
});

it.each([400,401,403,404,405,409,410,413,415,429])('keeps a rejected draft except after authorization failures %i', async status => {
  const api = await submitWith(Object.assign(Error(), {status}));
  expect(await screen.findByText(/Message rejected/)).toBeVisible();
  expect(screen.queryByText('Check status')).toBeNull();
  fireEvent.click(screen.getByText('Check again'));
  expect(await screen.findByRole('textbox')).toHaveValue([401,403].includes(status) ? '' : 'example');
  expect(api.ready).not.toHaveBeenCalled();
  expect(api.send).toHaveBeenCalledOnce();
});

it.each([Error('Invalid transfer response'),Object.assign(Error(), {status:503})])('keeps the original receipt after %s and a denied lookup', async error => {
  const api = await submitWith(error);
  fireEvent.click(await screen.findByText('Check status'));
  expect(await screen.findByText(/Outcome unknown/)).toBeVisible();
  expect(screen.queryByText('Send another')).toBeNull();
  api.status.mockResolvedValue('claimed');
  fireEvent.click(screen.getByText('Check status'));
  expect(await screen.findByText(/cannot confirm delivery or reading/)).toBeVisible();
  expect(api.status.mock.calls.map(([id]) => id)).toEqual(['original','original']);
  expect(api.send).toHaveBeenCalledOnce();
});

it('offers a way out after an uncertain submission expires without implying non-delivery', async () => {
  const api = await submitWith(Error(), -1);
  expect(await screen.findByText(/Expired.*contact staff/i)).toBeVisible();
  fireEvent.click(screen.getByText('Send another'));
  expect(await screen.findByRole('textbox')).toHaveValue('');
  expect(screen.getByLabelText('Password')).toHaveValue('');
  expect(screen.queryByRole('radio',{checked:true})).toBeNull();
  expect(api.send).toHaveBeenCalledOnce();
});

it('distinguishes an unavailable transfer from a successful delivery', async () => {
  const api = await submitWith(Error());
  api.status.mockResolvedValue('unavailable');
  fireEvent.click(await screen.findByText('Check status'));
  expect(await screen.findByText(/cannot be delivered or retrieved.*contact staff/)).toBeVisible();
  expect(screen.queryByText('Revoke')).toBeNull();
  expect(api.send).toHaveBeenCalledOnce();
});

it('treats a locally elapsed pending receipt as uncertain until the server confirms expiry', async () => {
  const api = await submitWith(Error(), -1);
  api.status.mockResolvedValueOnce('pending').mockResolvedValueOnce('expired');
  fireEvent.click(await screen.findByText('Check status'));
  expect(await screen.findByText(/Expired.*contact staff/i)).toBeVisible();
  expect(screen.queryByText('Revoke')).toBeNull();
  fireEvent.click(screen.getByText('Check status'));
  expect(await screen.findByText('Expired')).toBeVisible();
  expect(api.send).toHaveBeenCalledOnce();
});

it.each([false,true])('allows re-entry if token acquisition fails before dispatch (throws %s)', async throws => {
  const post = transferPost(async () => {
    if (throws) throw Error();
    return null;
  });
  const error = await post('/api/operations/me/secure-transfer/send', {}).catch(reason => reason);
  expect(error).toBeInstanceOf(Error);
  const api = await submitWith(error as Error);
  expect(await screen.findByText(/Message not sent/)).toBeVisible();
  expect(screen.queryByText('Check status')).toBeNull();
  fireEvent.click(screen.getByText('Check again'));
  expect(await screen.findByRole('textbox')).toHaveValue('example');
  expect(screen.getByLabelText('Password')).toHaveValue('fixture passphrase');
  expect(screen.getAllByRole('radio')[1]).toBeChecked();
  expect(api.send).toHaveBeenCalledOnce();
});

it('allows status but blocks revocation when a backgrounded pending receipt expires', async () => {
  const api = await submitWith(Error())
  api.status.mockResolvedValueOnce('pending')
  fireEvent.click(await screen.findByText('Check status'))
  const revoke = await screen.findByText('Revoke')
  const future = Date.now() + 700000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(future)
  try {
    fireEvent.click(revoke)
    expect(api.revoke).not.toHaveBeenCalled()
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.queryByText('Revoke')).toBeNull()
    expect(screen.getByText('Check status')).toBeEnabled()
    expect(api.send).toHaveBeenCalledOnce()
  } finally {
    clock.mockRestore()
  }
})

it('preserves a draft through same-account revalidation and submits exactly once', async () => {
  const api = {ready: vi.fn().mockResolvedValueOnce(true).mockImplementation(() => new Promise(() => {})), send:vi.fn(), status:vi.fn(), revoke:vi.fn()};
  const view = render(<MemberPanel api={api} binding="one" locale="en"/>);
  fireEvent.change(await screen.findByRole('textbox'), {target:{value:'draft'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  view.rerender(<MemberPanel checking api={api} binding="one" locale="en"/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  view.rerender(<MemberPanel api={api} binding="one" locale="en"/>);
  expect(api.ready).not.toHaveBeenCalled();
  expect(screen.getByRole('textbox')).toHaveValue('draft');
  expect(screen.getAllByRole('radio')[1]).toBeChecked();
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'fixture'}});
  api.send.mockImplementation(async (_, prepared) => { prepared('one', Date.now()+600000); return 'pending'; });
  fireEvent.click(screen.getByText('Send securely'));
  await screen.findByText('Check status');
  expect(api.send).toHaveBeenCalledExactlyOnceWith({text:'draft',seconds:3600,password:'fixture'},expect.any(Function),expect.any(AbortSignal));
});

it('supports successive sends, a new device, and revoking only the selected message',async () => {
  const rows:{id:string;sentAt:number;expiresAt:number;firstOpenedAt?:number;reusable:boolean}[]=[];
  const api = {
    sent:vi.fn(async () => [...rows]),
    send:vi.fn(async (_draft,prepared) => {
      const id=(rows.length+1)+'abcdef0-0000-4000-8000-000000000000';
      const expiresAt=Date.now()+3600000;
      rows.push({id,sentAt:Date.now(),expiresAt,reusable:true});
      prepared(id,expiresAt);
      return 'pending' as const;
    }),
    status:vi.fn(), revoke:vi.fn(async (id:string) => {
      rows.splice(rows.findIndex(row=>row.id===id),1);
      return 'revoked' as const;
    })
  };
  const first = render(<MemberPanel api={api} binding="member" locale="zh-Hant"/>);
  for (let i=1;i<=2;i++) {
    fireEvent.change(await screen.findByRole('textbox'),{target:{value:'synthetic message'}});
    fireEvent.click(screen.getAllByRole('radio')[1]);
    fireEvent.change(screen.getByLabelText('解密密碼'),{target:{value:'synthetic password'}});
    fireEvent.click(screen.getByText('安全傳送'));
    await screen.findByRole('article',{name:'#'+i+'ABCDEF0'});
    expect(screen.getAllByText('訊息已傳送')).toHaveLength(1);
    fireEvent.click(screen.getByText('傳送另一則'));
  }
  first.unmount();
  rows[1].firstOpenedAt=Date.now();
  render(<MemberPanel api={api} binding="member" locale="zh-Hant"/>);
  await screen.findByText(/首次開啟/);
  expect(screen.getByText('尚無開啟紀錄')).toBeVisible();
  const target=rows[1].id;
  fireEvent.click(screen.getAllByText('撤回')[1]);
  expect(api.revoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('確認撤回'));
  await screen.findByText(/已撤回/);
  expect(api.revoke).toHaveBeenCalledExactlyOnceWith(target,expect.any(AbortSignal));
  expect(screen.getByRole('article',{name:'#1ABCDEF0'})).toBeVisible();
  expect(screen.queryByRole('article',{name:'#2ABCDEF0'})).toBeNull();
});

it.each(['revoked','unknown'])('shows progress until revocation is confirmed and handles %s', async result => {
  const pending = Promise.withResolvers<'revoked'>();
  const row = {id:'1abcdef0-0000-4000-8000-000000000000',sentAt:Date.now(),expiresAt:Date.now()+60000,reusable:true};
  const api = {send:vi.fn(),status:vi.fn(),sent:vi.fn().mockResolvedValue([row]),revoke:vi.fn(()=>pending.promise)};
  render(<MemberPanel api={api} binding="one" locale="en"/>);
  fireEvent.click(await screen.findByText('Revoke'));
  fireEvent.click(screen.getByText('Confirm revocation'));
  const waiting = screen.getByRole('button',{name:'Revoking…'});
  expect(waiting).toBeDisabled();
  fireEvent.click(waiting);
  expect(api.revoke).toHaveBeenCalledOnce();
  expect(screen.queryByText('Message revoked')).toBeNull();
  if (result === 'revoked') {
    api.sent.mockResolvedValue([]);
    pending.resolve('revoked');
    expect(await screen.findByText('Message revoked')).toBeVisible();
    expect(screen.queryByRole('article')).toBeNull();
  } else {
    pending.reject(Error());
    expect(await screen.findByText(/Revocation not confirmed/)).toBeVisible();
    expect(screen.queryByText('Message revoked')).toBeNull();
    expect(screen.getByRole('article')).toBeVisible();
  }
});

it('shows send progress, then a toast and list progress until refreshed', async () => {
  const response = Promise.withResolvers<'pending'>();
  const rows = Promise.withResolvers<[]>();
  const api = {
    send:vi.fn(async (_, prepared) => { prepared('one',Date.now()+60000); return response.promise; }),
    status:vi.fn(), revoke:vi.fn(), sent:vi.fn().mockResolvedValueOnce([]).mockReturnValue(rows.promise)
  };
  render(<MemberPanel api={api} binding="one" locale="en"/>);
  await screen.findByText('No active messages.');
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'test'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  fireEvent.change(screen.getByLabelText('Password'),{target:{value:'fixture'}});
  fireEvent.click(screen.getByText('Send securely'));
  expect(screen.getByText('Sending…')).toBeVisible();
  expect(screen.queryByText('Message sent')).toBeNull();
  response.resolve('pending');
  expect(await screen.findByText('Message sent')).toBeVisible();
  expect(screen.queryByText('No active messages.')).toBeNull();
  expect(screen.getByRole('button',{name:'Refresh'})).toBeDisabled();
  rows.resolve([]);
  await screen.findByText('No active messages.');
  expect(screen.getByRole('button',{name:'Refresh'})).toBeEnabled();
});
