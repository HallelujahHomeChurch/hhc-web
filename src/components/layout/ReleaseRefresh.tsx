'use client'

import {useEffect} from 'react'
import {monitorReleaseRefresh, releaseRequest} from '@/lib/release-refresh'

export function ReleaseRefresh() {
  useEffect(() => {
    // Read the build tag inlined into this bundle. LocaleDocument does not
    // expose Next's data-dpl-id attribute on every HTML response.
    const current = process.env.NEXT_PUBLIC_HHC_RELEASE_ID
    if (!current) return
    return monitorReleaseRefresh({current,
      blocked: () => /^\/oauth\/callback(?:\/|$)/.test(location.pathname),
      async read(signal) {
        const response = await releaseRequest('/version', signal)
        if (response.ok && response.headers.get('Content-Type')?.startsWith('application/json')) {
          const {version} = await response.json()
          return typeof version === 'string' && /^[a-f0-9]{40}$/.test(version) ? version : undefined
        }
        if (response.status !== 404) return
        // One normal rollback may restore an image that has deployment-tagged HTML but no route handler.
        const help = await releaseRequest('/zh-Hant/help/account', signal)
        if (!help.ok || !help.headers.get('Content-Type')?.startsWith('text/html')) return
        const html = await help.text()
        return html.match(/<html\b[^>]*\bdata-dpl-id="([a-f0-9]{40})"/)?.[1]
          ?? html.match(/<script\b[^>]*\bsrc="\/_next\/static\/[^"?]+\.js\?dpl=([a-f0-9]{40})"/)?.[1]
      },
    })
  }, [])
  return null
}
