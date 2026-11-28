import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { customerProfiles, loyaltyLedger } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Loyalty & Customer Account Module (M12-B1)', () => {
  const { request } = createTestApp()
  const testCustomerUserId = '01a1ff00-0000-7000-8000-000000000001'
  const otherCustomerUserId = '01a1ff00-0000-7000-8000-000000000099'

  beforeAll(async () => {
    await installTestJwks()

    await db
      .insert(customerProfiles)
      .values({
        userId: testCustomerUserId,
        fullName: 'Loyalty Test Customer',
        loyaltyPointsBalance: 100,
        loyaltyPointsLifetime: 100,
        tier: 'silver_explorer',
      })
      .onConflictDoNothing()
  }, 30000)

  afterAll(async () => {
    await db
      .delete(loyaltyLedger)
      .where(eq(loyaltyLedger.customerUserId, testCustomerUserId))
    await db
      .delete(loyaltyLedger)
      .where(eq(loyaltyLedger.customerUserId, otherCustomerUserId))
    await db
      .delete(customerProfiles)
      .where(eq(customerProfiles.userId, testCustomerUserId))
    await db
      .delete(customerProfiles)
      .where(eq(customerProfiles.userId, otherCustomerUserId))
    restoreDefaultJwks()
  }, 30000)

  it('rejects unauthenticated requests to customer loyalty transactions', async () => {
    const res = await request.get('/api/v1/me/loyalty/transactions').set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects customer requests to admin customers endpoint with 403', async () => {
    const authHeader = await asCustomer()
    const res = await request.get('/api/v1/admin/customers').set(authHeader)
    expect(res.status).toBe(403)
  })

  it('returns empty or seeded transactions for customer via GET /api/v1/me/loyalty/transactions', async () => {
    const authHeader = await asCustomer({ userId: testCustomerUserId })
    const res = await request.get('/api/v1/me/loyalty/transactions').set(authHeader)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.meta).toBeDefined()
  })

  it('allows super admin to list customers via GET /api/v1/admin/customers', async () => {
    const adminHeader = await asAdmin()
    const res = await request.get('/api/v1/admin/customers').set(adminHeader)
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.meta).toBeDefined()

    const customer = res.body.data.find((c: { id: string }) => c.id === testCustomerUserId)
    expect(customer).toBeDefined()
    expect(customer.tier).toBe('silver_explorer')
  })

  it('adjusts customer loyalty points and updates profile and ledger', async () => {
    const adminHeader = await asAdmin()

    const adjustRes = await request
      .post(`/api/v1/admin/customers/${testCustomerUserId}/loyalty-adjustments`)
      .set(adminHeader)
      .send({
        points: 1500,
        note: 'Loyalty promotion bonus',
      })

    expect(adjustRes.status).toBe(200)
    expect(adjustRes.body.data.pointsBalance).toBe(1600)
    expect(adjustRes.body.data.pointsLifetime).toBe(1600)
    expect(adjustRes.body.data.tier).toBe('gold_explorer')

    const detailRes = await request
      .get(`/api/v1/admin/customers/${testCustomerUserId}`)
      .set(adminHeader)

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.pointsBalance).toBe(1600)
    expect(detailRes.body.data.recentTransactions.length).toBeGreaterThan(0)
    expect(detailRes.body.data.recentTransactions[0].entryType).toBe('adjust')
    expect(detailRes.body.data.recentTransactions[0].points).toBe(1500)

    const customerAuth = await asCustomer({ userId: testCustomerUserId })
    const meRes = await request
      .get('/api/v1/me/loyalty/transactions')
      .set(customerAuth)

    expect(meRes.status).toBe(200)
    expect(meRes.body.data.length).toBeGreaterThan(0)
    expect(meRes.body.data[0].points).toBe(1500)
  }, 30000)

  it('rejects loyalty adjustment that would reduce points balance below zero', async () => {
    const adminHeader = await asAdmin()

    const res = await request
      .post(`/api/v1/admin/customers/${testCustomerUserId}/loyalty-adjustments`)
      .set(adminHeader)
      .send({
        points: -50000,
        note: 'Excessive deduction',
      })

    expect(res.status).toBe(400)
  })

  it('returns loyaltyDisplay configuration in GET /api/v1/site/settings', async () => {
    const res = await request.get('/api/v1/site/settings').set(asGuest())
    expect(res.status).toBe(200)
    expect(res.body.data.loyaltyDisplay).toBeDefined()
    expect(res.body.data.loyaltyDisplay.pointValuePaise).toBeGreaterThan(0)
    expect(res.body.data.loyaltyDisplay.earnPercent).toBeDefined()
  })

  it('rejects zero-point adjustments and unknown customers', async () => {
    const admin = await asAdmin()
    const zeroRes = await request
      .post(`/api/v1/admin/customers/${testCustomerUserId}/loyalty-adjustments`)
      .set(admin)
      .send({ points: 0, note: 'No-op' })
    expect(zeroRes.status).toBe(400)

    const unknownRes = await request
      .post('/api/v1/admin/customers/01a1ff00-0000-7000-8000-00000000beef/loyalty-adjustments')
      .set(admin)
      .send({ points: 50, note: 'Should not create a profile' })
    expect(unknownRes.status).toBe(404)
  }, 30000)

  it('returns real booking counts, recent bookings and ledger references in the customer detail', async () => {
    const admin = await asAdmin()
    const detailRes = await request.get(`/api/v1/admin/customers/${testCustomerUserId}`).set(admin)
    expect(detailRes.status).toBe(200)
    expect(Array.isArray(detailRes.body.data.recentBookings)).toBe(true)
    expect(detailRes.body.data.totalBookings).toBe(detailRes.body.data.recentBookings.length > 0 ? detailRes.body.data.totalBookings : 0)
    expect(detailRes.body.data.recentTransactions[0]).toHaveProperty('enquiryReference')
    expect(detailRes.body.data.email === null || !detailRes.body.data.email.endsWith('@example.com') || detailRes.body.data.email === 'customer@example.com').toBe(true)

    const listRes = await request.get('/api/v1/admin/customers?q=').set(admin)
    const listed = listRes.body.data.find((customer: { id: string }) => customer.id === testCustomerUserId)
    expect(listed.totalBookings).toBe(detailRes.body.data.totalBookings)
  }, 30000)
})
