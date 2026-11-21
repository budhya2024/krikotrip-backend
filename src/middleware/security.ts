import cors from 'cors'
import helmet from 'helmet'
import hpp from 'hpp'
import { env } from '@/config/env'

const allowedOrigins = new Set(env.CORS_ALLOWED_ORIGINS)

export const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'same-site' },
  referrerPolicy: { policy: 'no-referrer' },
  strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
})

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    callback(null, origin === undefined || allowedOrigins.has(origin))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  maxAge: 600,
})

export const parameterPollutionGuard = hpp()
