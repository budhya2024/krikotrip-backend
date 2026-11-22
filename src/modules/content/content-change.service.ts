import { db } from '@/db/client'
import { revalidationOutbox } from '@/db/schema'
import { logger } from '@/shared/logger'

export const contentChanged = async (tags: string[]): Promise<void> => {
  if (!tags || tags.length === 0) {
    return
  }

  const cleanedTags = Array.from(new Set(tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0)))
  if (cleanedTags.length === 0) {
    return
  }

  try {
    await db.insert(revalidationOutbox).values({
      tags: cleanedTags,
      status: 'pending',
      attempts: 0,
      nextAttemptAt: new Date(),
    })
  } catch (error) {
    logger.error({ err: error, tags: cleanedTags }, 'Failed to enqueue revalidation outbox entry')
  }
}
