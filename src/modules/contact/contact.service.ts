import crypto from 'crypto'
import { and, asc, count, desc, eq, ilike, isNull, or, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  contactMessages,
  contactReplies,
  type ContactMessage,
  type ContactReply,
} from '@/db/schema'
import { notify } from '@/modules/notifications/notifications.service'
import { enqueueEmail } from '@/modules/notifications/email-outbox.service'
import { AppError } from '@/shared/errors'
import { requireRow } from '@/shared/rows'

export interface CreateContactMessageInput {
  name: string
  email: string
  phoneCountryCode?: string | undefined
  phone: string
  subject: string
  message: string
  consent: boolean
  honeypot?: string | undefined
  ip?: string | undefined
  userAgent?: string | undefined
}

export const hashIp = (ip?: string): string | null => {
  if (!ip) return null
  return crypto.createHash('sha256').update(ip).digest('hex')
}

export const createContactMessage = async (
  input: CreateContactMessageInput,
): Promise<{ id: string }> => {
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return { id: crypto.randomUUID() }
  }

  const ipHash = hashIp(input.ip)

  return await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(contactMessages)
      .values({
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        phoneCountryCode: input.phoneCountryCode?.trim() || '+91',
        phone: input.phone.trim(),
        subject: input.subject.trim(),
        message: input.message.trim(),
        consentAt: new Date(),
        status: 'unread',
        ipHash,
        userAgent: input.userAgent ?? null,
      })
      .returning()
    const created = requireRow(inserted, 'Failed to create contact message')

    await notify(tx, {
      type: 'contact',
      title: `New contact enquiry from ${created.name}`,
      body: created.subject,
      entityType: 'contact_message',
      entityId: created.id,
      targetTab: 'contact',
    })

    return { id: created.id }
  })
}

export interface ListContactMessagesOptions {
  q?: string | undefined
  status?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export const listContactMessages = async (options: ListContactMessagesOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [isNull(contactMessages.deletedAt)]

  if (options.status && options.status !== 'all') {
    conditions.push(eq(contactMessages.status, options.status as ContactMessage['status']))
  }

  if (options.q && options.q.trim().length > 0) {
    const searchPattern = `%${options.q.trim()}%`
    const searchFilter = or(
      ilike(contactMessages.name, searchPattern),
      ilike(contactMessages.email, searchPattern),
      ilike(contactMessages.subject, searchPattern),
      ilike(contactMessages.phone, searchPattern),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalResult] = await db
    .select({ total: count() })
    .from(contactMessages)
    .where(whereClause)

  const [unreadResult] = await db
    .select({ unreadCount: count() })
    .from(contactMessages)
    .where(and(isNull(contactMessages.deletedAt), eq(contactMessages.status, 'unread')))

  const total = Number(totalResult?.total ?? 0)
  const unreadCount = Number(unreadResult?.unreadCount ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const items = await db
    .select()
    .from(contactMessages)
    .where(whereClause)
    .orderBy(desc(contactMessages.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: items.map((item) => ({
      ...item,
      consentAt: item.consentAt.toISOString(),
      readAt: item.readAt ? item.readAt.toISOString() : null,
      lastRepliedAt: item.lastRepliedAt ? item.lastRepliedAt.toISOString() : null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
      unreadCount,
    },
  }
}

export const getContactMessageById = async (id: string) => {
  const [existing] = await db
    .select()
    .from(contactMessages)
    .where(and(eq(contactMessages.id, id), isNull(contactMessages.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Contact message not found')
  }

  let currentRecord = existing
  if (existing.status === 'unread') {
    const now = new Date()
    const [updated] = await db
      .update(contactMessages)
      .set({
        status: 'read',
        readAt: now,
        updatedAt: now,
      })
      .where(eq(contactMessages.id, id))
      .returning()

    if (updated) {
      currentRecord = updated
    }
  }

  const replies = await db
    .select()
    .from(contactReplies)
    .where(eq(contactReplies.contactMessageId, id))
    .orderBy(asc(contactReplies.createdAt))

  return {
    ...currentRecord,
    consentAt: currentRecord.consentAt.toISOString(),
    readAt: currentRecord.readAt ? currentRecord.readAt.toISOString() : null,
    lastRepliedAt: currentRecord.lastRepliedAt
      ? currentRecord.lastRepliedAt.toISOString()
      : null,
    createdAt: currentRecord.createdAt.toISOString(),
    updatedAt: currentRecord.updatedAt.toISOString(),
    replies: replies.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
  }
}

export const updateContactMessageStatus = async (
  id: string,
  status: ContactMessage['status'],
) => {
  const [existing] = await db
    .select()
    .from(contactMessages)
    .where(and(eq(contactMessages.id, id), isNull(contactMessages.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Contact message not found')
  }

  const now = new Date()
  const [updatedRow] = await db
    .update(contactMessages)
    .set({
      status,
      readAt: status === 'read' && !existing.readAt ? now : existing.readAt,
      updatedAt: now,
    })
    .where(eq(contactMessages.id, id))
    .returning()
  const updated = requireRow(updatedRow, 'Failed to update contact message')

  return {
    ...updated,
    consentAt: updated.consentAt.toISOString(),
    readAt: updated.readAt ? updated.readAt.toISOString() : null,
    lastRepliedAt: updated.lastRepliedAt ? updated.lastRepliedAt.toISOString() : null,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
    replies: [],
  }
}

export const deleteContactMessage = async (id: string) => {
  const [existing] = await db
    .select()
    .from(contactMessages)
    .where(and(eq(contactMessages.id, id), isNull(contactMessages.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Contact message not found')
  }

  await db
    .update(contactMessages)
    .set({
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(contactMessages.id, id))

  return { success: true }
}

export const replyToContactMessage = async (
  id: string,
  body: string,
  sentByUserId: string,
): Promise<ContactReply> => {
  const [message] = await db
    .select()
    .from(contactMessages)
    .where(and(eq(contactMessages.id, id), isNull(contactMessages.deletedAt)))
    .limit(1)

  if (!message) {
    throw new AppError('NOT_FOUND', 'Contact message not found')
  }

  return await db.transaction(async (tx) => {
    const outboxRecord = await enqueueEmail(tx, {
      template: 'contact_reply',
      toEmail: message.email,
      payload: {
        customerName: message.name,
        subject: message.subject,
        replyMessage: body.trim(),
        originalMessage: message.message,
      },
    })

    const [reply] = await tx
      .insert(contactReplies)
      .values({
        contactMessageId: message.id,
        body: body.trim(),
        sentByUserId,
        emailOutboxId: outboxRecord.id,
      })
      .returning()

    const now = new Date()
    await tx
      .update(contactMessages)
      .set({
        status: 'replied',
        lastRepliedAt: now,
        updatedAt: now,
      })
      .where(eq(contactMessages.id, message.id))

    return requireRow(reply, 'Failed to create contact reply')
  })
}
