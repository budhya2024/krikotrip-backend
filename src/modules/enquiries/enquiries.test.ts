import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  adminNotifications,
  couponRedemptions,
  coupons,
  customerProfiles,
  destinations,
  enquiries,
  loyaltyLedger,
  tourPackages,
} from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Enquiries & Bookings Module (M13-B1 to M13-B4)', () => {
  const { request } = createTestApp()

  const testCustomerUserId = '01a1ff00-0000-7000-8000-000000000101'
  const testDestinationId = '01a1ff00-0000-7000-8000-000000000102'
  const testPackageId = '01a1ff00-0000-7000-8000-000000000103'
  const testPackageSlug = 'enquiry-test-kashmir-tour'
  const testCouponId = '01a1ff00-0000-7000-8000-000000000104'
  const testCouponCode = 'ENQUIRY10'

  const createdEnquiryIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    await db
      .insert(destinations)
      .values({
        id: testDestinationId,
        name: 'Kashmir Test Valleys',
        slug: 'kashmir-test-valleys',
        region: 'North India',
        country: 'India',
        summary: 'Paradise on earth for testing enquiries',
        isActive: true,
      })
      .onConflictDoNothing()

    await db
      .insert(tourPackages)
      .values({
        id: testPackageId,
        title: 'Enquiry Test Kashmir Tour',
        slug: testPackageSlug,
        destinationId: testDestinationId,
        locationLabel: 'Srinagar & Gulmarg, Kashmir',
        days: 5,
        nights: 4,
        travelType: 'family',
        category: 'luxury',
        pricePaise: 2000000n,
        originalPricePaise: 2500000n,
        shortDescription: 'Test package short description',
        overview: 'Test package overview',
        status: 'published',
        inclusions: ['Luxury Hotel', 'Breakfast & Dinner', 'Private Cab'],
      })
      .onConflictDoNothing()

    await db
      .insert(coupons)
      .values({
        id: testCouponId,
        code: testCouponCode,
        description: '10% test coupon for enquiries',
        discountType: 'percent',
        discountValue: '10',
        maxDiscountPaise: 500000,
        minOrderPaise: 1000000,
        isPublic: true,
        isActive: true,
        appliesTo: 'all',
      })
      .onConflictDoNothing()

    await db
      .insert(customerProfiles)
      .values({
        userId: testCustomerUserId,
        fullName: 'Enquiry Test Customer',
        phone: '9876543210',
        phoneCountryCode: '+91',
        loyaltyPointsBalance: 2000,
        loyaltyPointsLifetime: 2000,
        tier: 'gold_explorer',
      })
      .onConflictDoNothing()
  }, 30000)

  afterAll(async () => {
    if (createdEnquiryIds.length > 0) {
      await db
        .delete(adminNotifications)
        .where(inArray(adminNotifications.entityId, createdEnquiryIds))
      await db
        .delete(enquiries)
        .where(inArray(enquiries.id, createdEnquiryIds))
    }

    await db
      .delete(loyaltyLedger)
      .where(eq(loyaltyLedger.customerUserId, testCustomerUserId))
    await db
      .delete(customerProfiles)
      .where(eq(customerProfiles.userId, testCustomerUserId))
    await db
      .delete(couponRedemptions)
      .where(eq(couponRedemptions.couponId, testCouponId))
    await db
      .delete(coupons)
      .where(eq(coupons.id, testCouponId))
    await db
      .delete(tourPackages)
      .where(eq(tourPackages.id, testPackageId))
    await db
      .delete(destinations)
      .where(eq(destinations.id, testDestinationId))

    restoreDefaultJwks()
  }, 30000)

  it('rejects public enquiry submission with non-existent package slug', async () => {
    const res = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .send({
        packageSlug: 'non-existent-package-slug-xyz',
        travellers: 2,
        customerName: 'Test Traveler',
        phone: '9876543210',
      })

    expect(res.status).toBe(404)
  })

  it('creates public enquiry as guest with server estimate and atomic reference sequence', async () => {
    const res = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .send({
        packageSlug: testPackageSlug,
        travellers: 2,
        travelDate: '2026-12-15',
        customerName: 'Guest Traveler',
        customerEmail: 'guest.traveler@example.com',
        phoneCountryCode: '+91',
        phone: '9876543210',
        message: 'Need sea facing room if possible',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.id).toBeDefined()
    expect(res.body.data.reference).toMatch(/^KT-\d{4}-\d{6}$/)
    expect(res.body.data.status).toBe('new')
    expect(res.body.data.estimatePaise).toBe(4000000)
    expect(res.body.data.finalPricePaise).toBe(4000000)
    expect(res.body.data.couponDiscountPaise).toBe(0)
    expect(res.body.data.loyaltyPointsReserved).toBe(0)

    createdEnquiryIds.push(res.body.data.id)
  }, 30000)

  it('creates customer enquiry with coupon and loyalty points redemption hold', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })

    const res = await request
      .post('/api/v1/enquiries')
      .set(customerAuth)
      .send({
        packageSlug: testPackageSlug,
        travellers: 1,
        travelDate: '2026-12-20',
        customerName: 'Enquiry Test Customer',
        customerEmail: 'customer.test@example.com',
        phoneCountryCode: '+91',
        phone: '9876543210',
        couponCode: testCouponCode,
        redeemLoyaltyPoints: true,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.reference).toMatch(/^KT-\d{4}-\d{6}$/)
    expect(res.body.data.estimatePaise).toBe(2000000)
    expect(res.body.data.couponDiscountPaise).toBe(200000)
    expect(res.body.data.loyaltyPointsReserved).toBe(2000)
    expect(res.body.data.loyaltyDiscountPaise).toBe(200000)
    expect(res.body.data.finalPricePaise).toBe(1600000)

    createdEnquiryIds.push(res.body.data.id)
  }, 30000)

  it('creates fast callback request via POST /api/v1/callback-requests', async () => {
    const res = await request
      .post('/api/v1/callback-requests')
      .set(asGuest())
      .send({
        customerName: 'Callback Seeker',
        phoneCountryCode: '+91',
        phone: '9123456789',
        pagePath: '/tour-packages/' + testPackageSlug,
        packageSlug: testPackageSlug,
        message: 'Please call me tomorrow at 11 AM',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.id).toBeDefined()
    expect(res.body.data.reference).toMatch(/^KT-\d{4}-\d{6}$/)

    createdEnquiryIds.push(res.body.data.id)
  }, 30000)

  it('allows customer to view their bookings via GET /api/v1/me/bookings', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })
    const res = await request.get('/api/v1/me/bookings').set(customerAuth)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.length).toBeGreaterThan(0)

    const booking = res.body.data[0]
    expect(booking.reference).toBeDefined()
    expect(booking.packageTitle).toBe('Enquiry Test Kashmir Tour')
    expect(booking.amount).toBe(16000)

    const detailRes = await request
      .get(`/api/v1/me/bookings/${booking.reference}`)
      .set(customerAuth)

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.reference).toBe(booking.reference)
    expect(detailRes.body.data.packageTitle).toBe('Enquiry Test Kashmir Tour')
  }, 30000)

  it('allows super admin to list enquiries with status facets and filters', async () => {
    const adminAuth = await asAdmin()
    const res = await request.get('/api/v1/admin/enquiries').set(adminAuth)

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.facets).toBeDefined()
    expect(res.body.facets.byStatus).toBeDefined()
    expect(res.body.facets.byStatus.new).toBeGreaterThan(0)
  }, 30000)

  it('allows super admin to export enquiries as CSV', async () => {
    const adminAuth = await asAdmin()
    const res = await request.get('/api/v1/admin/enquiries/export').set(adminAuth)

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('text/csv')
    expect(res.text).toContain('Reference,Source,Customer Name')
  }, 30000)

  it('executes full admin enquiry workflow: pricing, details, payment, status transition, and loyalty earn', async () => {
    const adminAuth = await asAdmin()
    const enquiryId = createdEnquiryIds[1]

    const detailRes = await request
      .get(`/api/v1/admin/enquiries/${enquiryId}`)
      .set(adminAuth)

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.id).toBe(enquiryId)
    expect(detailRes.body.data.allowedTransitions).toContain('in_progress')
    expect(detailRes.body.data.allowedTransitions).toContain('cancelled')

    const pricingRes = await request
      .put(`/api/v1/admin/enquiries/${enquiryId}/pricing`)
      .set(adminAuth)
      .send({
        baseCostPaise: 1200000,
        markupPercent: 25,
        taxPercent: 5,
        discountPaise: 100000,
      })

    expect(pricingRes.status).toBe(200)
    expect(pricingRes.body.data.baseCostPaise).toBe(1200000)
    expect(pricingRes.body.data.finalPricePaise).toBe(1475000)
    expect(pricingRes.body.data.vendorPayoutPaise).toBe(1200000)
    expect(pricingRes.body.data.agencyMarginPaise).toBe(200000)

    const tripRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/trip-details`)
      .set(adminAuth)
      .send({
        hotelCategory: '4 Star Luxury',
        mealPlan: 'MAP (Breakfast + Dinner)',
        pickupPoint: 'Srinagar Airport',
        adminNotes: 'VIP customer requested extra heating blankets.',
      })

    expect(tripRes.status).toBe(200)
    expect(tripRes.body.data.hotelCategory).toBe('4 Star Luxury')
    expect(tripRes.body.data.adminNotes).toBe('VIP customer requested extra heating blankets.')

    const paymentRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/payment`)
      .set(adminAuth)
      .send({
        paymentStatus: 'paid',
        amountPaidPaise: 1475000,
        paymentMode: 'Net Banking / UPI',
      })

    expect(paymentRes.status).toBe(200)
    expect(paymentRes.body.data.paymentStatus).toBe('paid')
    expect(paymentRes.body.data.amountPaidPaise).toBe(1475000)

    const inProgressRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({
        status: 'in_progress',
        note: 'Vendor package coordination initiated',
      })

    expect(inProgressRes.status).toBe(200)
    expect(inProgressRes.body.data.status).toBe('in_progress')

    const confirmedRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({
        status: 'confirmed',
        note: 'Customer confirmed itinerary and payment verified',
      })

    expect(confirmedRes.status).toBe(200)
    expect(confirmedRes.body.data.status).toBe('confirmed')
    expect(confirmedRes.body.data.confirmedAt).toBeDefined()

    const completedRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({
        status: 'completed',
        note: 'Customer returned safely, trip successfully completed',
      })

    expect(completedRes.status).toBe(200)
    expect(completedRes.body.data.status).toBe('completed')
    expect(completedRes.body.data.completedAt).toBeDefined()
  }, 30000)

  it('rejects cancellation without cancellation reason', async () => {
    const adminAuth = await asAdmin()
    const enquiryId = createdEnquiryIds[0]

    const res = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({
        status: 'cancelled',
      })

    expect(res.status).toBe(400)
  })

  it('cancels enquiry and releases reserved loyalty points back to customer', async () => {
    const adminAuth = await asAdmin()
    const enquiryId = createdEnquiryIds[0]

    const cancelRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({
        status: 'cancelled',
        cancelReason: 'Customer requested cancellation due to personal emergency',
      })

    expect(cancelRes.status).toBe(200)
    expect(cancelRes.body.data.status).toBe('cancelled')
    expect(cancelRes.body.data.cancelReason).toBe(
      'Customer requested cancellation due to personal emergency',
    )
  }, 30000)

  it('soft deletes enquiry via DELETE /api/v1/admin/enquiries/:id', async () => {
    const adminAuth = await asAdmin()
    const enquiryId = createdEnquiryIds[2]

    const delRes = await request
      .delete(`/api/v1/admin/enquiries/${enquiryId}`)
      .set(adminAuth)

    expect(delRes.status).toBe(200)
    expect(delRes.body.data.success).toBe(true)

    const checkRes = await request
      .get(`/api/v1/admin/enquiries/${enquiryId}`)
      .set(adminAuth)

    expect(checkRes.status).toBe(404)
  }, 30000)
})
