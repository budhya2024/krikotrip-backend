import { describe, expect, it } from 'bun:test'
import { SignJWT } from 'jose'
import { signAccessToken } from '@/integrations/auth/access-token'
import { jwtAlgorithm, jwtSigningKey } from '@/integrations/auth/signing-key'
import { AppError, type ErrorCode } from '@/shared/errors'
import { signEnquiryFollowUpToken, verifyEnquiryFollowUpToken } from './enquiry-follow-up-token'
import { ENQUIRY_FOLLOW_UP_PURPOSE } from './enquiry-follow-up.policy'

const enquiryId = '01a1ff00-0000-7000-8000-000000000301'

const rejectionCodeOf = async (token: string): Promise<ErrorCode | null> => {
  try {
    await verifyEnquiryFollowUpToken(token)
    return null
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

const followUpTokenSignedWith = (key: Uint8Array, expiresAt: number) =>
  new SignJWT({ enquiryId, purpose: ENQUIRY_FOLLOW_UP_PURPOSE })
    .setProtectedHeader({ alg: jwtAlgorithm })
    .setExpirationTime(expiresAt)
    .sign(key)

const secondsFromNow = (seconds: number) => Math.floor(Date.now() / 1000) + seconds

describe('enquiry follow-up token', () => {
  it('returns the enquiry id of a token it signed', async () => {
    expect(await verifyEnquiryFollowUpToken(await signEnquiryFollowUpToken(enquiryId))).toBe(enquiryId)
  })

  it('rejects expired, foreign and access tokens', async () => {
    expect(await rejectionCodeOf(await followUpTokenSignedWith(jwtSigningKey, secondsFromNow(-60)))).toBe('FORBIDDEN')
    const foreignKey = new TextEncoder().encode('a-different-secret-that-is-at-least-32-characters')
    expect(await rejectionCodeOf(await followUpTokenSignedWith(foreignKey, secondsFromNow(600)))).toBe('FORBIDDEN')
    expect(await rejectionCodeOf(await signAccessToken({ userId: enquiryId, audience: 'customer' }))).toBe('FORBIDDEN')
    expect(await rejectionCodeOf('not-a-token')).toBe('FORBIDDEN')
  })
})
