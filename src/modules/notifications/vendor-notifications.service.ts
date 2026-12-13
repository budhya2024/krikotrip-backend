import { and, count, desc, eq, isNull } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { vendorNotifications, type VendorNotification, type VendorNotificationCategory } from '@/db/schema'
import { AppError } from '@/shared/errors'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'
import { requireRow } from '@/shared/rows'

export interface NotifyVendorInput {
  vendorId: string
  category: VendorNotificationCategory
  title: string
  message: string
  entityType?: string | null
  entityId?: string | null
}

export const notifyVendor = async (executor: typeof db | DbTransaction, input: NotifyVendorInput) => {
  const [created] = await executor
    .insert(vendorNotifications)
    .values({
      vendorId: input.vendorId,
      category: input.category,
      title: input.title.trim(),
      message: input.message.trim(),
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    })
    .returning()
  return requireRow(created, 'Failed to create vendor notification')
}

const toVendorNotification = (row: VendorNotification) => ({
  id: row.id,
  category: row.category,
  title: row.title,
  message: row.message,
  entityType: row.entityType,
  entityId: row.entityId,
  read: row.readAt !== null,
  createdAt: row.createdAt.toISOString(),
})

export const listVendorNotifications = async (
  vendorId: string,
  query: PaginationQuery & { unread?: boolean | undefined },
) => {
  const ownNotifications = eq(vendorNotifications.vendorId, vendorId)
  const unreadOnly = and(ownNotifications, isNull(vendorNotifications.readAt))
  const listFilter = query.unread ? unreadOnly : ownNotifications

  const [[totalRow], [unreadRow], rows] = await Promise.all([
    db.select({ total: count() }).from(vendorNotifications).where(listFilter),
    db.select({ total: count() }).from(vendorNotifications).where(unreadOnly),
    db
      .select()
      .from(vendorNotifications)
      .where(listFilter)
      .orderBy(desc(vendorNotifications.createdAt))
      .limit(query.limit)
      .offset(toOffset(query)),
  ])

  return {
    data: rows.map(toVendorNotification),
    meta: {
      ...buildPageMeta(query, Number(totalRow?.total ?? 0)),
      unreadCount: Number(unreadRow?.total ?? 0),
    },
  }
}

export const markVendorNotificationRead = async (vendorId: string, notificationId: string) => {
  const [existing] = await db
    .select({ id: vendorNotifications.id, readAt: vendorNotifications.readAt })
    .from(vendorNotifications)
    .where(and(eq(vendorNotifications.id, notificationId), eq(vendorNotifications.vendorId, vendorId)))
    .limit(1)
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Notification not found')
  }
  if (existing.readAt) {
    return { updated: 0 }
  }
  await db
    .update(vendorNotifications)
    .set({ readAt: new Date() })
    .where(eq(vendorNotifications.id, notificationId))
  return { updated: 1 }
}

export const markAllVendorNotificationsRead = async (vendorId: string) => {
  const updated = await db
    .update(vendorNotifications)
    .set({ readAt: new Date() })
    .where(and(eq(vendorNotifications.vendorId, vendorId), isNull(vendorNotifications.readAt)))
    .returning({ id: vendorNotifications.id })
  return { updated: updated.length }
}
