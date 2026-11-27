import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { auditLogs, systemSettings } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('settings module (M5-B1)', () => {
  const { request } = createTestApp()
  const testSuffix = Date.now().toString(36)
  let originalPhone: string

  beforeAll(async () => {
    await installTestJwks()
    const [existing] = await db
      .select({ supportPhone: systemSettings.supportPhone })
      .from(systemSettings)
      .where(eq(systemSettings.id, 1))
      .limit(1)

    if (existing) {
      originalPhone = existing.supportPhone
    }
  })

  afterAll(async () => {
    if (originalPhone) {
      await db
        .update(systemSettings)
        .set({ supportPhone: originalPhone })
        .where(eq(systemSettings.id, 1))
    }
    await restoreDefaultJwks()
  })

  it('allows public access to site settings', async () => {
    const res = await request
      .get('/api/v1/site/settings')
      .set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(res.body.data.agencyName).toBeDefined()
    expect(res.body.data.supportPhone).toBeDefined()
    expect(res.body.data.contactEmail).toBeDefined()
    expect(res.body.data.socialLinks).toBeDefined()
    expect(Array.isArray(res.body.data.homeStats)).toBe(true)
    expect(Array.isArray(res.body.data.publicCoupons)).toBe(true)
    expect(res.body.data.loyaltyDisplay).toBeDefined()
    expect(res.headers['cache-control']).toContain('public')
  })

  it('rejects unauthenticated requests to admin settings', async () => {
    const res = await request
      .get('/api/v1/admin/settings')
      .set(asGuest())

    expect(res.status).toBe(401)
  })

  it('rejects customer requests to admin settings with 403', async () => {
    const res = await request
      .get('/api/v1/admin/settings')
      .set(await asCustomer())

    expect(res.status).toBe(403)
  })

  it('allows superadmin to retrieve admin settings', async () => {
    const res = await request
      .get('/api/v1/admin/settings')
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe(1)
    expect(res.body.data.agencyName).toBeDefined()
    expect(typeof res.body.data.bookingAutoConfirm).toBe('boolean')
    expect(typeof res.body.data.emailNotifications).toBe('boolean')
    expect(typeof res.body.data.smsAlerts).toBe('boolean')
  })

  it('allows superadmin to update settings, writes audit log, and updates public endpoint', async () => {
    const newPhone = `+91 99999 ${testSuffix.slice(-5)}`
    const newAgencyName = `KrikoTrip Test ${testSuffix}`

    const updateRes = await request
      .put('/api/v1/admin/settings')
      .set(await asAdmin())
      .send({
        agencyName: newAgencyName,
        supportPhone: newPhone,
        address: 'Test Address Sonarpur, Kolkata',
      })

    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.agencyName).toBe(newAgencyName)
    expect(updateRes.body.data.supportPhone).toBe(newPhone)
    expect(updateRes.body.data.address).toBe('Test Address Sonarpur, Kolkata')

    const [audit] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityType, 'system_settings'))
      .orderBy(auditLogs.createdAt)
      .limit(1)

    expect(audit).toBeDefined()
    expect(audit?.action).toBe('update')

    const publicRes = await request
      .get('/api/v1/site/settings')
      .set(asGuest())

    expect(publicRes.status).toBe(200)
    expect(publicRes.body.data.agencyName).toBe(newAgencyName)
    expect(publicRes.body.data.supportPhone).toBe(newPhone)
  })
})
