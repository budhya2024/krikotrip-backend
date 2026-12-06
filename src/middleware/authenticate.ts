import type { NextFunction, Request, Response } from 'express'
import { env } from '@/config/env'
import { verifyAccessToken } from '@/integrations/auth/access-token'
import { resolveAccount } from '@/integrations/auth/account'
import { readAccessCookie } from '@/integrations/auth/auth-cookies'
import { type AuthAudience, authAudiences, type Principal } from '@/integrations/auth/principal'
import { isAdminApiPath } from '@/middleware/rate-limit'
import { AppError } from '@/shared/errors'

export {
  getAccount,
  getVendorMember,
  requireAuth,
  requireSuperAdmin,
  requireVerifiedCustomer,
  requireVendorMember,
} from './guards'

const bearerPattern = /^Bearer\s+(\S+)$/i
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])
const allowedOrigins = new Set(env.CORS_ALLOWED_ORIGINS)

const extractBearerToken = (req: Request): string | null => {
  const header = req.headers.authorization
  if (!header) return null
  const match = bearerPattern.exec(header)
  if (!match?.[1]) {
    throw new AppError('UNAUTHENTICATED', 'Malformed authorization header')
  }
  return match[1]
}

const assertTrustedCookieRequest = (req: Request) => {
  if (safeMethods.has(req.method)) return
  const origin = req.headers.origin
  if (origin !== undefined && !allowedOrigins.has(origin)) {
    throw new AppError('FORBIDDEN', 'Request origin is not allowed')
  }
  if (origin === undefined && req.headers['sec-fetch-site'] === 'cross-site') {
    throw new AppError('FORBIDDEN', 'Cross-site request rejected')
  }
}

const isVendorApiPath = (path: string): boolean => path === '/vendor' || path.startsWith('/vendor/')

export const audienceForPath = (path: string): AuthAudience => {
  if (isAdminApiPath(path)) return 'admin'
  if (isVendorApiPath(path)) return 'vendor'
  return 'customer'
}

const readAccessToken = (req: Request, pathAudience: AuthAudience) => {
  const bearerToken = extractBearerToken(req)
  if (bearerToken) {
    return { token: bearerToken, allowedAudiences: authAudiences }
  }
  const cookieToken = readAccessCookie(req, pathAudience)
  if (cookieToken) {
    assertTrustedCookieRequest(req)
    return { token: cookieToken, allowedAudiences: [pathAudience] }
  }
  return null
}

export const authenticateRequest = async (req: Request, audience: AuthAudience) => {
  const accessToken = readAccessToken(req, audience)
  if (!accessToken) return
  const claims = await verifyAccessToken(accessToken.token, accessToken.allowedAudiences)
  const account = await resolveAccount(claims.userId)
  req.account = account
  req.principal = {
    userId: claims.userId,
    audience: claims.audience,
    email: account.email,
    emailVerified: account.emailVerified,
  }
}

export const authenticate = async (req: Request, _res: Response, next: NextFunction) => {
  await authenticateRequest(req, audienceForPath(req.path))
  next()
}

export const authenticateAs = (audience: AuthAudience) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    await authenticateRequest(req, audience)
    next()
  }

export const getPrincipal = (req: Request): Principal => {
  if (!req.principal) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  return req.principal
}
