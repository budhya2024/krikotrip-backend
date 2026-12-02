import { describe, expect, it } from 'bun:test'
import {
  EMAIL_CODE_RESEND_COOLDOWN_MS,
  emailCodeMatches,
  generateEmailCode,
  generateRefreshToken,
  hashEmailCode,
  hashRefreshToken,
  isEmailDeliveryEnabled,
  isWithinResendCooldown,
  normalizeEmail,
} from './auth.policy'

describe('auth policy (M18-B1)', () => {
  it('generates six-digit codes', () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      expect(generateEmailCode()).toMatch(/^\d{6}$/)
    }
  })

  it('binds code hashes to the email, purpose and secret', () => {
    const base = { email: 'Asha@Example.com', purpose: 'sign_in' as const, code: '123456' }
    const hash = hashEmailCode('secret-one', base)
    expect(emailCodeMatches(hash, hashEmailCode('secret-one', { ...base, email: ' asha@example.com ' }))).toBe(true)
    expect(emailCodeMatches(hash, hashEmailCode('secret-one', { ...base, purpose: 'reset_password' }))).toBe(false)
    expect(emailCodeMatches(hash, hashEmailCode('secret-two', base))).toBe(false)
    expect(emailCodeMatches(hash, hashEmailCode('secret-one', { ...base, code: '654321' }))).toBe(false)
  })

  it('hashes refresh tokens deterministically without storing the token', () => {
    const token = generateRefreshToken()
    expect(token.length).toBeGreaterThanOrEqual(43)
    expect(hashRefreshToken(token)).toBe(hashRefreshToken(token))
    expect(hashRefreshToken(token)).not.toContain(token)
  })

  it('enables email codes only with the resend adapter', () => {
    expect(isEmailDeliveryEnabled('resend')).toBe(true)
    expect(isEmailDeliveryEnabled('log')).toBe(false)
  })

  it('enforces a resend cooldown', () => {
    const now = new Date('2026-12-02T10:00:00Z')
    expect(isWithinResendCooldown(null, now)).toBe(false)
    expect(isWithinResendCooldown(new Date(now.getTime() - 10_000), now)).toBe(true)
    expect(isWithinResendCooldown(new Date(now.getTime() - EMAIL_CODE_RESEND_COOLDOWN_MS), now)).toBe(false)
  })

  it('normalises emails', () => {
    expect(normalizeEmail('  Ravi@KrikoTrip.COM ')).toBe('ravi@krikotrip.com')
  })
})
