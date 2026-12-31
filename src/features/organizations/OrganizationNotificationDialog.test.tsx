import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

import { useOrganizationApi } from './context'
import { messages } from './messages'
import { OrganizationNotificationDialog } from './OrganizationNotificationDialog'

vi.mock('./context', () => ({ useOrganizationApi: vi.fn(), useOrganizationMessages: () => ({ locale: 'en', messages: messages.en }) }))


const api = { list: vi.fn(), preview: vi.fn(), submit: vi.fn() }
beforeEach(() => { vi.resetAllMocks(); api.list.mockResolvedValue({ items: [], page: 1, perPage: 20, total: 0 }); api.preview.mockResolvedValue({ audienceAccounts: 2, emailRecipients: 1, webPushDevices: 3 }); vi.mocked(useOrganizationApi).mockReturnValue({ unitNotificationsApi: api } as never) })

it('forces one paired send after audience confirmation', async () => {
  api.submit.mockResolvedValue({ id: 'n1', orgUnitId: 'unit', subject: '主旨', body: '第一行\n第二行', audienceAccountCount: 2, createdAt: '2026-09-25T00:00:00Z', channels: [{ campaignId: 'e', channel: 'email', status: 'scheduled', recipientCount: 1 }, { campaignId: 'p', channel: 'web_push', status: 'scheduled', recipientCount: 3 }] })
  render(<OrganizationNotificationDialog isOpen unitId="unit" onOpenChange={vi.fn()} />)
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  await userEvent.type(screen.getByRole('textbox', { name: 'Subject' }), '主旨')
  await userEvent.type(screen.getByRole('textbox', { name: 'Body' }), '第一行{enter}第二行')
  await userEvent.click(screen.getByRole('button', { name: 'Preview audience' }))
  expect(await screen.findByText('3')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Send' }))
  expect(api.submit).toHaveBeenCalledWith('unit', '主旨', '第一行\n第二行', expect.any(String))
})

it('shows history placeholders initially and keeps ready history and draft during refresh',async()=>{
 let finish!:(value:unknown)=>void;
 api.list.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
 const view=render(<OrganizationNotificationDialog isOpen unitId="unit" onOpenChange={vi.fn()}/>);
 expect(view.baseElement.querySelector('[data-loading-layout="organization-history"]')).not.toBeNull();
 await act(async()=>finish({items:[{id:'notice',subject:'Earlier notice',body:'Message',createdAt:'2026-10-17T00:00:00Z',channels:[]}],page:1,perPage:10,total:1}));
 await screen.findByText('Earlier notice');
 await userEvent.type(screen.getByRole('textbox',{name:'Subject'}),'Draft subject');
 api.list.mockImplementationOnce(()=>new Promise(()=>{}));
 await userEvent.click(screen.getByRole('button',{name:messages.en.organizations.refresh}));
 expect(screen.getByText('Earlier notice')).toBeInTheDocument();
 expect(screen.getByRole('textbox',{name:'Subject'})).toHaveValue('Draft subject');
});

function draft() {
  const onOpenChange = vi.fn()
  render(<OrganizationNotificationDialog unitId="unit" isOpen onOpenChange={onOpenChange}/>)
  const subject = screen.getByRole('textbox', {name:'Subject'})
  const body = screen.getByRole('textbox', {name:'Body'})
  const preview = screen.getByRole('button', {name:'Preview audience'})
  fireEvent.change(subject, {target: {value:'  Draft  '}})
  fireEvent.change(body, {target: {value:' Message '}})
  return {onOpenChange, subject, body, preview}
}

it('counts trimmed subject code points and untrimmed UTF-8 bytes without truncating composition', async () => {
  const {subject, body, preview} = draft()
  for (const length of [119,120,121]) {
    fireEvent.change(subject, {target: {value:'  ' + '🌱'.repeat(length) + '  '}})
    expect(subject).toHaveAccessibleDescription(expect.stringContaining(length + ' / 120'))
    expect(subject).toHaveAttribute('aria-invalid', String(length > 120))
    expect(preview).toHaveProperty('disabled', length > 120)
  }
  fireEvent.change(subject, {target: {value:'ok'}})
  fireEvent.compositionStart(body)
  expect(preview).toBeDisabled()
  fireEvent.compositionEnd(body)
  for (const bytes of [19999,20000,20001]) {
    const value = '🌱'.repeat(4999) + ' '.repeat(bytes-19996)
    fireEvent.change(body, {target: {value}})
    expect(body).toHaveValue(value)
    expect(body).toHaveAccessibleDescription(expect.stringContaining(bytes === 19999 ? '1 byte remaining' : '0 bytes remaining'))
    expect(body).toHaveAttribute('aria-invalid', String(bytes > 20000))
    expect(preview).toHaveProperty('disabled', bytes > 20000)
  }
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.en.organizations.overLimit)
  expect(api.preview).not.toHaveBeenCalled()
})

it('invalidates an edited preview, blocks duplicate send and keeps the retry key within the same dialog', async () => {
  const {preview, subject, onOpenChange} = draft()
  await userEvent.click(preview)
  expect(api.preview).toHaveBeenCalledExactlyOnceWith('unit')
  fireEvent.change(subject, {target:{value:'  Edited '}})
  expect(screen.getByRole('button', {name:'Send'})).toBeDisabled()
  await userEvent.click(preview)
  const request = Promise.withResolvers<void>()
  api.submit.mockReturnValueOnce(request.promise).mockResolvedValueOnce({})
  await userEvent.click(screen.getByRole('button', {name:'Send'}))
  screen.getByRole('dialog').focus()
  await userEvent.keyboard('{Escape}')
  await userEvent.click(screen.getByRole('button', {name:messages.en.organizations.sending}))
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(api.submit).toHaveBeenCalledExactlyOnceWith('unit','Edited',' Message ', expect.any(String))
  await act(async () => request.reject(Error()))
  expect(await screen.findByRole('alert')).toBeVisible()
  await userEvent.click(screen.getByRole('button', {name:'Send'}))
  expect(api.submit).toHaveBeenCalledTimes(2)
  expect(api.submit.mock.calls[1]).toEqual(api.submit.mock.calls[0])
  screen.getByRole('dialog').focus()
  await userEvent.keyboard('{Escape}')
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

it('keeps a history failure distinct from preview failure and recovery', async () => {
  api.list.mockRejectedValueOnce(Error())
  api.preview.mockRejectedValueOnce(Error())
  const {preview} = draft()
  await userEvent.click(preview)
  expect(screen.getAllByRole('alert')).toHaveLength(2)
  expect(screen.getByRole('button', {name:'Send'})).toBeDisabled()
  await userEvent.click(preview)
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(screen.getByRole('button', {name:'Send'})).toBeEnabled()
  expect(document.querySelector('[data-loading-layout="organization-history"]')).toBeNull()
})
