import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubFetch(response: Partial<Response> & { json: () => Promise<unknown> }) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, ...response }))
}

describe('api request handling', () => {
  it('returns parsed JSON payloads', async () => {
    stubFetch({ json: async () => ({ entries: [{ rank: 1 }] }) })
    await expect(api.leaderboard('demo')).resolves.toEqual({ entries: [{ rank: 1 }] })
  })

  it('throws when a 200 response is unreadable instead of returning null', async () => {
    stubFetch({ json: async () => { throw new SyntaxError('Unexpected token <') } })
    await expect(api.leaderboard('demo')).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'INVALID_RESPONSE',
    })
  })

  it('surfaces structured backend errors', async () => {
    stubFetch({
      ok: false,
      status: 409,
      json: async () => ({ error: { code: 'CONFLICT', message: 'Already exists' } }),
    })
    await expect(api.leaderboard('demo')).rejects.toBeInstanceOf(ApiError)
    await expect(api.leaderboard('demo')).rejects.toMatchObject({ status: 409, code: 'CONFLICT', message: 'Already exists' })
  })
})
