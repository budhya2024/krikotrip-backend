import { rateLimit, type Options } from 'express-rate-limit'
import { AppError } from '@/shared/errors'

interface RateLimitPolicy {
  windowMs: number
  limit: number
  keyGenerator?: Options['keyGenerator']
  skip?: Options['skip']
}

export const createRateLimiter = ({ windowMs, limit, keyGenerator, skip }: RateLimitPolicy) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(skip ? { skip } : {}),
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 'Too many requests, please try again later'))
    },
  })

export const isAdminApiPath = (path: string): boolean => path === '/admin' || path.startsWith('/admin/')

export const globalApiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  skip: (req) => isAdminApiPath(req.path),
})

export const adminApiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  keyGenerator: (req) => req.principal?.userId ?? req.ip ?? 'unknown',
})

export const adminUploadRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  keyGenerator: (req) => req.principal?.userId ?? req.ip ?? 'unknown',
})

export const customerAvatarRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.principal?.userId ?? req.ip ?? 'unknown',
})

export const publicFormRateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => {
    const rawTarget =
      typeof req.body === 'object' && req.body !== null
        ? ((req.body as Record<string, unknown>).email ??
          (req.body as Record<string, unknown>).phone ??
          '')
        : ''
    const normalized = String(rawTarget).trim().toLowerCase()
    return `${req.ip ?? 'unknown'}:${normalized}`
  },
})

export const couponValidateRateLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `${req.ip ?? 'unknown'}:${req.principal?.userId ?? 'guest'}`,
})
