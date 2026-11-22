import { cleanupExpiredPendingMedia } from '@/modules/media/media.service'
import { logger } from '@/shared/logger'
import { registerJob } from './runner'

export const registerMediaCleanupJob = () => {
  registerJob({
    name: 'media_cleanup',
    intervalMs: 60 * 60 * 1000,
    run: async () => {
      const deletedCount = await cleanupExpiredPendingMedia()
      if (deletedCount > 0) {
        logger.info({ deletedCount }, 'Expired pending media cleaned up')
      }
    },
  })
}
