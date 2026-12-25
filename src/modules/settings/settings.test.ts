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
  let original:
    | Pick<
        typeof systemSettings.$inferSelect,
        'supportPhone' | 'agencyName' | 'address' | 'loyaltyConfig' | 'vendorCancelCutoffDays'
      >
    | undefined

  beforeAll(async () => {
    await installTestJwks()
    const [existing] = await db
      .select({
        supportPhone: systemSettings.supportPhone,
        agencyName: systemSettings.agencyName,
        address: systemSettings.address,
        loyaltyConfig: systemSettings.loyaltyConfig,
        vendorCancelCutoffDays: systemSettings.vendorCancelCutoffDays,
      })
      .from(systemSettings)
      .where(eq(systemSettings.id, 1))
      .limit(1)
    original = existing
  })

  afterAll(async () => {
    if (original) {
      await db.update(systemSettings).set(original).where(eq(systemSettings.id, 1))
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
    const newPhone = `+91 99999 ${Date.now().toString().slice(-5)}`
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

  it('rejects invalid social links, phone characters and loyalty values', async () => {
    const adminAuth = await asAdmin()
    const invalidBodies = [
      { socialLinks: { instagram: 'javascript:alert(1)' } },
      { socialLinks: { facebook: 'http://facebook.com/krikotrip' } },
      { whatsappNumber: 'call us maybe' },
      { mapEmbedUrl: 'http://maps.example.com/embed' },
      { homeStats: [{ label: '', value: '10+' }] },
      {
        loyaltyConfig: {
          pointValuePaise: 100,
          earnPercent: -5,
          redeemMaxPercentOfOrder: 100,
          signupBonusPoints: 0,
          tiers: [
            { tier: 'silver_explorer', minLifetimePoints: 0 },
            { tier: 'gold_explorer', minLifetimePoints: 1000 },
            { tier: 'platinum_elite', minLifetimePoints: 5000 },
          ],
        },
      },
      {
        loyaltyConfig: {
          pointValuePaise: 100,
          earnPercent: 1,
          redeemMaxPercentOfOrder: 100,
          signupBonusPoints: 0,
          tiers: [
            { tier: 'silver_explorer', minLifetimePoints: 0 },
            { tier: 'gold_explorer', minLifetimePoints: 6000 },
            { tier: 'platinum_elite', minLifetimePoints: 5000 },
          ],
        },
      },
    ]

    for (const body of invalidBodies) {
      const res = await request.put('/api/v1/admin/settings').set(adminAuth).send(body)
      expect(res.status).toBe(400)
    }
  })

  it('saves a valid loyalty configuration and drops empty social links', async () => {
    const adminAuth = await asAdmin()
    const res = await request
      .put('/api/v1/admin/settings')
      .set(adminAuth)
      .send({
        socialLinks: { instagram: 'https://instagram.com/krikotrip', pinterest: '' },
        loyaltyConfig: {
          pointValuePaise: 100,
          earnPercent: 2,
          redeemMaxPercentOfOrder: 50,
          signupBonusPoints: 100,
          tiers: [
            { tier: 'silver_explorer', minLifetimePoints: 0 },
            { tier: 'gold_explorer', minLifetimePoints: 1500 },
            { tier: 'platinum_elite', minLifetimePoints: 6000 },
          ],
        },
      })

    expect(res.status).toBe(200)
    expect(res.body.data.socialLinks).toEqual({ instagram: 'https://instagram.com/krikotrip' })
    expect(res.body.data.loyaltyConfig.earnPercent).toBe(2)

    const publicRes = await request.get('/api/v1/site/settings')
    expect(publicRes.body.data.loyaltyDisplay.earnPercent).toBe(2)
  })

  it('reads, updates and validates the vendor cancellation cut-off', async () => {
    const adminAuth = await asAdmin()
    const current = await request.get('/api/v1/admin/settings').set(adminAuth)
    expect(current.status).toBe(200)
    expect(Number.isInteger(current.body.data.vendorCancelCutoffDays)).toBe(true)

    const updated = await request.put('/api/v1/admin/settings').set(adminAuth).send({ vendorCancelCutoffDays: 5 })
    expect(updated.status).toBe(200)
    expect(updated.body.data.vendorCancelCutoffDays).toBe(5)

    for (const invalid of [-1, 31, 2.5, '3']) {
      const res = await request.put('/api/v1/admin/settings').set(adminAuth).send({ vendorCancelCutoffDays: invalid })
      expect(res.status).toBe(400)
    }
    const after = await request.get('/api/v1/admin/settings').set(adminAuth)
    expect(after.body.data.vendorCancelCutoffDays).toBe(5)
  })
})
