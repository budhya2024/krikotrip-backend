import { describe, expect, it } from 'bun:test'
import { isAdminApiPath } from '@/middleware/rate-limit'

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
