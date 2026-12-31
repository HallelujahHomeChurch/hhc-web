import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
const routing = vi.hoisted(() => ({ params: { unitId: 'unit', memberId: 'member' }, push: vi.fn() }))
vi.mock('next/navigation', () => ({ useParams: () => routing.params, useRouter: () => routing }))
import { beforeEach, expect, it, vi } from 'vitest'

import { useOrganizationApi } from './context'
import { messages } from './messages'
import { OperationsApi, OperationsApiError } from './api'
import { OrganizationMemberPage } from './OrganizationMemberPage'

vi.mock('./context', () => ({ useOrganizationApi: vi.fn(), useOrganizationMessages: () => ({ locale: 'en', messages: messages.en }) }))


const api = { getManagedMember: vi.fn(), getManagedUnit: vi.fn(), removeManagedAffiliation: vi.fn(), applyManagedEntitlements: vi.fn() }
beforeEach(() => {
  routing.params = {unitId: 'unit', memberId: 'member'}
  vi.resetAllMocks()
  api.getManagedMember.mockResolvedValue({ memberId: 'member', displayName: 'Alice', email: 'a@example.test', affiliations: [{ id: 'aff', orgUnitId: 'unit', kind: 'family', name: 'Family', version: 2 }], entitlementCodes: [], actions: { manageMembers: true, manageEntitlements: true } })
  api.getManagedUnit.mockResolvedValue({ unit: { id: 'unit' }, breadcrumb: [], children: [], actions: {} })
  vi.mocked(useOrganizationApi).mockReturnValue({ operationsApi: api } as never)
})

it.each(['grant', 'revoke'] as const)('keeps individual entitlement %s scoped to the opened member', async operation => {
  const code = 'bulletin.general.zh-Hant.access'
  api.getManagedMember.mockResolvedValue({ memberId: 'member', displayName: 'Alice', email: 'a@example.test', affiliations: [], entitlementCodes: operation === 'revoke' ? [code] : [], grantableEntitlementCodes: [code], actions: { manageEntitlements: true } })
  render(<OrganizationMemberPage />)
  const control = await screen.findByRole('switch', { name: '繁體週報下載' })
  await userEvent.click(control)
  expect(api.applyManagedEntitlements).toHaveBeenCalledExactlyOnceWith('unit', ['member'], code, operation, expect.any(String))
})

it('requires explicit confirmation only for the final-binding conflict', async () => {
  api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(409, 'last_binding_requires_membership_end')).mockResolvedValueOnce({})
  render(<OrganizationMemberPage />)
  await userEvent.click(await screen.findByRole('button', { name: 'Remove affiliation' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(messages.en.organizations.endMembership)).toBeInTheDocument()
  expect(api.removeManagedAffiliation).toHaveBeenCalledTimes(1)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Remove affiliation' }))
  expect(api.removeManagedAffiliation).toHaveBeenLastCalledWith('unit', 'member', 'aff', 2, true, expect.any(String))
})

it('removes only the affiliation of the opened unit from the member heading', async () => {
  api.getManagedMember.mockResolvedValue({ memberId: 'member', displayName: 'Alice', email: 'a@example.test', affiliations: [
    { id: 'other-aff', orgUnitId: 'other-unit', kind: 'family', name: 'Other family', version: 3 },
    { id: 'unit-aff', orgUnitId: 'unit', kind: 'family', name: 'Current family', version: 2 },
  ], entitlementCodes: [], actions: { manageMembers: true, manageEntitlements: true } })
  api.removeManagedAffiliation.mockResolvedValue({})
  render(<OrganizationMemberPage />)
  const heading = await screen.findByRole('heading', { name: 'Alice' })
  const action = within(heading.parentElement!.parentElement!).getByRole('button', { name: 'Remove affiliation' })
  expect(screen.getAllByRole('button', { name: 'Remove affiliation' })).toHaveLength(1)
  await userEvent.click(action)
  expect(api.removeManagedAffiliation).toHaveBeenCalledExactlyOnceWith('unit', 'member', 'unit-aff', 2, false, expect.any(String))
})

it('does not offer removal when the opened unit has no direct affiliation', async () => {
  api.getManagedMember.mockResolvedValue({ memberId: 'member', displayName: 'Alice', email: 'a@example.test', affiliations: [
    { id: 'child-aff', orgUnitId: 'child-unit', kind: 'small_group', name: 'Child group', version: 2 },
  ], entitlementCodes: [], actions: { manageMembers: true, manageEntitlements: true } })
  render(<OrganizationMemberPage />)
  await screen.findByRole('heading', { name: 'Alice' })
  expect(screen.queryByRole('button', { name: 'Remove affiliation' })).not.toBeInTheDocument()
})

it('rejects a direct forbidden member URL with a return link, not retry or mutation controls', async () => {
  api.getManagedMember.mockRejectedValue(new OperationsApiError(403, 'forbidden'))
  render(<OrganizationMemberPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.en.organizations.memberForbidden)
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/en/organizations/unit')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(document.body.innerHTML).not.toContain('a@example.test')
})

it('does not render email or email fallback labels when member management actions are absent', async () => {
 api.getManagedMember.mockResolvedValue({memberId:'member',displayName:'',email:'hidden@example.test',affiliations:[],entitlementCodes:[],actions:{}})
 render(<OrganizationMemberPage />)
 await screen.findByText('Member videos')
 expect(document.body.innerHTML).not.toContain('hidden@example.test')
 expect(screen.getByRole('heading', {level:1})).toHaveTextContent(messages.en.organizations.unnamed)
 expect(screen.getByRole('navigation')).toHaveTextContent(messages.en.organizations.unnamed)
})

it('offers only the server-authorized Traditional bulletin and video grants', async () => {
 api.getManagedMember.mockResolvedValue({memberId:'member',displayName:'Alice',email:'a@example.test',affiliations:[],entitlementCodes:[],grantableEntitlementCodes:['bulletin.general.zh-Hant.access','video.meeting-recordings.access'],actions:{manageEntitlements:true}})
 render(<OrganizationMemberPage />)
 await screen.findByText('Member videos')
 expect(screen.getAllByRole('switch').filter(control => !(control as HTMLInputElement).disabled)).toHaveLength(2)
 const row = screen.getByText('Member videos').closest('li')!
 await userEvent.click(within(row).getByRole('switch',{name:'Member videos'}))
 expect(api.applyManagedEntitlements).toHaveBeenCalledWith('unit',['member'],'video.meeting-recordings.access','grant',expect.any(String))
})

it('fails new grants closed when the server policy projection is unavailable', async () => {
 render(<OrganizationMemberPage />)
 await screen.findByRole('heading',{name:'Alice'})
 expect(screen.getAllByRole('switch')).toHaveLength(4)
 for (const control of screen.getAllByRole('switch')) expect(control).toBeDisabled()
 expect(screen.queryByText(messages.en.organizations.blocked)).not.toBeInTheDocument()
})

it('preserves revocation for existing access outside the grantable policy', async () => {
 api.getManagedMember.mockResolvedValue({memberId:'member',displayName:'Alice',email:'a@example.test',affiliations:[],entitlementCodes:['bulletin.general.zh-Hant.access'],grantableEntitlementCodes:[],actions:{manageEntitlements:true}})
 render(<OrganizationMemberPage />)
 const control=await screen.findByRole('switch',{name:'繁體週報下載'})
 expect(control).toBeChecked(); expect(control).not.toBeDisabled()
 await userEvent.click(control)
 expect(api.applyManagedEntitlements).toHaveBeenCalledWith('unit',['member'],'bulletin.general.zh-Hant.access','revoke',expect.any(String))
})

it('keeps the confirmed switch value on failure', async () => {
 api.getManagedMember.mockResolvedValue({memberId:'member',displayName:'Alice',email:'a@example.test',affiliations:[],entitlementCodes:[],grantableEntitlementCodes:['bulletin.general.zh-Hant.access'],actions:{manageEntitlements:true}})
 api.applyManagedEntitlements.mockRejectedValue(new OperationsApiError(403,'forbidden'))
 render(<OrganizationMemberPage />)
 const control=await screen.findByRole('switch',{name:'繁體週報下載'})
 await userEvent.click(control)
 expect(await screen.findByRole('alert')).toHaveTextContent(messages.en.organizations.forbidden)
 expect(control).not.toBeChecked()
})

it('keeps switches disabled until the confirmed member reload finishes', async () => {
 const initial={memberId:'member',displayName:'Alice',email:'a@example.test',affiliations:[],entitlementCodes:[],grantableEntitlementCodes:['bulletin.general.zh-Hant.access'],actions:{manageEntitlements:true}}
 let finish!: (value: unknown) => void
 api.getManagedMember.mockResolvedValueOnce(initial).mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
 api.applyManagedEntitlements.mockResolvedValue({matched:1,changed:1})
 render(<OrganizationMemberPage />)
 const control=await screen.findByRole('switch',{name:'繁體週報下載'})
 control.focus(); await userEvent.keyboard(' ')
 await waitFor(()=>expect(api.getManagedMember).toHaveBeenCalledTimes(2))
 expect(control).toBeDisabled()
 finish({...initial,entitlementCodes:['bulletin.general.zh-Hant.access']})
 await waitFor(()=>expect(control).toBeChecked())
 expect(control).not.toBeDisabled()
})

it('locks mutations after a successful write with failed reload and retries only the read', async () => {
 const initial={memberId:'member',displayName:'Alice',email:'a@example.test',affiliations:[],entitlementCodes:[],grantableEntitlementCodes:['bulletin.general.zh-Hant.access'],actions:{manageEntitlements:true}}
 api.getManagedMember.mockResolvedValueOnce(initial).mockRejectedValueOnce(new Error('Read failed')).mockResolvedValue({...initial,entitlementCodes:['bulletin.general.zh-Hant.access']})
 api.applyManagedEntitlements.mockResolvedValue({matched:1,changed:1})
 render(<OrganizationMemberPage />)
 await userEvent.click(await screen.findByRole('switch',{name:'繁體週報下載'}))
 await screen.findByRole('alert')
 expect(screen.getByRole('switch',{name:'繁體週報下載'})).toBeDisabled()
 await userEvent.click(screen.getByRole('button',{name:messages.en.organizations.retry}))
 await waitFor(()=>expect(screen.getByRole('switch',{name:'繁體週報下載'})).toBeChecked())
 expect(screen.getByRole('switch',{name:'繁體週報下載'})).not.toBeDisabled()
 expect(api.applyManagedEntitlements).toHaveBeenCalledTimes(1)
})

it('opens final-binding confirmation from the real conflict response and returns to the unit list',async()=>{
 const raw={use:vi.fn(),DELETE:vi.fn().mockResolvedValueOnce({error:{error:'conflict',error_code:'last_binding_requires_membership_end'},response:new Response(null,{status:409})}).mockResolvedValueOnce({data:{},response:new Response(null,{status:200})})};
 const adapter=new OperationsApi({raw} as never);
 api.removeManagedAffiliation.mockImplementation((...args:Parameters<OperationsApi['removeManagedAffiliation']>)=>adapter.removeManagedAffiliation(...args));
 render(<OrganizationMemberPage />);
 await userEvent.click(await screen.findByRole('button',{name:'Remove affiliation'}));
 const dialog=await screen.findByRole('dialog');
 expect(raw.DELETE).toHaveBeenCalledOnce();
 await userEvent.click(within(dialog).getByRole('button',{name:'Remove affiliation'}));
 await waitFor(() => expect(routing.push).toHaveBeenCalledWith('/en/organizations/unit'));
 expect(raw.DELETE).toHaveBeenCalledTimes(2);
});

it('cancels final-binding confirmation without another removal request', async () => {
 api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(409, 'last_binding_requires_membership_end'));
 render(<OrganizationMemberPage />);
 await userEvent.click(await screen.findByRole('button', {name: 'Remove affiliation'}));
 const dialog = await screen.findByRole('dialog');
 await userEvent.click(within(dialog.querySelector('.organization-actions') as HTMLElement).getByRole('button', {name: messages.en.organizations.cancel}));
 await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
 expect(api.removeManagedAffiliation).toHaveBeenCalledOnce();
 expect(screen.getByRole('heading', {name: 'Alice', hidden: true})).toBeInTheDocument();
 expect(routing.push).not.toHaveBeenCalled();
});

it.each([403, 409, 412, 503])('stays on the member page when confirmed removal fails with %s', async status => {
 api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(409, 'last_binding_requires_membership_end')).mockRejectedValueOnce(new OperationsApiError(status, 'request_failed'));
 render(<OrganizationMemberPage />);
 await userEvent.click(await screen.findByRole('button', {name: 'Remove affiliation'}));
 const dialog = await screen.findByRole('dialog');
 await userEvent.click(within(dialog).getByRole('button', {name: 'Remove affiliation'}));
 expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
 expect(api.removeManagedAffiliation).toHaveBeenCalledTimes(2);
 expect(screen.getByRole('heading', {name: 'Alice', hidden: true})).toBeInTheDocument();
 expect(routing.push).not.toHaveBeenCalled();
});

it('clears private details if the read after an entitlement write is forbidden', async () => {
  const code = 'bulletin.general.zh-Hant.access'
  api.getManagedMember.mockResolvedValueOnce({
    memberId: 'member', displayName: 'Alice', email: 'private@example.test',
    entitlementCodes: [code], actions: {manageMembers: true, manageEntitlements: true},
    affiliations: [{id:'aff', orgUnitId:'unit', version:2}]
  }).mockRejectedValueOnce(new OperationsApiError(403, 'forbidden'))
  render(<OrganizationMemberPage />)
  await userEvent.click(await screen.findByRole('switch', {name:'繁體週報下載'}))
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.en.organizations.memberForbidden)
  expect(document.body.innerHTML).not.toMatch(/private@example.test|Alice/)
  expect(screen.queryByRole('switch')).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('link', {name:'Back'})).toHaveAttribute('href', '/en/organizations/unit')
  expect(api.applyManagedEntitlements).toHaveBeenCalledOnce()
})

it.each([409, 412])('does not offer to end membership for an ordinary %i conflict', async status => {
  api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(status, 'conflict'))
  render(<OrganizationMemberPage />)
  await userEvent.click(await screen.findByRole('button', {name: 'Remove affiliation'}))
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.en.organizations.conflict)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.removeManagedAffiliation).toHaveBeenCalledExactlyOnceWith('unit', 'member', 'aff', 2, false, expect.any(String))
})

it('drops final-affiliation confirmation when the opened member changes', async () => {
  api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(409, 'last_binding_requires_membership_end'))
  const view = render(<OrganizationMemberPage />)
  await userEvent.click(await screen.findByRole('button', {name:'Remove affiliation'}))
  expect(await screen.findByRole('dialog')).toHaveTextContent('Alice')
  routing.params = {unitId:'unit', memberId:'second'}
  api.getManagedMember.mockResolvedValue({
    memberId:'second', displayName:'Bob', email:'bob@example.test', affiliations:[],
    entitlementCodes:[], actions:{manageEntitlements:true}
  })
  view.rerender(<OrganizationMemberPage />)
  await screen.findByRole('heading', {name:'Bob'})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.innerHTML).not.toContain('Alice')
  expect(api.removeManagedAffiliation).toHaveBeenCalledExactlyOnceWith('unit','member','aff',2,false,expect.any(String))
})

it('uses the original version when the final affiliation changed on the server', async () => {
  api.removeManagedAffiliation.mockRejectedValueOnce(new OperationsApiError(409, 'last_binding_requires_membership_end'))
    .mockRejectedValueOnce(new OperationsApiError(412, 'conflict'))
  render(<OrganizationMemberPage />)
  await userEvent.click(await screen.findByRole('button', {name:'Remove affiliation'}))
  const dialog = await screen.findByRole('dialog')
  await userEvent.click(within(dialog).getByRole('button', {name:'Remove affiliation'}))
  expect(api.removeManagedAffiliation).toHaveBeenLastCalledWith('unit','member','aff',2,true,expect.any(String))
  expect(within(dialog).getByRole('alert')).toHaveTextContent(messages.en.organizations.conflict)
  expect(routing.push).not.toHaveBeenCalled()
})
