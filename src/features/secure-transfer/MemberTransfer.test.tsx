import {fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {MemberTransfer} from './MemberTransfer';
import {receipts} from './labels';

const state = vi.hoisted(() => ({
  auth: 'authenticated', owner: 'first', access: 'allowed',
  api: {ready:vi.fn(), send:vi.fn(), status:vi.fn(), revoke:vi.fn()},
  getAccessToken: vi.fn(), signIn: vi.fn(), retry: vi.fn()
}));
vi.mock('@hallelujahhomechurch/operations-client/secure-transfer', () => ({passwordMemberTransfers: () => state.api}));
vi.mock('@/components/layout/AccountControl', () => ({
  useAccountAuth: () => ({status:state.auth, session:{user:{id:state.owner}}}),
  useMemberAccessRetry: () => state.retry,
  useTransferAccess: () => state.access,
  useAccountAuthorization: () => ({getAccessToken:state.getAccessToken}),
  useAccountSignIn: () => state.signIn
}));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK', 'fixture');
  vi.resetAllMocks();
  state.auth = 'authenticated';
  state.owner = 'first';
  state.access = 'allowed';
  state.api.ready.mockResolvedValue(true);
  state.api.send.mockImplementation(async (_, prepared) => {
    prepared('original', Date.now()+600000);
    throw Error();
  });
  state.api.status.mockResolvedValue('pending');
});
afterEach(() => vi.unstubAllEnvs());

async function backgroundReceipt() {
  const view = render(<MemberTransfer locale="en"/>);
  expect(await screen.findByRole('textbox')).toHaveAccessibleDescription(expect.stringContaining(receipts.en.draftNotice));
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'fixture'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'fixture passphrase'}});
  fireEvent.click(screen.getByText('Send securely'));
  await screen.findByText(receipts.en.unknown);
  fireEvent(window, new Event('pagehide'));
  return () => view.rerender(<MemberTransfer locale="en"/>);
}

it('hides a receipt during same-account permission checks and resumes only the original lookup', async () => {
  const refresh = await backgroundReceipt();
  state.access = 'loading';
  refresh();
  expect(screen.getByRole('status')).toHaveTextContent(receipts.en.checking);
  expect(screen.queryByRole('button')).toBeNull();
  state.access = 'allowed';
  refresh();
  expect(state.api.status).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(receipts.en.status));
  await screen.findByText(receipts.en.pending);
  expect(state.api.status).toHaveBeenCalledExactlyOnceWith('original', expect.any(AbortSignal));
  expect(state.api.send).toHaveBeenCalledOnce();
});

it.each(['checking','denied','unavailable','other'])('drops the receipt after panel unmount for %s', async reason => {
  const refresh = await backgroundReceipt();
  if (reason === 'checking') state.auth = 'checking';
  else if (reason === 'other') state.owner = 'second';
  else state.access = reason;
  refresh();
  expect(screen.queryByText(receipts.en.status)).toBeNull();
  state.auth = 'authenticated';
  state.access = 'allowed';
  state.owner = 'first';
  refresh();
  expect(await screen.findByRole('textbox')).toHaveValue('');
  expect(state.api.status).not.toHaveBeenCalled();
  expect(state.api.send).toHaveBeenCalledOnce();
});

it('distinguishes sign-in and membership errors and resumes without receiver setup', async () => {
  state.auth = 'anonymous';
  const view = render(<MemberTransfer locale="en"/>);
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByText(receipts.en.login));
  expect(state.signIn).toHaveBeenCalledOnce();
  state.auth = 'authenticated';
  state.access = 'denied';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.queryByRole('heading')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  state.access = 'unavailable';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.getByRole('alert')).toHaveTextContent(receipts.en.accessFailed);
  fireEvent.click(screen.getByText(receipts.en.retry));
  expect(state.retry).toHaveBeenCalledOnce();
  expect(state.api.ready).not.toHaveBeenCalled();
  state.access = 'allowed';
  state.api.ready.mockRejectedValueOnce(Error());
  view.rerender(<MemberTransfer locale="en"/>);
  expect(state.api.ready).not.toHaveBeenCalled();
  expect(await screen.findByRole('textbox')).toHaveValue('');
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Encrypted messages');
});

it.each(['anonymous', 'denied', 'unavailable', 'other'])('discards a masked draft on %s', async reason => {
  const view = render(<MemberTransfer locale="en"/>);
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'private fixture'}});
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'synthetic'}});
  state.access = 'loading';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.queryByRole('textbox')).toBeNull();
  if (reason === 'anonymous') state.auth = reason;
  else if (reason === 'other') state.owner = 'second';
  else state.access = reason;
  view.rerender(<MemberTransfer locale="en"/>);
  state.auth = 'authenticated';
  state.access = 'allowed';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.getByLabelText('Password')).toHaveValue('');
  expect(state.api.send).not.toHaveBeenCalled();
});

it('keeps the editor and selection intact through a foreground check and blocks submit until confirmed', async () => {
  const view = render(<MemberTransfer locale="en"/>);
  const text = screen.getByRole('textbox') as HTMLTextAreaElement;
  const password = screen.getByLabelText('Password');
  const heading = screen.getByRole('heading', {level:1});
  const send = screen.getByRole('button',{name:'Send securely'});
  fireEvent.change(text, {target:{value:'fixture'}});
  fireEvent.change(password, {target:{value:'synthetic'}});
  fireEvent.click(screen.getAllByRole('radio')[0]);
  expect(send).toBeEnabled();
  text.focus();
  text.setSelectionRange(2,4);
  state.access = 'refreshing';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.getByRole('heading', {level:1})).toBe(heading);
  expect(screen.getByRole('textbox')).toBe(text);
  expect(text).toHaveFocus();
  expect([text.selectionStart,text.selectionEnd]).toEqual([2,4]);
  expect(screen.queryByText(receipts.en.checking)).toBeNull();
  expect(send).toBeEnabled();
  fireEvent.change(text, {target:{value:'edited'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  fireEvent.click(send);
  expect(screen.getByText(receipts.en.checking)).toBeVisible();
  expect(send).toBeDisabled();
  expect(text).toBeDisabled();
  expect(password).toBeDisabled();
  expect(screen.getAllByRole('radio')[1]).toBeDisabled();
  fireEvent.click(send);
  fireEvent.submit(text.form!);
  expect(state.api.send).not.toHaveBeenCalled();
  state.access = 'allowed';
  view.rerender(<MemberTransfer locale="en"/>);
  await screen.findByText(receipts.en.unknown);
  expect(state.api.send).toHaveBeenCalledExactlyOnceWith(
    {text:'edited', password:'synthetic',seconds:3600},expect.any(Function),expect.any(AbortSignal));
});

it.each(['anonymous', 'other', 'denied', 'unavailable', 'loading'])('never replays a waiting send after %s', async reason => {
  const view = render(<MemberTransfer locale="en"/>);
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'fixture'}});
  fireEvent.change(screen.getByLabelText('Password'), {target:{value:'synthetic'}});
  fireEvent.click(screen.getAllByRole('radio')[1]);
  state.access = 'refreshing';
  view.rerender(<MemberTransfer locale="en"/>);
  fireEvent.click(screen.getByText('Send securely'));
  expect(screen.getByText(receipts.en.checking)).toBeVisible();
  if (reason === 'anonymous') state.auth = reason;
  else if (reason === 'other') state.owner = 'second';
  else state.access = reason;
  view.rerender(<MemberTransfer locale="en"/>);
  state.auth = 'authenticated';
  state.access = 'allowed';
  view.rerender(<MemberTransfer locale="en"/>);
  expect(screen.getByRole('textbox')).toBeEnabled();
  expect(screen.getByText('Send securely')).toBeVisible();
  expect(state.api.send).not.toHaveBeenCalled();
});
