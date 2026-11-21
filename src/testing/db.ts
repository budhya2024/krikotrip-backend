import { db } from '@/db/client'
import { adminProfiles, auditLogs, customerProfiles, idempotencyKeys } from '@/db/schema'

export const resetDatabase = async () => {
  await db.delete(adminProfiles)
  await db.delete(customerProfiles)
  await db.delete(idempotencyKeys)
  await db.delete(auditLogs)
}
