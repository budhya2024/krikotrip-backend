import { cleanupUnusedImages } from '@/modules/media/media-cleanup.service'
import { logger } from '@/shared/logger'
import { registerJob } from './runner'

const unusedImageCleanupIntervalMs = 24 * 60 * 60 * 1000

export const registerUnusedImageCleanupJob = () => {
  registerJob({
    name: 'unused_image_cleanup',
    intervalMs: unusedImageCleanupIntervalMs,
    run: async () => {
      const result = await cleanupUnusedImages()
      if (result.markedUnused + result.inUseAgain + result.deleted + result.failed > 0) {
        logger.info(result, 'Unused image cleanup finished')
      }
    },
  })
}
