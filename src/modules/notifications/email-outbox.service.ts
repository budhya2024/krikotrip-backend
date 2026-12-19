import { and, asc, eq, inArray, lt, lte, or, sql } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { emailOutbox } from '@/db/schema'
import { getMailer, renderEmailTemplate } from '@/integrations/mailer'
import { requireRow } from '@/shared/rows'

const maxAttempts = 8

export interface EnqueueEmailInput {
  template: string
  toEmail: string
  payload: Record<string, unknown>
  sendAfter?: Date | undefined
}

export const enqueueEmail = async (
  executor: typeof db | DbTransaction,
  input: EnqueueEmailInput,
) => {
  const [created] = await executor
    .insert(emailOutbox)
    .values({
      template: input.template,
      toEmail: input.toEmail.trim().toLowerCase(),
      payload: input.payload,
      status: 'pending',
      ...(input.sendAfter ? { nextAttemptAt: input.sendAfter } : {}),
    })
    .returning()
  return requireRow(created, 'Failed to enqueue email')
}

const claimBatchSize = 10
const stuckSendingAfterMs = 10 * 60 * 1000

type EmailOutboxRecord = typeof emailOutbox.$inferSelect

const retryDelayMs = (attempts: number) => Math.min(3600, Math.pow(2, attempts) * 10) * 1000

const claimDueEmails = async (): Promise<EmailOutboxRecord[]> =>
  db.transaction(async (tx) => {
    const now = new Date()
    const due = await tx
      .select()
      .from(emailOutbox)
      .where(
        and(
          lt(emailOutbox.attempts, maxAttempts),
          or(
            and(inArray(emailOutbox.status, ['pending', 'failed']), lte(emailOutbox.nextAttemptAt, now)),
            and(
              eq(emailOutbox.status, 'sending'),
              lt(emailOutbox.updatedAt, new Date(now.getTime() - stuckSendingAfterMs)),
            ),
          ),
        ),
      )
      .orderBy(asc(emailOutbox.createdAt))
      .limit(claimBatchSize)
      .for('update', { skipLocked: true })

    if (due.length === 0) {
      return []
    }

    await tx
      .update(emailOutbox)
      .set({ status: 'sending', attempts: sql`${emailOutbox.attempts} + 1`, updatedAt: now })
      .where(inArray(emailOutbox.id, due.map((record) => record.id)))

    return due.map((record) => ({ ...record, attempts: record.attempts + 1 }))
  })

const markEmailSent = async (record: EmailOutboxRecord, messageId: string | undefined) => {
  const now = new Date()
  await db
    .update(emailOutbox)
    .set({ status: 'sent', providerMessageId: messageId ?? null, lastError: null, sentAt: now, updatedAt: now })
    .where(eq(emailOutbox.id, record.id))
}

const scheduleEmailRetry = async (record: EmailOutboxRecord, error: string) => {
  await db
    .update(emailOutbox)
    .set({
      status: record.attempts >= maxAttempts ? 'failed' : 'pending',
      lastError: error,
      nextAttemptAt: new Date(Date.now() + retryDelayMs(record.attempts)),
      updatedAt: new Date(),
    })
    .where(eq(emailOutbox.id, record.id))
}

const deliverEmail = async (record: EmailOutboxRecord) => {
  try {
    const rendered = renderEmailTemplate(record.template, record.payload)
    const result = await getMailer().send({
      to: record.toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    })
    if (result.success) {
      await markEmailSent(record, result.messageId)
    } else {
      await scheduleEmailRetry(record, result.error ?? 'Email sending failed')
    }
  } catch (error) {
    await scheduleEmailRetry(record, error instanceof Error ? error.message : String(error))
  }
}

export const processEmailOutbox = async (): Promise<number> => {
  const claimed = await claimDueEmails()
  for (const record of claimed) {
    await deliverEmail(record)
  }
  return claimed.length
}
