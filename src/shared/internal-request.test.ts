import { describe, expect, test } from 'bun:test'
import { deriveInternalRequestToken, matchesInternalRequestToken } from '@/shared/internal-request'

const secret = 'unit-test-secret-1234'
const knownToken = '842b5233301078cee493a632f600c577f7aebd3d19d8ee1bffcc7ef7e7ce76a6'

describe('internal request token', () => {
  test('derives the hex HMAC-SHA256 of the fixed message', () => {
    expect(deriveInternalRequestToken(secret)).toBe(knownToken)
    expect(deriveInternalRequestToken('another-secret-value')).not.toBe(knownToken)
  })

  test('accepts only the exact token', () => {
    expect(matchesInternalRequestToken(knownToken, knownToken)).toBe(true)
    expect(matchesInternalRequestToken(knownToken, knownToken.toUpperCase())).toBe(false)
    expect(matchesInternalRequestToken(knownToken, `${knownToken.slice(0, -1)}0`)).toBe(false)
  })

  test('rejects missing and wrong-length tokens without throwing', () => {
    expect(matchesInternalRequestToken(knownToken, undefined)).toBe(false)
    expect(matchesInternalRequestToken(knownToken, '')).toBe(false)
    expect(matchesInternalRequestToken(knownToken, knownToken.slice(0, 32))).toBe(false)
    expect(matchesInternalRequestToken(knownToken, `${knownToken}00`)).toBe(false)
  })
})
