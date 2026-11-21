import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { createTestApp } from '@/testing/app'
import { resetDatabase } from '@/testing/db'
import { db } from '@/db/client'
import { auditLogs } from '@/db/schema'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('admin session and profile API', () => {
  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    restoreDefaultJwks()
    await resetDatabase()
  })

  const { request } = createTestApp()

  it('rejects guest on GET /api/v1/admin/session with 401', async () => {
    const res = await request.get('/api/v1/admin/session').set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects customer on GET /api/v1/admin/session with 403', async () => {
    const authHeader = await asCustomer()
    const res = await request.get('/api/v1/admin/session').set(authHeader)
    expect(res.status).toBe(403)
    expect(res.body.error.message).toBe('Super admin access required')
  })

  it('returns session for super admin on GET /api/v1/admin/session', async () => {
    const authHeader = await asAdmin({
      userId: '01a1ff00-0000-7000-8000-000000000020',
      email: 'admin20@example.com',
    })

    const res = await request.get('/api/v1/admin/session').set(authHeader)
    expect(res.status).toBe(200)
    expect(res.body.data.user.id).toBe('01a1ff00-0000-7000-8000-000000000020')
    expect(res.body.data.user.email).toBe('admin20@example.com')
    expect(res.body.data.user.role).toBe('super_admin')
    expect(res.body.data.user.phone).toBeNull()
  })

  it('updates admin profile on PATCH /api/v1/admin/profile and records audit log', async () => {
    const adminId = '01a1ff00-0000-7000-8000-000000000021'
    const authHeader = await asAdmin({
      userId: adminId,
      email: 'admin21@example.com',
    })

    const patchRes = await request
      .patch('/api/v1/admin/profile')
      .set(authHeader)
      .send({
        phone: '+91 9988776655',
      })

    expect(patchRes.status).toBe(200)
    expect(patchRes.body.data.user.phone).toBe('+91 9988776655')

    const getRes = await request.get('/api/v1/admin/session').set(authHeader)
    expect(getRes.status).toBe(200)
    expect(getRes.body.data.user.phone).toBe('+91 9988776655')

    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, adminId))

    expect(logs.length).toBeGreaterThanOrEqual(1)
    const firstLog = logs[0]
    expect(firstLog).toBeDefined()
    expect(firstLog?.action).toBe('admin.profile_update')
    expect(firstLog?.actorType).toBe('super_admin')
  })

  it('rejects customer on PATCH /api/v1/admin/profile with 403', async () => {
    const authHeader = await asCustomer()
    const res = await request
      .patch('/api/v1/admin/profile')
      .set(authHeader)
      .send({
        phone: '+91 1122334455',
      })

    expect(res.status).toBe(403)
  })
})
