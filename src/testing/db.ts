import { db } from '@/db/client'
import { auditLogs, idempotencyKeys } from '@/db/schema'

export const resetDatabase = async () => {
  await db.delete(idempotencyKeys)
  await db.delete(auditLogs)
}
