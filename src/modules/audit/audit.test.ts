import { describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { auditLogs } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'

describe('auditLog', () => {
  it(
    'records an audit entry in the database',
    async () => {
    const created = await auditLog(db, {
      actorUserId: '01a1ff00-0000-7000-8000-000000000001',
      actorType: 'super_admin',
      action: 'package.update',
      entityType: 'tour_package',
      entityId: '01a1ff00-0000-7000-8000-000000000002',
      changes: { price: { before: 100000, after: 120000 } },
      ip: '127.0.0.1',
      userAgent: 'TestAgent/1.0',
      requestId: 'req-12345',
    })

    expect(created).toBeDefined()
    expect(created.id).toBeDefined()
    expect(created.action).toBe('package.update')
    expect(created.entityType).toBe('tour_package')
    expect(created.entityId).toBe('01a1ff00-0000-7000-8000-000000000002')
    expect(created.changes).toEqual({ price: { before: 100000, after: 120000 } })

    const [found] = await db.select().from(auditLogs).where(eq(auditLogs.id, created.id))
    if (!found) {
      throw new Error('Expected audit log not found')
    }
    expect(found).toBeDefined()
    expect(found.action).toBe('package.update')
  }, 15000)
})
