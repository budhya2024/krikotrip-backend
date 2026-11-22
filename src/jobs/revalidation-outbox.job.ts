import { and, asc, eq, inArray, lt, lte } from 'drizzle-orm'
import { db } from '@/db/client'
import { revalidationOutbox } from '@/db/schema'
import { sendRevalidationRequest } from '@/integrations/site-revalidation/client'
import { logger } from '@/shared/logger'
import { registerJob } from './runner'

const maxAttempts = 5

export const processRevalidationOutbox = async (): Promise<number> => {
  return await db.transaction(async (tx) => {
    const pendingRecords = await tx
      .select()
      .from(revalidationOutbox)
      .where(
        and(
          inArray(revalidationOutbox.status, ['pending', 'failed']),
          lte(revalidationOutbox.nextAttemptAt, new Date()),
          lt(revalidationOutbox.attempts, maxAttempts),
        ),
      )
      .orderBy(asc(revalidationOutbox.createdAt))
      .limit(10)
      .for('update', { skipLocked: true })

    if (pendingRecords.length === 0) {
      return 0
    }

    const ids = pendingRecords.map((r) => r.id)
    await tx
      .update(revalidationOutbox)
      .set({
        status: 'processing',
        updatedAt: new Date(),
      })
      .where(inArray(revalidationOutbox.id, ids))

    for (const record of pendingRecords) {
      const success = await sendRevalidationRequest(record.tags)
      const currentAttempts = record.attempts + 1

      if (success) {
        await tx
          .update(revalidationOutbox)
          .set({
            status: 'completed',
            attempts: currentAttempts,
            lastError: null,
            updatedAt: new Date(),
          })
          .where(eq(revalidationOutbox.id, record.id))
      } else {
        const hasFailedPermanently = currentAttempts >= maxAttempts
        const backoffSeconds = Math.min(300, Math.pow(2, currentAttempts) * 5)
        const nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000)

        await tx
          .update(revalidationOutbox)
          .set({
            status: hasFailedPermanently ? 'failed' : 'pending',
            attempts: currentAttempts,
            lastError: 'Site revalidation request failed',
            nextAttemptAt,
            updatedAt: new Date(),
          })
          .where(eq(revalidationOutbox.id, record.id))
      }
    }

    return pendingRecords.length
  })
}

export const registerRevalidationOutboxJob = () => {
  registerJob({
    name: 'revalidation_outbox',
    intervalMs: 5000,
    run: async () => {
      try {
        const processedCount = await processRevalidationOutbox()
        if (processedCount > 0) {
          logger.info({ processedCount }, 'Revalidation outbox entries processed')
        }
      } catch (error) {
        logger.error({ err: error }, 'Error processing revalidation outbox')
      }
    },
  })
}
