import { describe, expect, test } from 'bun:test'
import { buildPageMeta, paginationQuerySchema, toOffset } from '@/shared/pagination'

describe('pagination', () => {
  test('applies defaults and coerces strings', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 })
    expect(paginationQuerySchema.parse({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50 })
  })

  test('rejects out of range values', () => {
    expect(paginationQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(paginationQuerySchema.safeParse({ page: '0' }).success).toBe(false)
  })

  test('computes offset and meta', () => {
    expect(toOffset({ page: 3, limit: 20 })).toBe(40)
    expect(buildPageMeta({ page: 1, limit: 20 }, 0)).toEqual({ page: 1, limit: 20, total: 0, totalPages: 1 })
    expect(buildPageMeta({ page: 2, limit: 20 }, 41)).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 })
  })
})
