import { describe, expect, it } from 'bun:test'
import { AppError } from '@/shared/errors'
import { toAppError } from './error-handler'

const driverError = (code: string) => Object.assign(new Error('driver error'), { code })
const wrappedQueryError = (code: string) => Object.assign(new Error('Failed query'), { cause: driverError(code) })

describe('toAppError', () => {
  it('maps database constraint errors to client errors, including wrapped ones', () => {
    expect(toAppError(wrappedQueryError('23505')).code).toBe('CONFLICT')
    expect(toAppError(wrappedQueryError('23503')).code).toBe('BAD_REQUEST')
    expect(toAppError(driverError('22P02')).code).toBe('BAD_REQUEST')
    expect(toAppError(driverError('22003')).code).toBe('BAD_REQUEST')
  })

  it('maps an empty update to a bad request', () => {
    expect(toAppError(new Error('No values to set')).message).toBe('Nothing to update')
  })

  it('keeps app errors and treats unknown errors as internal', () => {
    const notFound = new AppError('NOT_FOUND', 'Missing')
    expect(toAppError(notFound)).toBe(notFound)
    expect(toAppError(driverError('40001')).code).toBe('INTERNAL')
    expect(toAppError(new Error('boom')).code).toBe('INTERNAL')
  })
})
