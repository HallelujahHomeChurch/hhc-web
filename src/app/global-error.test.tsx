import { render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const captureException = vi.hoisted(() => vi.fn())
vi.mock('@sentry/nextjs', () => ({captureException}))

import GlobalError from './global-error'

afterEach(() => vi.clearAllMocks())

describe('global error boundary', () => {
  it('reports the supplied render error', async () => {
    const error = new Error('render failed')

    render(<GlobalError error={error} reset={vi.fn()} />)

    await waitFor(() => expect(captureException).toHaveBeenCalledWith(error))
  })
})

it.each([
  ['/zh-Hant', '再試一次'], ['/zh-Hans', '重试'], ['/en', 'Try again'],
  ['/registrations/ja', '再試行'], ['/ko', '다시 시도']
])('can retry without a provider at %s', (path, label) => {
  const reset = vi.fn()
  history.replaceState(null, '', path)
  try {
    const view = render(<GlobalError error={new Error()} reset={reset} />)
    view.getByRole('button', {name: label}).click()
    expect(reset).toHaveBeenCalledOnce()
  } finally {
    history.replaceState(null, '', '/')
  }
})
