import {fireEvent, render, screen, within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {beforeEach, expect, it, vi} from 'vitest'
import {OperationsApiError} from './api'
import {useOrganizationApi} from './context'
import {messages} from './messages'
import {OrganizationUnitPage} from './OrganizationUnitPage'
import {UnitNotificationsApiError} from './notifications-api'

vi.mock('next/navigation', () => ({useParams: () => ({unitId:'unit'})}))
vi.mock('./context', () => ({
  useOrganizationApi: vi.fn(),
  useOrganizationMessages: () => ({locale:'en', messages:messages.en})
}))

const t = messages.en.organizations
const operationsApi = {
  getManagedUnit:vi.fn(), listManagedMembers:vi.fn(), getMyAccess:vi.fn(),
  searchManagedCandidates:vi.fn(), admitManagedMember:vi.fn(),
  listManagedResponsibilities:vi.fn(), listResponsibilityCandidates:vi.fn(),
  updateManagedUnit:vi.fn()
}
const list = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  operationsApi.getManagedUnit.mockResolvedValue({
    unit:{id:'unit',kind:'family',name:'Group',status:'active',version:1},
    breadcrumb:[], children:[],
    actions:{manageMembers:true,editUnit:true,manageResponsibilities:true,sendNotifications:true}
  })
  operationsApi.listManagedMembers.mockResolvedValue({items:[],page:1})
  operationsApi.getMyAccess.mockResolvedValue({memberId:'self'})
  operationsApi.listManagedResponsibilities.mockResolvedValue([
    {id:'other',memberId:'other',displayName:'Another',email:'other@example.test',version:1}
  ])
  operationsApi.searchManagedCandidates.mockResolvedValue([
    {account:{accountUserId:'new',displayName:'New',email:'new@example.test'},state:'available'}
  ])
  vi.mocked(useOrganizationApi).mockReturnValue({operationsApi,unitNotificationsApi:{list}} as never)
})

for (const status of [403,503]) {
  it.each(['searchManagedCandidates','admitManagedMember','listManagedResponsibilities','listResponsibilityCandidates','updateManagedUnit'] as const)(
    'handles %s ' + status + ' without resubmitting', async operation => {
      operationsApi[operation].mockRejectedValueOnce(new OperationsApiError(status,'request_failed'))
      render(<OrganizationUnitPage/>)
      if (operation === 'searchManagedCandidates' || operation === 'admitManagedMember') {
        await userEvent.click(await screen.findByRole('button',{name:t.addMember}))
        fireEvent.change(screen.getByRole('textbox',{name:t.searchAccounts}),{target:{value:'new@example.test'}})
        await userEvent.click(screen.getByRole('button',{name:t.searchAction}))
        if (operation === 'admitManagedMember') {
          await screen.findByText('new@example.test')
          await userEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:t.addMember}))
        }
      } else {
        await userEvent.click(await screen.findByRole('button',{name:t.settings}))
        if (operation !== 'listManagedResponsibilities') await screen.findByText('other@example.test')
        if (operation === 'listResponsibilityCandidates') fireEvent.change(screen.getByRole('searchbox'),{target:{value:'query'}})
        if (operation === 'updateManagedUnit') await userEvent.click(screen.getByRole('button',{name:t.save}))
      }
      const alert = await screen.findByRole('alert')
      expect(operationsApi[operation]).toHaveBeenCalledOnce()
      if (status === 403) {
        expect(alert).toHaveTextContent(t.forbidden)
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(document.body.innerHTML).not.toContain('@example.test')
      } else {
        expect(screen.getByRole('dialog')).toContainElement(alert)
      }
    })
}

it('closes the notification dialog in the directory and explains the denial', async () => {
  list.mockRejectedValueOnce(new UnitNotificationsApiError(403))
  render(<OrganizationUnitPage/>)
  await userEvent.click(await screen.findByRole('button',{name:messages.en.site.notifications}))
  expect(await screen.findByRole('alert')).toHaveTextContent(t.forbidden)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(list).toHaveBeenCalledOnce()
})
