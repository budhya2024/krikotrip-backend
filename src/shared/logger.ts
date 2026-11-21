import pino from 'pino'
import { env, isProduction } from '@/config/env'

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'krikotrip-backend' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.token',
      '*.accessToken',
    ],
    censor: '[REDACTED]',
  },
  ...(isProduction ? {} : { transport: { target: 'pino-pretty', options: { singleLine: true } } }),
})
