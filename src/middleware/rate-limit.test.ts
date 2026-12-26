import { describe, expect, it } from 'bun:test'
import { env } from '@/config/env'
import { isAdminApiPath } from '@/middleware/rate-limit'
import { deriveInternalRequestToken, INTERNAL_REQUEST_HEADER } from '@/shared/internal-request'
import { createTestApp } from '@/testing/app'

const { request } = createTestApp()

const remainingFrom = (header: unknown): number => {
  const match = typeof header === 'string' ? /\br=(\d+)/.exec(header) : null
  if (!match?.[1]) throw new Error(`Missing rate limit header: ${String(header)}`)
  return Number(match[1])
}

describe('rate limit routing', () => {
  it('treats admin API paths as admin traffic', () => {
    expect(isAdminApiPath('/admin')).toBe(true)
    expect(isAdminApiPath('/admin/session')).toBe(true)
    expect(isAdminApiPath('/admin/dashboard/summary')).toBe(true)
  })

  it('keeps public and customer paths on the global IP limit', () => {
    expect(isAdminApiPath('/packages')).toBe(false)
    expect(isAdminApiPath('/me')).toBe(false)
    expect(isAdminApiPath('/administrator')).toBe(false)
  })
})

describe('global API rate limit for the site server', () => {
  it('still counts requests that carry a wrong internal token', async () => {
    const wrongToken = deriveInternalRequestToken('not-the-shared-revalidate-secret')
    const first = await request.get('/api/v1/auth/config').set(INTERNAL_REQUEST_HEADER, wrongToken)
    const second = await request.get('/api/v1/auth/config').set(INTERNAL_REQUEST_HEADER, wrongToken)
    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(remainingFrom(second.headers.ratelimit)).toBeLessThan(remainingFrom(first.headers.ratelimit))
  })

  it('skips the global limit for requests signed with the shared secret', async () => {
    const validToken = deriveInternalRequestToken(env.REVALIDATE_SECRET)
    const trusted = await request.get('/api/v1/auth/config').set(INTERNAL_REQUEST_HEADER, validToken)
    expect(trusted.status).toBe(200)
    expect(trusted.headers.ratelimit).toBeUndefined()

    const untrusted = await request.get('/api/v1/auth/config')
    expect(untrusted.headers.ratelimit).toBeDefined()
  })
})
