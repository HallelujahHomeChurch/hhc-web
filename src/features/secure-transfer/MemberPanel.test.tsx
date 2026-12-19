import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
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
  fireEvent.click(screen.getByText('Send securely'));
  fireEvent.click(await screen.findByText('Check status'));
  fireEvent.click(await screen.findByText('Revoke'));
  expect(await screen.findByText('Revoked')).toBeInTheDocument();
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.status.mock.calls[0][0]).toBe('one');
  expect(api.revoke.mock.calls[0][0]).toBe('one');
});

it('does not offer a composer while checking access or when all devices are unavailable', async () => {
  const api = {ready:vi.fn().mockResolvedValue(false),send:vi.fn(),status:vi.fn(),revoke:vi.fn()};
  const view = render(<MemberPanel checking api={api} binding="one" locale="en"/>);
  expect(api.ready).not.toHaveBeenCalled();
  view.rerender(<MemberPanel api={api} binding="one" locale="en"/>);
  expect(await screen.findByText(/No receiver is available/)).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(api.send).not.toHaveBeenCalled();
});
