import { and, count, desc, eq } from 'drizzle-orm'
import { db, type Database } from '@/db/client'
import { auditLogs, type AuditLog, type InsertAuditLog } from '@/db/schema'
import type { AdminAuditLogQuery } from '@/modules/dashboard/dashboard.schemas'

export type DbClient = {
  insert: Database['insert']
}

export interface AuditLogEntry {
  actorUserId?: string | null
  actorType: 'super_admin' | 'customer' | 'vendor_member' | 'system'
  action: string
  entityType: string
  entityId: string
  changes?: Record<string, unknown> | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

export const auditLog = async (dbOrTx: DbClient, entry: AuditLogEntry) => {
  const record: InsertAuditLog = {
    actorUserId: entry.actorUserId ?? null,
    actorType: entry.actorType,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    changes: entry.changes ?? null,
    ip: entry.ip ?? null,
    userAgent: entry.userAgent ?? null,
    requestId: entry.requestId ?? null,
  }

  const [created] = await dbOrTx.insert(auditLogs).values(record).returning()
  if (!created) {
    throw new Error('Failed to create audit log entry')
  }
  return created
}

export interface PaginatedAuditLogs {
  items: AuditLog[]
  total: number
  page: number
  limit: number
  totalPages: number
  entityTypes: string[]
}

export const listAuditLogs = async (
  query: AdminAuditLogQuery,
): Promise<PaginatedAuditLogs> => {
  const page = Math.max(1, query.page ?? 1)
  const limit = Math.max(1, Math.min(100, query.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions = []
  if (query.entityType) {
    conditions.push(eq(auditLogs.entityType, query.entityType))
  }
  if (query.entityId) {
    conditions.push(eq(auditLogs.entityId, query.entityId))
  }
  if (query.actorUserId) {
    conditions.push(eq(auditLogs.actorUserId, query.actorUserId))
  }
  if (query.actorType) {
    conditions.push(eq(auditLogs.actorType, query.actorType))
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  const [[totalRow], rows, entityTypeRows] = await Promise.all([
    db.select({ count: count() }).from(auditLogs).where(whereClause),
    db
      .select()
      .from(auditLogs)
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .selectDistinct({ entityType: auditLogs.entityType })
      .from(auditLogs)
      .orderBy(auditLogs.entityType),
  ])

  const total = Number(totalRow?.count ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  return {
    items: rows,
    total,
    page,
    limit,
    totalPages,
    entityTypes: entityTypeRows.map((row) => row.entityType),
  }
}
