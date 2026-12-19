import { count, desc, eq, isNull } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { adminNotifications } from '@/db/schema'
import { AppError } from '@/shared/errors'
import { requireRow } from '@/shared/rows'

export type AdminNotificationTab = 'booking-enquiries' | 'contact' | 'reviews' | 'vendors' | 'payments'

export interface CreateNotificationInput {
  type: 'booking' | 'review' | 'vendor' | 'contact'
  title: string
  body: string
  entityType?: string | null
  entityId?: string | null
  targetTab?: AdminNotificationTab | null
}

export const notify = async (
  executor: typeof db | DbTransaction,
  input: CreateNotificationInput,
) => {
  const [created] = await executor
    .insert(adminNotifications)
    .values({
      type: input.type,
      title: input.title.trim(),
      body: input.body.trim(),
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      targetTab: input.targetTab ?? null,
    })
    .returning()
  return requireRow(created, 'Failed to create notification')
}

export interface ListNotificationsOptions {
  page?: number
  limit?: number
  unreadOnly?: boolean
}

export const listAdminNotifications = async (options: ListNotificationsOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const condition = options.unreadOnly ? isNull(adminNotifications.readAt) : undefined

  const [totalResult] = await db
    .select({ total: count() })
    .from(adminNotifications)
    .where(condition)

  const total = Number(totalResult?.total ?? 0)
  const totalPages = Math.max(1, Math.ceil(total / limit))

  const records = await db
    .select()
    .from(adminNotifications)
    .where(condition)
    .orderBy(desc(adminNotifications.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: records.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      body: r.body,
      entityType: r.entityType,
      entityId: r.entityId,
      targetTab: r.targetTab,
      readAt: r.readAt ? r.readAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const getAdminNotificationUnreadCount = async (): Promise<number> => {
  const [result] = await db
    .select({ count: count() })
    .from(adminNotifications)
    .where(isNull(adminNotifications.readAt))

  return Number(result?.count ?? 0)
}

export const markAdminNotificationRead = async (id: string) => {
  const [existing] = await db
    .select()
    .from(adminNotifications)
    .where(eq(adminNotifications.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Notification not found')
  }

  if (existing.readAt) {
    return {
      id: existing.id,
      readAt: existing.readAt.toISOString(),
    }
  }

  const readAt = new Date()
  await db
    .update(adminNotifications)
    .set({ readAt })
    .where(eq(adminNotifications.id, id))

  return {
    id: existing.id,
    readAt: readAt.toISOString(),
  }
}

export const markAllAdminNotificationsRead = async (): Promise<number> => {
  const readAt = new Date()
  const updated = await db
    .update(adminNotifications)
    .set({ readAt })
    .where(isNull(adminNotifications.readAt))
    .returning({ id: adminNotifications.id })

  return updated.length
}
