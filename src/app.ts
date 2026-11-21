import compression from 'compression'
import express from 'express'
import { v1Router } from '@/api/v1.router'
import { env } from '@/config/env'
import { errorHandler, notFoundHandler } from '@/middleware/error-handler'
import { globalApiRateLimiter } from '@/middleware/rate-limit'
import { requestLogger } from '@/middleware/request-logger'
import { corsMiddleware, helmetMiddleware, parameterPollutionGuard } from '@/middleware/security'
import { healthRouter } from '@/modules/health/health.routes'

export const createApp = () => {
  const app = express()

  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY_HOPS)
  app.set('query parser', 'simple')

  app.use(requestLogger)
  app.use(helmetMiddleware)
  app.use(corsMiddleware)
  app.use(compression())
  app.use(express.json({ limit: env.JSON_BODY_LIMIT, strict: true }))
  app.use(parameterPollutionGuard)

  app.use('/health', healthRouter)
  app.use('/api/v1', globalApiRateLimiter, v1Router)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
