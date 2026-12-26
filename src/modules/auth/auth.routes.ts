import { type Request, type Response, Router } from 'express'
import { ipKeyGenerator } from 'express-rate-limit'
import {
  clearAuthCookies,
  readRefreshCookie,
  setAuthCookies,
} from '@/integrations/auth/auth-cookies'
import type { AuthAudience } from '@/integrations/auth/principal'
import { authenticateAs, authenticateRequest, getPrincipal, requireAuth } from '@/middleware/authenticate'
import { createRateLimiter } from '@/middleware/rate-limit'
import { AppError } from '@/shared/errors'
import { sendData } from '@/shared/http'
import { normalizeEmail } from './auth.policy'
import {
  audienceParamsSchema,
  changePasswordSchema,
  confirmEmailChangeSchema,
  customerSignUpSchema,
  emailChangeRequestSchema,
  emailCodeRequestSchema,
  emailCodeSignInSchema,
  forgotPasswordSchema,
  passwordSignInSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from './auth.schemas'
import {
  changePassword,
  confirmEmailChange,
  getAuthConfig,
  type IssuedSession,
  refreshSession,
  requestEmailChange,
  requestPasswordReset,
  requestSignInCode,
  resendVerificationCode,
  resetPassword,
  signInWithEmailCode,
  signInWithPassword,
  signOut,
  signUpCustomer,
  type RequestContext,
  verifyEmail,
} from './auth.service'

const emailKey = (req: Request): string => {
  const body: unknown = req.body
  const email = typeof body === 'object' && body !== null && 'email' in body ? String(body.email) : ''
  return `${req.ip ?? 'unknown'}:${normalizeEmail(email)}`
}

const nonBlankString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

const bodyCodeEmail = (req: Request): string | null => {
  const body: unknown = req.body
  if (typeof body !== 'object' || body === null) return null
  if ('email' in body) return nonBlankString(body.email)
  if ('newEmail' in body) return nonBlankString(body.newEmail)
  return null
}

const clientIpKey = (req: Request): string => `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`

const codeEmailKey = (req: Request): string => {
  const email = bodyCodeEmail(req) ?? req.principal?.email ?? null
  return email ? `email:${normalizeEmail(email)}` : clientIpKey(req)
}

const signInRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: emailKey })
const signUpRateLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, limit: 5 })
const emailCodeIpRateLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, limit: 20, keyGenerator: clientIpKey })
const emailCodeRateLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, limit: 5, keyGenerator: codeEmailKey })
const codeVerifyIpRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 30, keyGenerator: clientIpKey })
const codeVerifyRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 15, keyGenerator: codeEmailKey })
const refreshRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 120 })
const passwordChangeRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 10 })

const requestContext = (req: Request): RequestContext => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
})

const parseAudience = (req: Request): AuthAudience => audienceParamsSchema.parse(req.params).audience

const respondWithSession = (res: Response, audience: AuthAudience, session: IssuedSession, status = 200) => {
  setAuthCookies(res, audience, session)
  sendData(res, { user: session.user }, status)
}

const accepted = (res: Response) => sendData(res, { accepted: true as const }, 202)

export const authRouter = Router()

authRouter.get('/config', (_req, res) => {
  sendData(res, getAuthConfig())
})

authRouter.post('/customer/sign-up', signUpRateLimiter, async (req, res) => {
  const input = customerSignUpSchema.parse(req.body)
  respondWithSession(res, 'customer', await signUpCustomer(input, requestContext(req)), 201)
})

authRouter.post(
  '/customer/verify-email',
  authenticateAs('customer'),
  requireAuth,
  codeVerifyIpRateLimiter,
  codeVerifyRateLimiter,
  async (req, res) => {
    const input = verifyEmailSchema.parse(req.body)
    sendData(res, { user: await verifyEmail(getPrincipal(req).userId, input.code) })
  },
)

authRouter.post(
  '/customer/verify-email/resend',
  authenticateAs('customer'),
  requireAuth,
  emailCodeIpRateLimiter,
  emailCodeRateLimiter,
  async (req, res) => {
    await resendVerificationCode(getPrincipal(req).userId)
    accepted(res)
  },
)

authRouter.post('/password/forgot', emailCodeIpRateLimiter, emailCodeRateLimiter, async (req, res) => {
  const input = forgotPasswordSchema.parse(req.body)
  await requestPasswordReset(input.email)
  accepted(res)
})

authRouter.post('/password/reset', codeVerifyIpRateLimiter, codeVerifyRateLimiter, async (req, res) => {
  await resetPassword(resetPasswordSchema.parse(req.body))
  accepted(res)
})

authRouter.post('/:audience/sign-in', signInRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  const input = passwordSignInSchema.parse(req.body)
  respondWithSession(res, audience, await signInWithPassword(audience, input, requestContext(req)))
})

authRouter.post('/:audience/email-code', emailCodeIpRateLimiter, emailCodeRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  const input = emailCodeRequestSchema.parse(req.body)
  await requestSignInCode(audience, input.email)
  accepted(res)
})

authRouter.post('/:audience/email-code/verify', codeVerifyIpRateLimiter, codeVerifyRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  const input = emailCodeSignInSchema.parse(req.body)
  respondWithSession(res, audience, await signInWithEmailCode(audience, input, requestContext(req)))
})

authRouter.post('/:audience/password', passwordChangeRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  await authenticateRequest(req, audience)
  const input = changePasswordSchema.parse(req.body)
  const session = await changePassword(getPrincipal(req).userId, audience, input, requestContext(req))
  respondWithSession(res, audience, session)
})

authRouter.post('/:audience/email/change', emailCodeIpRateLimiter, emailCodeRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  await authenticateRequest(req, audience)
  const input = emailChangeRequestSchema.parse(req.body)
  await requestEmailChange(getPrincipal(req).userId, input.newEmail)
  accepted(res)
})

authRouter.post('/:audience/email/change/confirm', codeVerifyIpRateLimiter, codeVerifyRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  await authenticateRequest(req, audience)
  const input = confirmEmailChangeSchema.parse(req.body)
  sendData(res, { user: await confirmEmailChange(getPrincipal(req).userId, input) })
})

authRouter.post('/:audience/refresh', refreshRateLimiter, async (req, res) => {
  const audience = parseAudience(req)
  const refreshToken = readRefreshCookie(req, audience)
  if (!refreshToken) {
    clearAuthCookies(res, audience)
    throw new AppError('UNAUTHENTICATED', 'Session expired. Please sign in again.')
  }
  try {
    respondWithSession(res, audience, await refreshSession(audience, refreshToken, requestContext(req)))
  } catch (error) {
    clearAuthCookies(res, audience)
    throw error
  }
})

authRouter.post('/:audience/sign-out', async (req, res) => {
  const audience = parseAudience(req)
  await signOut(readRefreshCookie(req, audience))
  clearAuthCookies(res, audience)
  accepted(res)
})
