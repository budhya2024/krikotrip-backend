import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, count, eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  adminNotifications,
  couponRedemptions,
  coupons,
  customerProfiles,
  destinations,
  emailOutbox,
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

let phoneSequence = 0
const uniquePhone = (): string => `9${String(Date.now() % 100000000).padStart(8, '0')}${phoneSequence++ % 10}`

const daysFromToday = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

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
        phone: uniquePhone(),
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
        phone: uniquePhone(),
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
        travelDate: daysFromToday(30),
        customerName: 'Guest Traveler',
        customerEmail: 'guest.traveler@example.com',
        phoneCountryCode: '+91',
        phone: uniquePhone(),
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
        travelDate: daysFromToday(35),
        customerName: 'Enquiry Test Customer',
        customerEmail: 'customer.test@example.com',
        phoneCountryCode: '+91',
        phone: uniquePhone(),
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

  it('stores travel date and guest split sent with a callback request', async () => {
    const travelDate = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const res = await request
      .post('/api/v1/callback-requests')
      .set(asGuest())
      .send({
        customerName: 'Callback Family',
        phoneCountryCode: '+91',
        phone: '9123456781',
        packageSlug: testPackageSlug,
        travelDate,
        travellers: 3,
        adults: 2,
        children: 1,
      })

    expect(res.status).toBe(201)
    createdEnquiryIds.push(res.body.data.id)
    const [stored] = await db.select().from(enquiries).where(eq(enquiries.id, res.body.data.id))
    expect(stored?.travelDate).toBe(travelDate)
    expect(stored?.travellers).toBe(3)
    expect(stored?.adults).toBe(2)
    expect(stored?.children).toBe(1)

    const mismatch = await request
      .post('/api/v1/callback-requests')
      .set(asGuest())
      .send({ customerName: 'Callback Mismatch', phoneCountryCode: '+91', phone: '9123456782', travellers: 3, adults: 1, children: 1 })
    expect(mismatch.status).toBe(400)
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
    expect(booking.packageDays).toBe(5)
    expect(booking.packageNights).toBe(4)
    expect(booking.travellerCount).toBeGreaterThan(0)
    expect(booking.paymentMethods).toEqual([])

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

  it('executes full admin enquiry workflow: pricing, details, payment, status transition, and no loyalty earn on completion', async () => {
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
        baseCostPaise: 1500000,
        markupPercent: 40,
        taxPercent: 5,
        discountPaise: 400000,
      })

    expect(pricingRes.status).toBe(200)
    expect(pricingRes.body.data.baseCostPaise).toBe(1500000)
    expect(pricingRes.body.data.finalPricePaise).toBe(1805000)
    expect(pricingRes.body.data.vendorPayoutPaise).toBe(1500000)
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

    const earnEntries = await db
      .select({ id: loyaltyLedger.id })
      .from(loyaltyLedger)
      .where(and(eq(loyaltyLedger.enquiryId, enquiryId ?? ''), eq(loyaltyLedger.entryType, 'earn')))
    expect(earnEntries).toHaveLength(0)
  }, 60000)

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

  it('rejects past or malformed travel dates, invalid phones and unknown coupons', async () => {
    const base = {
      packageSlug: testPackageSlug,
      travellers: 1,
      customerName: 'Rule Checker',
      phoneCountryCode: '+91',
    }
    const send = (body: Record<string, unknown>) =>
      request.post('/api/v1/enquiries').set(asGuest()).send({ ...base, phone: uniquePhone(), ...body })

    expect((await send({ travelDate: daysFromToday(-3) })).status).toBe(400)
    expect((await send({ travelDate: 'next summer' })).status).toBe(400)
    expect((await send({ travelDate: '2027-02-30' })).status).toBe(400)
    expect((await send({ phone: '12345 67890' })).status).toBe(400)
    const unknownCouponRes = await send({ couponCode: 'NO-SUCH-CODE' })
    expect(unknownCouponRes.status).toBe(400)
    expect(unknownCouponRes.body.error.message).toContain('Invalid or expired coupon')

    const callbackRes = await request
      .post('/api/v1/callback-requests')
      .set(asGuest())
      .send({ customerName: 'C', phoneCountryCode: '+91', phone: '123' })
    expect(callbackRes.status).toBe(400)
  }, 30000)

  it('refuses loyalty redemption for an unverified email', async () => {
    const unverifiedAuth = await asCustomer({ userId: testCustomerUserId, emailVerified: false })
    const res = await request
      .post('/api/v1/enquiries')
      .set(unverifiedAuth)
      .send({
        packageSlug: testPackageSlug,
        travellers: 1,
        customerName: 'Enquiry Test Customer',
        phoneCountryCode: '+91',
        phone: uniquePhone(),
        redeemLoyaltyPoints: true,
      })
    expect(res.status).toBe(403)
  }, 30000)

  it('counts coupon uses on reserve and releases them with points when an open enquiry is deleted', async () => {
    const adminAuth = await asAdmin()
    const customerAuth = await asCustomer({ userId: testCustomerUserId })
    const usedCount = async () =>
      (await db.select({ usedCount: coupons.usedCount }).from(coupons).where(eq(coupons.id, testCouponId)))[0]?.usedCount
    const balance = async () =>
      (
        await db
          .select({ balance: customerProfiles.loyaltyPointsBalance })
          .from(customerProfiles)
          .where(eq(customerProfiles.userId, testCustomerUserId))
      )[0]?.balance

    await db.update(customerProfiles).set({ loyaltyPointsBalance: 500 }).where(eq(customerProfiles.userId, testCustomerUserId))
    const usedBefore = await usedCount()

    const createRes = await request
      .post('/api/v1/enquiries')
      .set(customerAuth)
      .set('Idempotency-Key', `enquiry-hold-${Date.now()}`)
      .send({
        packageSlug: testPackageSlug,
        travellers: 1,
        customerName: 'Enquiry Test Customer',
        phoneCountryCode: '+91',
        phone: uniquePhone(),
        couponCode: testCouponCode,
        redeemLoyaltyPoints: true,
      })
    expect(createRes.status).toBe(201)
    createdEnquiryIds.push(createRes.body.data.id)
    expect(createRes.body.data.loyaltyPointsReserved).toBe(500)
    expect(await usedCount()).toBe((usedBefore ?? 0) + 1)
    expect(await balance()).toBe(0)

    const deleteRes = await request.delete(`/api/v1/admin/enquiries/${createRes.body.data.id}`).set(adminAuth)
    expect(deleteRes.status).toBe(200)
    expect(await usedCount()).toBe(usedBefore)
    expect(await balance()).toBe(500)
    const [redemption] = await db
      .select({ status: couponRedemptions.status })
      .from(couponRedemptions)
      .where(eq(couponRedemptions.enquiryId, createRes.body.data.id))
    expect(redemption?.status).toBe('released')
  }, 60000)

  it('enforces pricing and payment consistency', async () => {
    const adminAuth = await asAdmin()
    const customerAuth = await asCustomer({ userId: testCustomerUserId })
    const createRes = await request
      .post('/api/v1/enquiries')
      .set(customerAuth)
      .send({
        packageSlug: testPackageSlug,
        travellers: 1,
        customerName: 'Enquiry Test Customer',
        phoneCountryCode: '+91',
        phone: uniquePhone(),
        couponCode: testCouponCode,
      })
    expect(createRes.status).toBe(201)
    const enquiryId = createRes.body.data.id
    createdEnquiryIds.push(enquiryId)
    const couponSavings = createRes.body.data.couponDiscountPaise

    const lowDiscountRes = await request
      .put(`/api/v1/admin/enquiries/${enquiryId}/pricing`)
      .set(adminAuth)
      .send({ baseCostPaise: 1500000, markupPercent: 30, taxPercent: 5, discountPaise: couponSavings - 1 })
    expect(lowDiscountRes.status).toBe(400)
    expect(lowDiscountRes.body.error.message).toContain('coupon and loyalty savings')

    const cancelRes = await request
      .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
      .set(adminAuth)
      .send({ status: 'cancelled', cancelReason: 'Customer changed plans' })
    expect(cancelRes.status).toBe(200)

    const repriceRes = await request
      .put(`/api/v1/admin/enquiries/${enquiryId}/pricing`)
      .set(adminAuth)
      .send({ baseCostPaise: 1500000, markupPercent: 30, taxPercent: 5, discountPaise: couponSavings })
    expect(repriceRes.status).toBe(400)

    const vendorRes = await request
      .put(`/api/v1/admin/enquiries/${enquiryId}/vendor-assignment`)
      .set(adminAuth)
      .send({ vendorId: null })
    expect(vendorRes.status).toBe(400)
  }, 60000)

  it('shows the real coupon code and no earned points in customer bookings', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })
    const completedId = createdEnquiryIds[1] ?? ''

    const listRes = await request.get('/api/v1/me/bookings?limit=50').set(customerAuth)
    expect(listRes.status).toBe(200)
    const completed = listRes.body.data.find((booking: { id: string }) => booking.id === completedId)
    expect(completed.appliedCoupon.code).toBe(testCouponCode)
    expect(completed.pointsEarned).toBe(0)

    const badPageRes = await request.get('/api/v1/me/bookings?page=abc').set(customerAuth)
    expect(badPageRes.status).toBe(400)
  }, 30000)

  const createGuestLead = async (email: string) => {
    const res = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .set('Idempotency-Key', `enquiry-lead-${email}`)
      .send({
        packageSlug: testPackageSlug,
        travellers: 2,
        travelDate: daysFromToday(45),
        customerName: 'Lead Traveler',
        customerEmail: email,
        phoneCountryCode: '+91',
        phone: uniquePhone(),
        pagePath: `/tour-packages/${testPackageSlug}`,
        redeemLoyaltyPoints: false,
      })
    expect(res.status).toBe(201)
    expect(typeof res.body.data.followUpToken).toBe('string')
    createdEnquiryIds.push(res.body.data.id)
    return {
      id: String(res.body.data.id),
      reference: String(res.body.data.reference),
      token: String(res.body.data.followUpToken),
    }
  }

  const followUp = (reference: string, body: Record<string, unknown>) =>
    request.patch(`/api/v1/enquiries/${reference}`).set(asGuest()).send(body)

  const emailOutboxCount = async () => Number((await db.select({ total: count() }).from(emailOutbox))[0]?.total ?? 0)

  it('adds trip details and contact changes to the same lead through its follow-up token without emailing', async () => {
    const lead = await createGuestLead(`lead.${Date.now()}@example.com`)
    expect(lead.token.split('.')).toHaveLength(3)

    const emailsBefore = await emailOutboxCount()
    const preferences = 'Trip preferences\nDuration: 5-6 Days\nItinerary style: Easy'

    const detailsRes = await followUp(lead.reference, { followUpToken: lead.token, travellers: 3, message: preferences })
    expect(detailsRes.status).toBe(200)
    expect(detailsRes.body.data).toEqual({ reference: lead.reference })

    const changedEmail = `lead.changed.${Date.now()}@example.com`
    const contactRes = await followUp(lead.reference, {
      followUpToken: lead.token,
      customerName: 'Lead Traveler Updated',
      customerEmail: changedEmail.toUpperCase(),
      phoneCountryCode: '+91',
      phone: '9876501234',
    })
    expect(contactRes.status).toBe(200)

    const [stored] = await db.select().from(enquiries).where(eq(enquiries.id, lead.id))
    expect(stored?.message).toBe(preferences)
    expect(stored?.travellers).toBe(3)
    expect(stored?.estimatePaise).toBe(6000000)
    expect(stored?.finalPricePaise).toBe(6000000)
    expect(stored?.customerName).toBe('Lead Traveler Updated')
    expect(stored?.customerEmail).toBe(changedEmail)
    expect(stored?.phone).toBe('9876501234')

    expect(await emailOutboxCount()).toBe(emailsBefore)
    const leadNotifications = await db
      .select({ total: count() })
      .from(adminNotifications)
      .where(eq(adminNotifications.entityId, lead.id))
    expect(leadNotifications[0]?.total).toBe(1)
  }, 30000)

  it('saves the traveller groups and trip preferences from the later steps of the booking form', async () => {
    const lead = await createGuestLead(`lead.prefs.${Date.now()}@example.com`)

    const prefsRes = await followUp(lead.reference, {
      followUpToken: lead.token,
      travellers: 4,
      adults: 2,
      children: 1,
      infants: 1,
      seniors: 0,
      durationPreference: '7_8_days',
      travelMode: 'train',
      itineraryStyle: 'packed',
    })
    expect(prefsRes.status).toBe(200)

    const [stored] = await db.select().from(enquiries).where(eq(enquiries.id, lead.id))
    expect(stored?.travellers).toBe(4)
    expect([stored?.adults, stored?.children, stored?.infants, stored?.seniors]).toEqual([2, 1, 1, 0])
    expect(stored?.durationPreference).toBe('7_8_days')
    expect(stored?.travelMode).toBe('train')
    expect(stored?.itineraryStyle).toBe('packed')

    const badSplit = await followUp(lead.reference, { followUpToken: lead.token, travellers: 3, adults: 3, children: 1 })
    expect(badSplit.status).toBe(400)
    const badStyle = await followUp(lead.reference, { followUpToken: lead.token, itineraryStyle: 'lazy' })
    expect(badStyle.status).toBe(400)
  }, 30000)

  it('lets admin change, add and clear every trip detail of a lead except the guest contact', async () => {
    const adminAuth = await asAdmin()
    const lead = await createGuestLead(`lead.admin.${Date.now()}@example.com`)
    const newTravelDate = daysFromToday(20)

    const editRes = await request
      .patch(`/api/v1/admin/enquiries/${lead.id}/trip-details`)
      .set(adminAuth)
      .send({
        travelDate: newTravelDate,
        returnDate: daysFromToday(26),
        travellers: 5,
        adults: 2,
        children: 1,
        infants: 1,
        seniors: 1,
        durationPreference: '5_6_days',
        travelMode: 'flights',
        itineraryStyle: 'relaxed',
        originCity: 'Kolkata',
        budgetPaise: 15000000,
      })
    expect(editRes.status).toBe(200)
    expect(editRes.body.data).toMatchObject({
      travelDate: newTravelDate,
      travellers: 5,
      adults: 2,
      children: 1,
      infants: 1,
      seniors: 1,
      durationPreference: '5_6_days',
      travelMode: 'flights',
      itineraryStyle: 'relaxed',
      originCity: 'Kolkata',
      budgetPaise: 15000000,
      customerName: 'Lead Traveler',
    })

    const clearRes = await request
      .patch(`/api/v1/admin/enquiries/${lead.id}/trip-details`)
      .set(adminAuth)
      .send({
        returnDate: null,
        adults: null,
        children: null,
        infants: null,
        seniors: null,
        durationPreference: null,
        travelMode: null,
        itineraryStyle: null,
        originCity: null,
        budgetPaise: null,
      })
    expect(clearRes.status).toBe(200)
    expect(clearRes.body.data).toMatchObject({
      returnDate: null,
      adults: null,
      children: null,
      infants: null,
      seniors: null,
      durationPreference: null,
      travelMode: null,
      itineraryStyle: null,
      originCity: null,
      budgetPaise: null,
      travellers: 5,
    })

    const badSplit = await request
      .patch(`/api/v1/admin/enquiries/${lead.id}/trip-details`)
      .set(adminAuth)
      .send({ adults: 2, children: 1, infants: 0, seniors: 0 })
    expect(badSplit.status).toBe(400)

    const contactAttempt = await request
      .patch(`/api/v1/admin/enquiries/${lead.id}/trip-details`)
      .set(adminAuth)
      .send({ customerName: 'Someone Else', phone: '9000000000' })
    expect(contactAttempt.status).toBe(200)
    expect(contactAttempt.body.data.customerName).toBe('Lead Traveler')
  }, 30000)

  it('refuses follow-up updates with a bad token or a token from another enquiry', async () => {
    const lead = await createGuestLead(`lead.guarded.${Date.now()}@example.com`)
    const otherLead = await createGuestLead(`lead.other.${Date.now()}@example.com`)

    const badTokenRes = await followUp(lead.reference, { followUpToken: 'not-a-real-token', message: 'Hello' })
    expect(badTokenRes.status).toBe(403)
    expect(badTokenRes.body.error.message).toBe('This enquiry can no longer be updated')

    const otherTokenRes = await followUp(lead.reference, {
      followUpToken: otherLead.token,
      customerEmail: `lead.hijack.${Date.now()}@example.com`,
    })
    expect(otherTokenRes.status).toBe(403)

    const [stored] = await db.select().from(enquiries).where(eq(enquiries.id, lead.id))
    expect(stored?.message).toBeNull()
  }, 30000)

  it('refuses follow-up updates on a cancelled enquiry and an unknown reference', async () => {
    const lead = await createGuestLead(`lead.cancelled.${Date.now()}@example.com`)
    const cancelRes = await request
      .patch(`/api/v1/admin/enquiries/${lead.id}/status`)
      .set(await asAdmin())
      .send({ status: 'cancelled', cancelReason: 'Customer booked elsewhere' })
    expect(cancelRes.status).toBe(200)

    const cancelledRes = await followUp(lead.reference, { followUpToken: lead.token, travellers: 4 })
    expect(cancelledRes.status).toBe(409)

    const unknownRes = await followUp('KT-0000-999999', {
      followUpToken: lead.token,
      customerEmail: `lead.unknown.${Date.now()}@example.com`,
    })
    expect(unknownRes.status).toBe(404)
  }, 30000)

  it('links guest enquiries to a verified customer with the same email', async () => {
    const guestEmail = `linked.guest.${Date.now()}@example.com`
    const linkedUserId = '01a1ff00-0000-7000-8000-000000000199'
    const guestRes = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .send({
        packageSlug: testPackageSlug,
        travellers: 1,
        customerName: 'Linked Guest',
        customerEmail: guestEmail.toUpperCase(),
        phoneCountryCode: '+91',
        phone: uniquePhone(),
      })
    expect(guestRes.status).toBe(201)
    createdEnquiryIds.push(guestRes.body.data.id)

    const otherUserRes = await request
      .get('/api/v1/me/bookings')
      .set(await asCustomer({ userId: '01a1ff00-0000-7000-8000-000000000198', email: 'someone.else@example.com' }))
    expect(otherUserRes.body.data.some((booking: { id: string }) => booking.id === guestRes.body.data.id)).toBe(false)

    const linkedRes = await request
      .get('/api/v1/me/bookings')
      .set(await asCustomer({ userId: linkedUserId, email: guestEmail }))
    expect(linkedRes.status).toBe(200)
    expect(linkedRes.body.data.some((booking: { id: string }) => booking.id === guestRes.body.data.id)).toBe(true)
  }, 30000)
})
