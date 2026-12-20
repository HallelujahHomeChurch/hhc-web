'use client'
import {OrganizationDirectorySkeleton, OrganizationRowsSkeleton} from './OrganizationLoading'

import { Button, DataTableFrame, Dialog,  Switch } from '@hallelujahhomechurch/ui'
import { ChevronRight, FolderPlus, Pencil, Send, UserRoundPlus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { organizationHref } from './routes'

import { useOrganizationApi } from './context'
import { useOrganizationMessages } from './context'
import type { EntitlementCode, ManagedJoinCandidate, ManagedMemberPage, ManagedResponsibility, ManagedResponsibilityCandidate, ManagedUnitFolder } from './api'
import { OrganizationNotificationDialog } from './OrganizationNotificationDialog'
import { isForbidden, managedEntitlementCodes, managedEntitlementLabels, useManagedMutation } from './organization-state'

export type OrganizationSearchStatus = { unitId: string; available: boolean }

export function OrganizationUnitPage({ searchQuery = '', onSearchAvailabilityChange }: {
  searchQuery?: string
  onSearchAvailabilityChange?: (status: OrganizationSearchStatus) => void
} = {}) {
  const { unitId = '' } = useParams<{ unitId: string; memberId: string }>()
  return <UnitFolder key={unitId} unitId={unitId} query={searchQuery} onSearchAvailabilityChange={onSearchAvailabilityChange} />
}

function UnitFolder({ unitId, query, onSearchAvailabilityChange }: {
  unitId: string
  query: string
  onSearchAvailabilityChange?: (status: OrganizationSearchStatus) => void
}) {
  const { operationsApi } = useOrganizationApi()
  const { locale, messages: { organizations: t, site } } = useOrganizationMessages()
  const [folder, setFolder] = useState<ManagedUnitFolder | null>(null)
  const [members, setMembers] = useState<ManagedMemberPage | null>(null)
  const [memberScope,setMemberScope] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<'forbidden' | 'failed' | null>(null)
  const [dialog, setDialog] = useState<'add' | 'child' | 'settings' | 'notification' | null>(null)
  const [candidateQuery, setCandidateQuery] = useState('')
  const [admissionCodes, setAdmissionCodes] = useState<EntitlementCode[]>([])
  const [candidateLookup, setCandidateLookup] = useState<{ email: string } | null>(null)
  const [candidates, setCandidates] = useState<ManagedJoinCandidate[]>([])
  const [candidateLoading, setCandidateLoading] = useState(false)
  const [candidateError, setCandidateError] = useState(false)
  const [responsibilityQuery, setResponsibilityQuery] = useState('')
  const [responsibilityCandidates, setResponsibilityCandidates] = useState<ManagedResponsibilityCandidate[]>([])
  const [responsibilities, setResponsibilities] = useState<ManagedResponsibility[]>([])
  const [selfMemberId, setSelfMemberId] = useState<string | null>(null)
  const [responsibilityError, setResponsibilityError] = useState(false)
  const { mutate, pending, error } = useManagedMutation()
  const refresh = () => setRevision(value => value + 1)
  const [dialogDenied, setDialogDenied] = useState(false)
  const closeDeniedDialog = useCallback(() => {
    setDialog(null)
    setDialogDenied(true)
    setCandidateQuery('')
    setCandidateLookup(null)
    setCandidates([])
    setAdmissionCodes([])
    setResponsibilityQuery('')
    setResponsibilityCandidates([])
    setResponsibilities([])
    setSelfMemberId(null)
  }, [])

  const requestedMemberScope = `${unitId}:${search}:${page}`
  const visibleMembers = memberScope === requestedMemberScope ? members : null

  useEffect(() => {
    if (query.trim() === search) return
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1) }, 250)
    return () => window.clearTimeout(timer)
  }, [query, search])
  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) { setLoading(true); setLoadError(null) } })
    void (async () => {
      try {
        const nextFolder = await operationsApi.getManagedUnit(unitId, controller.signal)
        if (controller.signal.aborted) return
        // Apply revoked actions before the slower roster response arrives.
        setFolder(current => current ? nextFolder : null)
        const nextMembers = nextFolder.unit.status === 'archived' ? { items: [], page: 1 } : await operationsApi.listManagedMembers(unitId, search, page, controller.signal, false)
        if (!controller.signal.aborted) { setFolder(nextFolder); setMembers(nextMembers); setMemberScope(requestedMemberScope) }
      } catch (reason) {
        if (!controller.signal.aborted) {
          setFolder(null); setMembers(null)
          setLoadError(isForbidden(reason) ? 'forbidden' : 'failed')
        }
      } finally { if (!controller.signal.aborted) setLoading(false) }
    })()
    return () => controller.abort()
  }, [operationsApi, page, search, unitId, revision, requestedMemberScope])

  useEffect(() => {
    onSearchAvailabilityChange?.({ unitId, available: Boolean(folder && folder.unit.status === 'active' && !loadError) })
  }, [folder, loadError, onSearchAvailabilityChange, unitId])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) { setCandidates([]); setCandidateError(false); setCandidateLoading(dialog === 'add' && Boolean(candidateLookup)) } })
    if (dialog !== 'add' || !folder?.actions.manageMembers || !candidateLookup) return () => controller.abort()
    void operationsApi.searchManagedCandidates(unitId, candidateLookup.email, controller.signal)
      .then(value => { if (!controller.signal.aborted) setCandidates(value) })
      .catch(reason => {
        if (controller.signal.aborted) return
        if (isForbidden(reason)) closeDeniedDialog()
        else setCandidateError(true)
      })
      .finally(() => { if (!controller.signal.aborted) setCandidateLoading(false) })
    return () => controller.abort()
  }, [candidateLookup, closeDeniedDialog, dialog, folder?.actions.manageMembers, operationsApi, unitId])

  useEffect(() => {
    if (dialog !== 'settings' || !folder?.actions.manageResponsibilities) return
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) { setResponsibilityError(false); setResponsibilities([]); setSelfMemberId(null) } })
    void Promise.all([
      operationsApi.listManagedResponsibilities(unitId, controller.signal),
      operationsApi.getMyAccess(controller.signal),
    ])
      .then(([value, access]) => {
        if (!access.memberId) throw new Error('Missing current member identity')
        if (!controller.signal.aborted) { setResponsibilities(value); setSelfMemberId(access.memberId) }
      })
      .catch(reason => {
        if (controller.signal.aborted) return
        if (isForbidden(reason)) closeDeniedDialog()
        else setResponsibilityError(true)
      })
    return () => controller.abort()
  }, [closeDeniedDialog, dialog, folder?.actions.manageResponsibilities, operationsApi, revision, unitId])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => { if (!controller.signal.aborted) setResponsibilityCandidates([]) })
    if (dialog !== 'settings' || !folder?.actions.manageResponsibilities || [...responsibilityQuery.trim()].length < 2) return () => controller.abort()
    queueMicrotask(() => { if (!controller.signal.aborted) setResponsibilityError(false) })
    const timer = window.setTimeout(() => {
      void operationsApi.listResponsibilityCandidates(unitId, responsibilityQuery.trim(), controller.signal)
        .then(value => { if (!controller.signal.aborted) setResponsibilityCandidates(value) })
        .catch(reason => {
          if (controller.signal.aborted) return
          if (isForbidden(reason)) closeDeniedDialog()
          else setResponsibilityError(true)
        })
    }, 250)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [closeDeniedDialog, dialog, folder?.actions.manageResponsibilities, operationsApi, responsibilityQuery, unitId])

  async function run(signature: unknown, execute: (key: string) => Promise<unknown>, done?: () => void) {
    if (await mutate(JSON.stringify(signature), async key => {
      try { return await execute(key) }
      catch (reason) {
        if (isForbidden(reason)) closeDeniedDialog()
        throw reason
      }
    })) { done?.(); refresh() }
  }
  const dialogAllowed = dialog === 'add' ? folder?.actions.manageMembers
    : dialog === 'child' ? folder?.actions.createChild
    : dialog === 'settings' ? folder?.actions.editUnit
    : dialog === 'notification' ? folder?.actions.sendNotifications
    : true
  if (dialog && !dialogAllowed) {
    if (folder) closeDeniedDialog()
    else setDialog(null)
  } else if (dialog && dialogDenied) setDialogDenied(false)

  const errorText = error === 'conflict' ? t.conflict : t.requestFailed
  const mutationError = error && error !== 'forbidden' ? <p className="form-error" role="alert">{errorText}</p> : null
  if (!folder && loading) return <OrganizationDirectorySkeleton label={t.loading}/>
  if (!folder) return <section className="organization-document"><p className="form-error" role="alert">{loadError === 'forbidden' ? t.forbidden : t.loadFailed}</p><Button onPress={refresh}>{t.retry}</Button></section>
  const canManageMembers = folder.actions.manageMembers || folder.actions.manageEntitlements
  const canReadEmail = Boolean(canManageMembers)
  const selectedCodes = folder.actions.manageEntitlements
    ? admissionCodes.filter(code => folder.unit.effectiveGrantableEntitlementCodes?.includes(code)).sort()
    : []
  const unitRows = folder.children.filter(child => !search || child.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  const memberRows = visibleMembers?.items ?? []
  const childKinds = folder.unit.kind === 'church' ? ['family', 'fellowship'] as const : folder.unit.kind === 'family' ? ['small_group'] as const : []
  const columnCount = 2 + (canReadEmail ? 1 : 0) + (childKinds.length ? 1 : 0) + (canManageMembers ? 1 : 0)
  const isReadOnlyRoster = columnCount === 2 && !Object.values(folder.actions).some(Boolean)
  const close = (open: boolean) => { if (!open && !pending) { setDialog(null); setAdmissionCodes([]) } }

  return <section className="organization-document organization-page organization-folder-page">
    <h1 className="sr-only">{folder.unit.name}</h1>
    <header className="organization-folder-header">
    <div className="organization-location">
    <nav aria-label={t.title} className="organization-breadcrumb">
      <Link href={organizationHref(locale, "/organizations")}>{t.title}</Link>
      {folder.breadcrumb.map(item => <span key={item.id}><ChevronRight size={14} aria-hidden="true" /><Link href={organizationHref(locale, '/organizations/' + item.id)}>{item.name}</Link></span>)}
      <span aria-current="page"><ChevronRight size={14} aria-hidden="true" />{folder.unit.name}</span>
    </nav>
    </div>
      <div className="organization-actions">
        {folder.actions.editUnit ? <Button className="organization-settings" aria-label={t.settings} variant="outline" isDisabled={loading} onPress={() => setDialog('settings')}><Pencil size={18} aria-hidden="true" /><span className="organization-action-label">{t.edit}</span></Button> : null}
        {folder.actions.manageMembers ? <Button variant="outline" aria-label={t.addMember} isDisabled={loading || pending} onPress={() => { setCandidateQuery(''); setCandidateLookup(null); setAdmissionCodes([]); setDialog('add') }}><UserRoundPlus size={18} aria-hidden="true" /><span className="organization-action-label">{t.addMember}</span></Button> : null}
        {folder.actions.createChild && childKinds.length ? <Button variant="outline" aria-label={t.createChild} isDisabled={loading || pending} onPress={() => setDialog('child')}><FolderPlus size={18} aria-hidden="true" /><span className="organization-action-label">{t.unitButton}</span></Button> : null}
        {folder.actions.sendNotifications ? <Button aria-label={site.notifications} isDisabled={loading} onPress={() => setDialog('notification')}><Send size={17} aria-hidden="true" /><span className="organization-action-label">{site.notifications}</span></Button> : null}
      </div>
    </header>
    {dialogDenied ? <p className="form-error" role="alert">{t.forbidden}</p> : null}
    {!dialog && !dialogDenied ? mutationError : null}
    <div className="organization-directory">
        <DataTableFrame footer={<div className="organization-section-heading organization-pagination">
          <span className="muted-copy" role="status">{loading ? t.refreshing : t.members + ' · ' + page}</span>
          <div className="organization-actions"><Button size="sm" isDisabled={page === 1 || loading || pending} variant="ghost" onPress={() => setPage(value => value - 1)}>{t.previous}</Button><Button size="sm" isDisabled={!visibleMembers?.nextPage || loading || pending} variant="ghost" onPress={() => setPage(value => value + 1)}>{t.next}</Button></div>
        </div>}>
          <table role="table" className={`organization-table${canManageMembers ? ' organization-table--managed' : ''}${isReadOnlyRoster ? ' organization-table--readonly' : ''}`} aria-label={t.directory} aria-busy={loading}>
            <thead role="rowgroup"><tr role="row"><th scope="col">{t.name}</th>{canReadEmail ? <th scope="col" className="organization-email">{t.email}</th> : null}<th scope="col" className="organization-type-cell">{t.type}</th>{childKinds.length ? <th scope="col" className="organization-unit-kind-cell">{t.unitKind}</th> : null}{canManageMembers ? <th scope="col" className="organization-row-action"><span className="sr-only">{t.manage}</span></th> : null}</tr></thead>
            <tbody role="rowgroup">
              {loading&&!visibleMembers?<OrganizationRowsSkeleton columns={columnCount}/>:null}
              {unitRows.map(child => <tr role="row" className="organization-folder-row" key={child.id}>
                <td><Link className="organization-row-link" href={organizationHref(locale, '/organizations/' + child.id)}><span>{child.name}</span></Link></td>
                {canReadEmail ? <td className="organization-email">{child.email || '—'}</td> : null}<td className="organization-type-cell">{t.unitButton}</td>{childKinds.length ? <td className="organization-unit-kind-cell">{t[child.kind]}</td> : null}
                {canManageMembers ? <td className="organization-row-action"><Link className="organization-icon-action" aria-label={t.view + ' ' + child.name} href={organizationHref(locale, '/organizations/' + child.id)}><Pencil size={16} aria-hidden="true" /></Link></td> : null}
              </tr>)}
              {memberRows.map(member => {
                const name = member.displayName?.trim() || t.unnamed
                const href = organizationHref(locale, '/organizations/' + unitId + '/members/' + member.memberId)
                return <tr role="row" key={member.memberId}>
                  <td>{canManageMembers ? <Link className="organization-row-link" href={href}><span>{name}</span></Link> : <span>{name}</span>}</td>
                  {canReadEmail ? <td className="organization-email">{member.email}</td> : null}
                  <td className="organization-type-cell">{member.isResponsible === true ? t.responsibility : t.memberButton}</td>
                  {childKinds.length ? <td className="organization-unit-kind-cell" /> : null}
                  {canManageMembers ? <td className="organization-row-action">
                    <Link className="organization-icon-action" title={t.manage} aria-label={t.entitlements + ' ' + name} href={href}><Pencil size={16} aria-hidden="true" /></Link>
                  </td> : null}
                </tr>
              })}
              {!loading && !memberRows.length && !unitRows.length ? <tr><td colSpan={columnCount} className="organization-empty">{search ? t.noResults : t.noMembers}</td></tr> : null}
            </tbody>
          </table>
        </DataTableFrame>
    </div>
    {folder.actions.manageMembers ? <Dialog isOpen={dialog === 'add'} onOpenChange={close} title={t.addMember} closeLabel={t.cancel}>
      <div className="organization-dialog-stack">{mutationError}<p className="muted-copy">{t.admissionHint}</p>
        <form className="organization-dialog-stack" onSubmit={event => { event.preventDefault(); setCandidateLookup({ email: candidateQuery.trim() }) }}>
          <label>{t.searchAccounts}<input className="organization-input" type="email" required maxLength={200} aria-describedby="candidate-email-hint" disabled={pending} value={candidateQuery} onChange={event => { setCandidateQuery(event.target.value); setCandidateLookup(null); setCandidates([]) }} /></label>
          <p className="muted-copy" id="candidate-email-hint">{t.fullEmailHint}</p>
          <Button type="submit" isDisabled={pending || candidateLoading}>{t.searchAction}</Button>
        </form>
        <p className="muted-copy" role="status">{candidateLoading ? t.refreshing : candidateLookup && !candidates.length && !candidateError ? t.noResults : ''}</p>
        {candidateError ? <p className="form-error" role="alert">{t.loadFailed}</p> : null}
        {folder.actions.manageEntitlements && folder.unit.effectiveGrantableEntitlementCodes?.length ? <fieldset className="organization-entitlement-options" disabled={pending}>
          <legend>{t.admissionEntitlements}</legend><p className="muted-copy">{t.admissionEntitlementsHint}</p>
          {managedEntitlementCodes.filter(code => folder.unit.effectiveGrantableEntitlementCodes?.includes(code)).map(code => <Switch key={code}
            label={code === 'video.meeting-recordings.access' ? t.video : managedEntitlementLabels[managedEntitlementCodes.indexOf(code)]}
            isSelected={admissionCodes.includes(code)} isDisabled={pending}
            onChange={selected => setAdmissionCodes(current => selected ? [...current, code] : current.filter(value => value !== code))} />)}
        </fieldset> : null}
        <ul className="organization-list">{candidates.map(candidate => <li key={candidate.account.accountUserId}><span>{candidate.account.displayName || candidate.account.email}<small>{candidate.account.email}</small></span><Button isDisabled={pending || candidate.state !== 'available'} size="sm" onPress={() => void run(['admit', unitId, candidate.account.accountUserId, selectedCodes], key => operationsApi.admitManagedMember(unitId, candidate.account.accountUserId, key, selectedCodes), () => { setCandidateQuery(''); setDialog(null) })}>{candidate.state === 'available' ? t.addMember : t.alreadyJoined}</Button></li>)}</ul>
      </div>
    </Dialog> : null}
    {folder.actions.createChild ? <Dialog isOpen={dialog === 'child'} onOpenChange={close} title={t.createChild} closeLabel={t.cancel}>
      {mutationError}{dialog === 'child' ? <UnitForm kinds={childKinds} labels={t} pending={pending} onSubmit={(kind, name, email) => void run(['child', kind, name, email], key => operationsApi.createManagedChild(unitId, { kind, name, email: email || undefined }, key), () => setDialog(null))} /> : null}
    </Dialog> : null}
    {folder.actions.editUnit ? <Dialog isOpen={dialog === 'settings'} onOpenChange={close} title={t.settings} closeLabel={t.cancel}>
      <div className="organization-dialog-stack">{mutationError}
        {dialog === 'settings' ? <UnitForm key={folder.unit.version} labels={t} pending={pending} name={folder.unit.name} email={folder.unit.email}
          policy={folder.unit.grantableEntitlementCodes} effectivePolicy={folder.unit.effectiveGrantableEntitlementCodes}
          policyEditable={folder.actions.manageEntitlementPolicy && typeof folder.unit.inheritsGrantableEntitlements === 'boolean' && Array.isArray(folder.unit.grantableEntitlementCodes)}
          parentPolicy={folder.breadcrumb.at(-1)?.effectiveGrantableEntitlementCodes ?? (folder.unit.inheritsGrantableEntitlements ? folder.unit.effectiveGrantableEntitlementCodes : [])}
          inheritsPolicy={folder.unit.inheritsGrantableEntitlements} hasParent={Boolean(folder.unit.parentId)}
          onSubmit={(_kind, name, email, codes, inherits) => void run(['edit', folder.unit.version, name, email, codes, inherits], key => operationsApi.updateManagedUnit(unitId, folder.unit.version, { name, email, ...(inherits !== undefined ? { inheritsGrantableEntitlements: inherits } : {}), ...(codes ? { grantableEntitlementCodes: codes } : {}) }, key))} /> : null}
        {folder.actions.manageResponsibilities ? <section className="organization-dialog-stack"><h3>{t.responsibilities}</h3>
          <label>{t.searchMembers}<input className="organization-input" type="search" value={responsibilityQuery} disabled={pending} maxLength={200} onChange={event => setResponsibilityQuery(event.target.value)} /></label>
          <p className="muted-copy">{t.searchHint}</p>
          {responsibilityError ? <p className="form-error" role="alert">{t.loadFailed}</p> : null}
          <ul className="organization-list">
            {responsibilityCandidates.filter(candidate => !responsibilities.some(value => value.memberId === candidate.memberId)).map(candidate => <li key={candidate.memberId}><span>{candidate.displayName}<small>{candidate.email}</small></span><Button size="sm" isDisabled={pending} onPress={() => void run(['assign', candidate.memberId], key => operationsApi.assignManagedResponsibility(unitId, candidate.memberId, key), () => setResponsibilityQuery(''))}>{t.assign}</Button></li>)}
            {responsibilities.map(value => <li key={value.id}><span>{value.displayName}{value.memberId === selfMemberId ? ` (${t.you})` : ''}<small>{value.email}</small></span>{value.memberId !== selfMemberId ? <Button size="sm" variant="secondary" isDisabled={pending} onPress={() => void run(['revoke', value.id, value.version], key => operationsApi.revokeManagedResponsibility(unitId, value.id, value.version, key))}>{t.revoke}</Button> : null}</li>)}
          </ul>
        </section> : null}
      </div>
    </Dialog> : null}
    {dialog === 'notification' && folder.actions.sendNotifications ? <OrganizationNotificationDialog isOpen unitId={unitId} onForbidden={closeDeniedDialog} onOpenChange={open => { if (!open) setDialog(null) }} /> : null}
  </section>
}

function UnitForm({ kinds, labels, pending, name: initialName = '', email: initialEmail = '', policy, effectivePolicy, inheritsPolicy = false, hasParent = false, parentPolicy = [], policyEditable = false, onSubmit }: {
  kinds?: readonly ('family' | 'small_group' | 'fellowship')[]; labels: Record<string, string>; pending: boolean; name?: string; email?: string
  policy?: EntitlementCode[]; effectivePolicy?: EntitlementCode[]; inheritsPolicy?: boolean; hasParent?: boolean; parentPolicy?: EntitlementCode[]; policyEditable?: boolean
  onSubmit: (kind: 'family' | 'small_group' | 'fellowship', name: string, email: string, codes?: EntitlementCode[], inherits?: boolean) => void
}) {
  const [kind, setKind] = useState(kinds?.[0] ?? 'family')
  const [name, setName] = useState(initialName)
  const [email, setEmail] = useState(initialEmail)
  const [codes, setCodes] = useState<EntitlementCode[]>(inheritsPolicy ? effectivePolicy ?? [] : policy ?? [])
  const [inherits, setInherits] = useState(inheritsPolicy)
  const previewPolicy = inherits ? parentPolicy : codes
  const policyChanged = policyEditable && (inherits !== inheritsPolicy || (!inherits && (codes.length !== policy?.length || codes.some(code => !policy?.includes(code)))))
  return <form className="organization-dialog-stack" onSubmit={event => { event.preventDefault(); if (name.trim()) onSubmit(kind, name.trim(), email.trim(), policyChanged && !inherits ? codes : undefined, policyChanged ? inherits : undefined) }}>
    <fieldset disabled={pending} className="organization-dialog-stack">
      {kinds ? <label>{labels.kind}<select className="organization-input" value={kind} onChange={event => setKind(event.target.value as typeof kind)}>{kinds.map(value => <option key={value} value={value}>{labels[value]}</option>)}</select></label> : null}
      <label>{labels.name}<input className="organization-input" required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>{labels.email}<input className="organization-input" type="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></label>
      {policyEditable && Array.isArray(policy) ? <fieldset className="organization-dialog-stack"><legend>{labels.policyTitle}</legend>
        <p className="muted-copy">{labels.policyHelp}</p>
        {hasParent ? <Switch label={labels.inheritPolicy} isSelected={inherits} isDisabled={pending} onChange={setInherits} /> : null}
        {managedEntitlementCodes.map((code,index) => <Switch key={code} label={index === 3 ? labels.video : managedEntitlementLabels[index]} isSelected={previewPolicy.includes(code)} isDisabled={pending || inherits} onChange={selected => setCodes(current => selected ? [...current,code] : current.filter(value => value !== code))} />)}
        <p className="muted-copy">{labels.effectivePolicy}: {(policyChanged ? previewPolicy : effectivePolicy)?.length ? (policyChanged ? previewPolicy : effectivePolicy)!.map(code => code === 'video.meeting-recordings.access' ? labels.video : managedEntitlementLabels[managedEntitlementCodes.indexOf(code)]).join(' · ') : labels.noEntitlements}</p>
      </fieldset> : null}
      <Button type="submit" isDisabled={pending || !name.trim()}>{labels.save}</Button>
    </fieldset>
  </form>
}
