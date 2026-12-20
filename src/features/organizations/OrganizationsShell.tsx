'use client'
import {useCallback, useState, type ReactNode} from 'react'
import {usePathname} from 'next/navigation'
import {useAccountIdentity, useOrganizationsAccess} from '@/components/layout/AccountControl'
import {SiteHeader} from '@/components/layout/SiteHeader'
import {SiteFooter} from '@/components/layout/SiteFooter'
import {AboutHero} from '@/components/about/AboutHero'
import type {Locale} from '@/i18n/locales'
import type {SiteLayout} from '@/features/site-layout/types'
import {OrganizationsGate} from './OrganizationsGate'
import {OrganizationsSearchContext} from './OrganizationsSearch'
import {OrganizationRootsSkeleton,OrganizationDirectorySkeleton,OrganizationMemberSkeleton} from './OrganizationLoading'
import type {OrganizationMessages} from './messages'
import './organizations.css'

export function OrganizationsShell({locale, layout, messages, heroTitle, heroSubtitle, children}: {locale: Locale; layout: SiteLayout; messages: OrganizationMessages; heroTitle: string; heroSubtitle: string; children: ReactNode}) {
  const pathname = usePathname()
  const owner = useAccountIdentity()
  const access = useOrganizationsAccess()
  const scope = `${owner}:${pathname}`
  const root = `/${locale}/organizations`
  const unitId = pathname.startsWith(`${root}/`) && pathname.slice(root.length + 1).split('/').length === 1 ? pathname.slice(root.length + 1) : ''
  const [search, setSearch] = useState({scope, query: '', available: false})
  // Drop the previous draft even if the next account never types anything.
  if (search.scope !== scope) setSearch({scope, query: '', available: false})
  const setAvailable = useCallback((status: {unitId: string; available: boolean}) => {
    if (status.unitId === unitId) setSearch(previous => previous.scope === scope && previous.available !== status.available
      ? {...previous, available: status.available} : previous)
  }, [scope, unitId])
  const setQuery = (query: string) => setSearch(previous => previous.scope === scope ? {...previous, query} : previous)
  const available = access.status === 'allowed' && Boolean(unitId) && search.available
  return <OrganizationsSearchContext.Provider value={{query: search.query, setQuery, available, setAvailable}}>
    <SiteHeader layout={layout} locale={locale} pathname={pathname} />
    <OrganizationsGate locale={locale} messages={messages} loadingFallback={pathname===root?<OrganizationRootsSkeleton label={messages.organizations.loading}/>:pathname.includes('/members/')?<OrganizationMemberSkeleton label={messages.organizations.loading}/>:<OrganizationDirectorySkeleton label={messages.organizations.loading}/>}>
      <main className="organizations">
        {pathname === root ? <AboutHero compact locale={locale} imageUrl={layout.bannerImageUrl} title={heroTitle} subtitle={heroSubtitle} /> : null}
        <div className="organizations-main">{children}</div>
      </main>
    </OrganizationsGate>
    <SiteFooter layout={layout} locale={locale} pathname={pathname} />
  </OrganizationsSearchContext.Provider>
}
