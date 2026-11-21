import type { NextFunction, Request, Response } from 'express'
import { verifyAccessToken } from '@/integrations/auth/neon-auth'
import { resolveAccount } from '@/integrations/auth/account'
import type { Principal } from '@/integrations/auth/principal'
import { AppError } from '@/shared/errors'

export {
  getAccount,
  requireAuth,
  requireSuperAdmin,
  requireVerifiedCustomer,
  requireVendorMember,
} from './guards'

const bearerPattern = /^Bearer\s+(\S+)$/i

const extractBearerToken = (req: Request) => {
  const header = req.headers.authorization
  if (!header) {
    return null
  }
  const match = bearerPattern.exec(header)
  if (!match?.[1]) {
    throw new AppError('UNAUTHENTICATED', 'Malformed authorization header')
  }
  return match[1]
}

export const authenticate = async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractBearerToken(req)
  if (token) {
    req.principal = await verifyAccessToken(token)
    req.account = await resolveAccount(req.principal)
  }
  next()
}

export const getPrincipal = (req: Request): Principal => {
  if (!req.principal) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  return req.principal
}
