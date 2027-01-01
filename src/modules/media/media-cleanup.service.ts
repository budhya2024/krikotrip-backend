import { deleteObject } from '@/integrations/storage/object-storage'
import { logger } from '@/shared/logger'
import { UNUSED_IMAGE_BATCH_SIZE, unusedImageDeleteCutoff } from './media-cleanup.policy'
import {
  clearUnusedMarkOnUsedImages,
  listExpiredUnusedImages,
  markNewlyUnusedImages,
  restoreRetiredImage,
  retireUnusedImage,
} from './media-cleanup.repository'

export interface UnusedImageCleanupOptions {
  now?: Date
  removeStoredImage?: (objectKey: string) => Promise<void>
}

export interface UnusedImageCleanupResult {
  inUseAgain: number
  markedUnused: number
  deleted: number
  failed: number
}

const removePublicObject = (objectKey: string) => deleteObject('public', objectKey)

export const cleanupUnusedImages = async (
  options: UnusedImageCleanupOptions = {},
): Promise<UnusedImageCleanupResult> => {
  const now = options.now ?? new Date()
  const removeStoredImage = options.removeStoredImage ?? removePublicObject
  const cutoff = unusedImageDeleteCutoff(now)

  const inUseAgain = await clearUnusedMarkOnUsedImages()
  const markedUnused = await markNewlyUnusedImages(now)
  const expired = await listExpiredUnusedImages(cutoff, UNUSED_IMAGE_BATCH_SIZE)

  let deleted = 0
  let failed = 0
  for (const image of expired) {
    if (!(await retireUnusedImage(image.id, cutoff, now))) continue
    try {
      await removeStoredImage(image.objectKey)
      deleted += 1
    } catch (error) {
      await restoreRetiredImage(image.id)
      failed += 1
      logger.warn({ err: error, mediaId: image.id }, 'Unused image could not be removed from storage')
    }
  }

  return { inUseAgain, markedUnused, deleted, failed }
}
