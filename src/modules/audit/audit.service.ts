import type { Database } from '@/db/client'
import { auditLogs, type InsertAuditLog } from '@/db/schema'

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
