import { createApp } from '@/app'
import { env, isProduction } from '@/config/env'
import { pool } from '@/db/client'
import { registerEmailOutboxJob } from '@/jobs/email-outbox.job'
import { registerMediaCleanupJob } from '@/jobs/media-cleanup.job'
import { registerRevalidationOutboxJob } from '@/jobs/revalidation-outbox.job'
import { registerUnusedImageCleanupJob } from '@/jobs/unused-image-cleanup.job'
import { startJobs, stopJobs } from '@/jobs/runner'
import { logger } from '@/shared/logger'

const shutdownTimeoutMs = 10_000

registerMediaCleanupJob()
registerRevalidationOutboxJob()
registerEmailOutboxJob()
registerUnusedImageCleanupJob()

const server = createApp().listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'KrikoTrip API listening')
  if (isProduction && env.MAILER_ADAPTER === 'log') {
    logger.warn('MAILER_ADAPTER is log: customer and admin emails are only written to the log')
  }
  startJobs()
})

const shutdown = (signal: NodeJS.Signals) => {
  logger.info({ signal }, 'Shutting down')
  const forceExit = setTimeout(() => process.exit(1), shutdownTimeoutMs)
  forceExit.unref()
  server.close(async () => {
    await stopJobs()
    await pool.end()
    process.exit(0)
  })
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection')
  shutdown('SIGTERM')
})
