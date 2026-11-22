import { logger } from '@/shared/logger'
import { registerJob } from './runner'
import { processEmailOutbox } from '@/modules/notifications/email-outbox.service'

export const registerEmailOutboxJob = () => {
  registerJob({
    name: 'email_outbox',
    intervalMs: 10000,
    run: async () => {
      try {
        const processedCount = await processEmailOutbox()
        if (processedCount > 0) {
          logger.info({ processedCount }, 'Email outbox entries processed')
        }
      } catch (error) {
        logger.error({ err: error }, 'Error processing email outbox')
      }
    },
  })
}
