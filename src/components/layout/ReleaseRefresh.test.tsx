import {render} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {ReleaseRefresh} from './ReleaseRefresh'
import {monitorReleaseRefresh} from '@/lib/release-refresh'

vi.mock('@/lib/release-refresh', async importOriginal => ({...await importOriginal<typeof import('@/lib/release-refresh')>(), monitorReleaseRefresh: vi.fn()}))

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('starts with the build ID even on a locale document without DOM version attributes', async () => {
  const current = 'a'.repeat(40)
  const served = 'b'.repeat(40)
  vi.stubEnv('NEXT_PUBLIC_HHC_RELEASE_ID', current)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({version: served})))
  expect(document.documentElement.hasAttribute('data-dpl-id')).toBe(false)
  render(<ReleaseRefresh />)
  const options = vi.mocked(monitorReleaseRefresh).mock.calls[0]?.[0]
  expect(options?.current).toBe(current)
  expect(await options?.read(new AbortController().signal)).toBe(served)
})

it('recognizes an older Website image from its tagged script if the probe route is absent', async () => {
  const served = 'b'.repeat(40)
  vi.stubEnv('NEXT_PUBLIC_HHC_RELEASE_ID', 'a'.repeat(40))
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, {status: 404})).mockResolvedValueOnce(
    new Response(`<html lang="zh-Hant"><script src="/_next/static/chunks/abcd.js?dpl=${served}"></script></html>`, {headers: {'Content-Type': 'text/html'}}),
  )
  vi.stubGlobal('fetch', fetch)
  render(<ReleaseRefresh />)
  const options = vi.mocked(monitorReleaseRefresh).mock.calls[0]?.[0]
  expect(await options?.read(new AbortController().signal)).toBe(served)
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['/version', '/zh-Hant/help/account'])
})
