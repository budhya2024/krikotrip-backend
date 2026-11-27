import { and, asc, eq, inArray, lt, lte } from 'drizzle-orm'
import { db } from '@/db/client'
import { emailOutbox } from '@/db/schema'
import { getMailer, renderEmailTemplate } from '@/integrations/mailer'
import { requireRow } from '@/shared/rows'

const maxAttempts = 8

export interface EnqueueEmailInput {
  template: string
  toEmail: string
  payload: Record<string, unknown>
}

export const enqueueEmail = async (
  executor: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: EnqueueEmailInput,
) => {
  const [created] = await executor
    .insert(emailOutbox)
    .values({
      template: input.template,
      toEmail: input.toEmail.trim().toLowerCase(),
      payload: input.payload,
      status: 'pending',
    })
    .returning()
  return requireRow(created, 'Failed to enqueue email')
}

export const processEmailOutbox = async (): Promise<number> => {
  return await db.transaction(async (tx) => {
    const pendingRecords = await tx
      .select()
      .from(emailOutbox)
      .where(
        and(
          inArray(emailOutbox.status, ['pending', 'failed']),
          lte(emailOutbox.nextAttemptAt, new Date()),
          lt(emailOutbox.attempts, maxAttempts),
        ),
      )
      .orderBy(asc(emailOutbox.createdAt))
      .limit(10)
      .for('update', { skipLocked: true })

    if (pendingRecords.length === 0) {
      return 0
    }

    const ids = pendingRecords.map((r) => r.id)
    await tx
      .update(emailOutbox)
      .set({
        status: 'sending',
        updatedAt: new Date(),
      })
      .where(inArray(emailOutbox.id, ids))

    const mailer = getMailer()

    for (const record of pendingRecords) {
      const rendered = renderEmailTemplate(record.template, record.payload)
      const currentAttempts = record.attempts + 1

      try {
        const result = await mailer.send({
          to: record.toEmail,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        })

        if (result.success) {
          await tx
            .update(emailOutbox)
            .set({
              status: 'sent',
              attempts: currentAttempts,
              providerMessageId: result.messageId ?? null,
              lastError: null,
              sentAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(emailOutbox.id, record.id))
        } else {
          const hasFailedPermanently = currentAttempts >= maxAttempts
          const backoffSeconds = Math.min(3600, Math.pow(2, currentAttempts) * 10)
          const nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000)

          await tx
            .update(emailOutbox)
            .set({
              status: hasFailedPermanently ? 'failed' : 'pending',
              attempts: currentAttempts,
              lastError: result.error ?? 'Email sending failed',
              nextAttemptAt,
              updatedAt: new Date(),
            })
            .where(eq(emailOutbox.id, record.id))
        }
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err)
        const hasFailedPermanently = currentAttempts >= maxAttempts
        const backoffSeconds = Math.min(3600, Math.pow(2, currentAttempts) * 10)
        const nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000)

        await tx
          .update(emailOutbox)
          .set({
            status: hasFailedPermanently ? 'failed' : 'pending',
            attempts: currentAttempts,
            lastError: errorMessage,
            nextAttemptAt,
            updatedAt: new Date(),
          })
          .where(eq(emailOutbox.id, record.id))
      }
    }

    return pendingRecords.length
  })
}
