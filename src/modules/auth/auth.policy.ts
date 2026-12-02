import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

export const EMAIL_CODE_LENGTH = 6
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000
export const EMAIL_CODE_MAX_ATTEMPTS = 5
export const EMAIL_CODE_RESEND_COOLDOWN_MS = 60 * 1000
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

export type EmailCodePurpose = 'sign_in' | 'verify_email' | 'reset_password'

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

export const isEmailDeliveryEnabled = (mailerAdapter: 'resend' | 'log'): boolean => mailerAdapter === 'resend'

export const generateEmailCode = (): string =>
  String(randomInt(0, 10 ** EMAIL_CODE_LENGTH)).padStart(EMAIL_CODE_LENGTH, '0')

export const hashEmailCode = (
  secret: string,
  input: { email: string; purpose: EmailCodePurpose; code: string },
): string =>
  createHmac('sha256', secret)
    .update(`${normalizeEmail(input.email)}:${input.purpose}:${input.code}`)
    .digest('hex')

export const emailCodeMatches = (expectedHash: string, candidateHash: string): boolean => {
  const expected = Buffer.from(expectedHash, 'hex')
  const candidate = Buffer.from(candidateHash, 'hex')
  return expected.length === candidate.length && timingSafeEqual(expected, candidate)
}

export const generateRefreshToken = (): string => randomBytes(32).toString('base64url')

export const hashRefreshToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export const isWithinResendCooldown = (lastSentAt: Date | null, now: Date): boolean =>
  lastSentAt !== null && now.getTime() - lastSentAt.getTime() < EMAIL_CODE_RESEND_COOLDOWN_MS
