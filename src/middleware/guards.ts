import type { NextFunction, Request, Response } from 'express'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import { isIpAllowed } from '@/shared/ip'
import type { ResolvedAccount } from '@/integrations/auth/account'

export const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.account) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  if (req.account.banned) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  next()
}

export const requireVerifiedCustomer = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.account) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  if (req.account.banned) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  if (!req.account.emailVerified) {
    throw new AppError('FORBIDDEN', 'Email verification required')
  }
  next()
}

export const requireSuperAdmin = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.account) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  if (req.account.banned) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  if (!req.account.isSuperAdmin) {
    throw new AppError('FORBIDDEN', 'Super admin access required')
  }
  if (env.ADMIN_IP_ALLOWLIST && env.ADMIN_IP_ALLOWLIST.length > 0) {
    const clientIp = req.ip || req.socket.remoteAddress || ''
    if (!isIpAllowed(clientIp, env.ADMIN_IP_ALLOWLIST)) {
      throw new AppError('FORBIDDEN', 'IP address not allowed')
    }
  }
  next()
}

export const requireVendorMember = (req: Request) => {
  if (!req.account) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  if (req.account.banned) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  throw new AppError('FORBIDDEN', 'Vendor member access required')
}

export const getAccount = (req: Request): ResolvedAccount => {
  if (!req.account) {
    throw new AppError('UNAUTHENTICATED', 'Authentication required')
  }
  return req.account
}
