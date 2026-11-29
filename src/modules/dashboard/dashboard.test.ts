import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import {
  auditLogs,
  destinations,
  enquiries,
  tourPackages,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('dashboard and audit modules (M16)', () => {
  const { request } = createTestApp()
  const testRunId = uuidv7().slice(0, 8)
  const testDestId = uuidv7()
  const testPackageId = uuidv7()
  const createdEnquiryIds: string[] = []
  const createdAuditIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    await db.insert(destinations).values({
      id: testDestId,
      name: `Test Destination ${testRunId}`,
      slug: `test-dest-${testRunId}`,
      summary: 'A lovely test territory',
      region: 'North',
      isActive: true,
    })

    await db.insert(tourPackages).values({
      id: testPackageId,
      title: `Test Package ${testRunId}`,
      slug: `test-pkg-${testRunId}`,
      destinationId: testDestId,
      locationLabel: 'Test Territory Location',
      days: 5,
      nights: 4,
      travelType: 'family',
      category: 'luxury',
      shortDescription: 'Short description for package',
      overview: 'Overview of test package',
      status: 'published',
      pricePaise: 5000000n,
    })

    const enquiry1Id = uuidv7()
    const enquiry2Id = uuidv7()
    const enquiry3Id = uuidv7()
    createdEnquiryIds.push(enquiry1Id, enquiry2Id, enquiry3Id)

    await db.insert(enquiries).values([
      {
        id: enquiry1Id,
        reference: `KRK-${testRunId}-1`,
        customerName: 'Test Traveler 1',
        phone: '9876543210',
        destinationId: testDestId,
        packageId: testPackageId,
        packageTitleSnapshot: `Test Package ${testRunId}`,
        travellers: 2,
        status: 'confirmed',
        finalPricePaise: 5000000,
        confirmedAt: new Date(),
        travelDate: '2026-12-20',
      },
      {
        id: enquiry2Id,
        reference: `KRK-${testRunId}-2`,
        customerName: 'Test Traveler 2',
        phone: '9876543211',
        destinationId: testDestId,
        packageId: testPackageId,
        packageTitleSnapshot: `Test Package ${testRunId}`,
        travellers: 3,
        status: 'new',
        finalPricePaise: null,
      },
      {
        id: enquiry3Id,
        reference: `KRK-${testRunId}-3`,
        customerName: 'Test Traveler 3',
        phone: '9876543212',
        destinationId: testDestId,
        packageId: testPackageId,
        packageTitleSnapshot: `Test Package ${testRunId}`,
        travellers: 1,
        status: 'pending',
        finalPricePaise: null,
      },
    ])

    const auditEntry = await auditLog(db, {
      actorUserId: uuidv7(),
      actorType: 'super_admin',
      action: 'test_action',
      entityType: 'test_entity',
      entityId: testRunId,
      changes: { key: 'value' },
    })
    createdAuditIds.push(auditEntry.id)
  }, 30000)

  afterAll(async () => {
    for (const eid of createdEnquiryIds) {
      await db.delete(enquiries).where(eq(enquiries.id, eid))
    }
    for (const aid of createdAuditIds) {
      await db.delete(auditLogs).where(eq(auditLogs.id, aid))
    }
    await db.delete(tourPackages).where(eq(tourPackages.id, testPackageId))
    await db.delete(destinations).where(eq(destinations.id, testDestId))
    await restoreDefaultJwks()
  }, 30000)

  it('rejects unauthenticated requests to dashboard summary', async () => {
    const res = await request
      .get('/api/v1/admin/dashboard/summary')
      .set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects non-admin customers from dashboard summary', async () => {
    const auth = await asCustomer()
    const res = await request
      .get('/api/v1/admin/dashboard/summary')
      .set(auth)
    expect(res.status).toBe(403)
  })

  it('fetches dashboard summary with valid period parameters', async () => {
    const auth = await asAdmin()
    const res = await request
      .get('/api/v1/admin/dashboard/summary?period=month')
      .set(auth)

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(res.body.data.period).toBe('month')
    expect(typeof res.body.data.totalRevenuePaise).toBe('number')
    expect(typeof res.body.data.totalRevenue).toBe('number')
    expect(typeof res.body.data.activePackages).toBe('number')
    expect(typeof res.body.data.newEnquiries).toBe('number')
    expect(typeof res.body.data.pendingQuotes).toBe('number')
    expect(typeof res.body.data.activeTravelers).toBe('number')
    expect(typeof res.body.data.revenueChangePercent).toBe('number')
    expect(res.body.data.activePackages).toBeGreaterThanOrEqual(1)
  })

  it('fetches revenue series for 6 months', async () => {
    const auth = await asAdmin()
    const res = await request
      .get('/api/v1/admin/dashboard/revenue-series?months=6')
      .set(auth)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.length).toBe(6)
    const lastItem = res.body.data[5]
    expect(lastItem).toHaveProperty('month')
    expect(lastItem).toHaveProperty('revenue')
    expect(lastItem).toHaveProperty('revenuePaise')
    expect(lastItem).toHaveProperty('bookings')
    expect(lastItem).toHaveProperty('enquiries')
    expect(lastItem.revenuePaise).toBeGreaterThanOrEqual(5000000)
    expect(lastItem.bookings).toBeGreaterThanOrEqual(1)
    expect(lastItem.enquiries).toBeGreaterThanOrEqual(3)
  })

  it('fetches destination bookings distribution', async () => {
    const auth = await asAdmin()
    const res = await request
      .get('/api/v1/admin/dashboard/destination-bookings')
      .set(auth)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    if (res.body.data.length > 0) {
      const first = res.body.data[0]
      expect(first).toHaveProperty('destinationId')
      expect(first).toHaveProperty('destinationName')
      expect(first).toHaveProperty('name')
      expect(first).toHaveProperty('bookings')
      expect(first).toHaveProperty('share')
    }
    const testDestination = res.body.data.find(
      (item: { destinationId: string }) => item.destinationId === testDestId,
    )
    expect(testDestination?.bookings).toBe(1)
  })

  it('fetches lead ratio overall and scoped to destination', async () => {
    const auth = await asAdmin()

    const overallRes = await request
      .get('/api/v1/admin/dashboard/lead-ratio')
      .set(auth)

    expect(overallRes.status).toBe(200)
    expect(overallRes.body.data.destinationId).toBeNull()
    expect(overallRes.body.data.destinationName).toBe(
      'All Destinations Combined',
    )
    expect(overallRes.body.data.totalLeads).toBeGreaterThanOrEqual(2)
    expect(overallRes.body.data.confirmedBookings).toBeGreaterThanOrEqual(1)
    expect(overallRes.body.data.insight).toContain('Across all destination territories')

    const destRes = await request
      .get(`/api/v1/admin/dashboard/lead-ratio?destinationId=${testDestId}`)
      .set(auth)

    expect(destRes.status).toBe(200)
    expect(destRes.body.data.destinationId).toBe(testDestId)
    expect(destRes.body.data.totalLeads).toBe(3)
    expect(destRes.body.data.confirmedBookings).toBe(1)
    expect(destRes.body.data.newLeads).toBe(1)
    expect(destRes.body.data.pendingLeads).toBe(1)
    expect(destRes.body.data.inProgressLeads).toBe(0)
    expect(destRes.body.data.cancelledLeads).toBe(0)
    expect(destRes.body.data.bookingRatioPercent).toBe(33.3)
    expect(destRes.body.data.revenuePaise).toBe(5000000)
    expect(destRes.body.data.label).toBe(`Test Destination ${testRunId} Territory`)
  })

  it('lists paginated audit logs with filters', async () => {
    const auth = await asAdmin()
    const res = await request
      .get(`/api/v1/admin/audit-logs?entityType=test_entity&entityId=${testRunId}`)
      .set(auth)

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(res.body.data.items).toHaveLength(1)
    expect(res.body.data.items[0].entityType).toBe('test_entity')
    expect(res.body.data.items[0].entityId).toBe(testRunId)
    expect(res.body.data.total).toBe(1)
    expect(res.body.data.page).toBe(1)
    expect(res.body.data.limit).toBe(20)
    expect(res.body.data.entityTypes).toContain('test_entity')
  })
})
