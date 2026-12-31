import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {beforeEach, expect, it, vi} from 'vitest'
import {useOrganizationApi} from './context'
import {messages} from './messages'
import {UnitNotificationsApiError} from './notifications-api'
import {OrganizationNotificationDialog} from './OrganizationNotificationDialog'

vi.mock('./context', () => ({
  useOrganizationApi: vi.fn(),
  useOrganizationMessages: () => ({locale:'en', messages:messages.en})
}))

const api = {list:vi.fn(), preview:vi.fn(), submit:vi.fn()}
const t = messages.en.organizations
const audience = {audienceAccounts:2, emailRecipients:1, webPushDevices:3}

beforeEach(() => {
  vi.resetAllMocks()
  api.list.mockResolvedValue({items:[{
    id:'old', subject:'Private history', body:'Private body', channels:[], createdAt:'2026-12-01T00:00:00Z'
  }], page:1, perPage:10, total:1})
  api.preview.mockResolvedValue(audience)
  vi.mocked(useOrganizationApi).mockReturnValue({unitNotificationsApi:api} as never)
})

async function prepare() {
  const onOpenChange = vi.fn()
  render(<OrganizationNotificationDialog unitId="unit" isOpen onOpenChange={onOpenChange}/>)
  await screen.findByText('Private history')
  fireEvent.change(screen.getByRole('textbox', {name:t.subject}), {target:{value:'Draft'}})
  fireEvent.change(screen.getByRole('textbox', {name:t.body}), {target:{value:'Message'}})
  await userEvent.click(screen.getByRole('button', {name:t.preview}))
  await screen.findByText(t.sendConfirm)
  return onOpenChange
}

const actions = [
  ['list', t.refresh],
  ['preview', t.preview],
  ['submit', t.send],
] as const

it.each(actions)('closes and drops private content on %s 403', async (operation, button) => {
  const onOpenChange = await prepare()
  api[operation].mockRejectedValueOnce(new UnitNotificationsApiError(403))
  await userEvent.click(screen.getByRole('button', {name:button}))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('Private history')).toBeNull()
  expect(screen.queryByText(t.sendConfirm)).toBeNull()
  expect(screen.queryByRole('button', {name:t.send})).toBeNull()
  expect(api.submit).toHaveBeenCalledTimes(operation === 'submit' ? 1 : 0)
})

it.each(actions)('keeps the draft and existing history on %s 503', async (operation, button) => {
  const onOpenChange = await prepare()
  api[operation].mockRejectedValueOnce(new UnitNotificationsApiError(503))
  await userEvent.click(screen.getByRole('button', {name:button}))
  await screen.findByRole('alert')
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(screen.getByText('Private history')).toBeInTheDocument()
  expect(screen.getByRole('textbox', {name:t.subject})).toHaveValue('Draft')
  expect(screen.getByRole('button', {name:t.send})).toHaveProperty('disabled', operation === 'preview')
  expect(api.submit).toHaveBeenCalledTimes(operation === 'submit' ? 1 : 0)
})

it('never restores a late audience response after history access is revoked', async () => {
  const onOpenChange = await prepare()
  const result = Promise.withResolvers<typeof audience>()
  api.preview.mockReturnValueOnce(result.promise)
  await userEvent.click(screen.getByRole('button', {name:t.preview}))
  api.list.mockRejectedValueOnce(new UnitNotificationsApiError(403))
  await userEvent.click(screen.getByRole('button', {name:t.refresh}))
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  await act(async () => result.resolve(audience))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.submit).not.toHaveBeenCalled()
})
