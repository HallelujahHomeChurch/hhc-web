import {afterEach, expect, it, vi} from 'vitest'
import {GET} from './route'

afterEach(() => vi.unstubAllEnvs())

it('reports only the build tag and disallows caching', async () => {
  const version = 'a'.repeat(40)
  vi.stubEnv('NEXT_PUBLIC_HHC_RELEASE_ID', version)
  const response = GET()
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toEqual({version})
})

it('does not advertise a missing or malformed tag', () => {
  vi.stubEnv('NEXT_PUBLIC_HHC_RELEASE_ID', 'invalid')
  expect(GET().status).toBe(404)
})
