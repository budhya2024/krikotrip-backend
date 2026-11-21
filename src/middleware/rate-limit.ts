import { rateLimit, type Options } from 'express-rate-limit'
import { AppError } from '@/shared/errors'

interface RateLimitPolicy {
  windowMs: number
  limit: number
  keyGenerator?: Options['keyGenerator']
}

export const createRateLimiter = ({ windowMs, limit, keyGenerator }: RateLimitPolicy) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 'Too many requests, please try again later'))
    },
  })

export const globalApiRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 300 })
