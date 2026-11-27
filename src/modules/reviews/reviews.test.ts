import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  adminNotifications,
  customerProfiles,
  destinations,
  reviewHelpfulVotes,
  reviews,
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

describe('Reviews & Testimonials Module (M14-B1 to M14-B3)', () => {
  const { request } = createTestApp()

  const testCustomerUserId = '01a2ff00-0000-7000-8000-000000000201'
  const testCustomerUserId2 = '01a2ff00-0000-7000-8000-000000000202'
  const testDestinationId = '01a2ff00-0000-7000-8000-000000000203'
  const testPackageId = '01a2ff00-0000-7000-8000-000000000204'
  const testPackageSlug = 'review-test-kashmir-tour'

  const createdReviewIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    await db
      .insert(destinations)
      .values({
        id: testDestinationId,
        name: 'Kashmir Reviews Destination',
        slug: 'kashmir-reviews-destination',
        region: 'North India',
        country: 'India',
        summary: 'Beautiful valleys for testing reviews',
        isActive: true,
      })
      .onConflictDoNothing()

    await db
      .insert(tourPackages)
      .values({
        id: testPackageId,
        title: 'Review Test Kashmir Tour',
        slug: testPackageSlug,
        destinationId: testDestinationId,
        locationLabel: 'Srinagar, Kashmir',
        days: 4,
        nights: 3,
        travelType: 'family',
        category: 'luxury',
        pricePaise: 1500000n,
        shortDescription: 'Review test short description',
        overview: 'Review test overview',
        status: 'published',
      })
      .onConflictDoNothing()

    await db
      .insert(customerProfiles)
      .values([
        {
          userId: testCustomerUserId,
          fullName: 'Reviewer Customer One',
          location: 'Delhi, India',
        },
        {
          userId: testCustomerUserId2,
          fullName: 'Reviewer Customer Two',
          location: 'Mumbai, India',
        },
      ])
      .onConflictDoNothing()
  }, 30000)

  afterAll(async () => {
    if (createdReviewIds.length > 0) {
      await db
        .delete(reviewHelpfulVotes)
        .where(inArray(reviewHelpfulVotes.reviewId, createdReviewIds))
      await db
        .delete(adminNotifications)
        .where(inArray(adminNotifications.entityId, createdReviewIds))
      await db
        .delete(reviews)
        .where(inArray(reviews.id, createdReviewIds))
    }

    await db
      .delete(customerProfiles)
      .where(
        inArray(customerProfiles.userId, [testCustomerUserId, testCustomerUserId2]),
      )
    await db
      .delete(tourPackages)
      .where(eq(tourPackages.id, testPackageId))
    await db
      .delete(destinations)
      .where(eq(destinations.id, testDestinationId))

    restoreDefaultJwks()
  }, 30000)

  it('rejects public reviews request for non-existent package slug', async () => {
    const res = await request.get('/api/v1/packages/non-existent-package-slug-xyz/reviews')
    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('NOT_FOUND')
  })

  it('returns empty list and zero summary for newly seeded package', async () => {
    const res = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual([])
    expect(res.body.summary.reviewsCount).toBe(0)
    expect(res.body.summary.ratingAvg).toBe('0.00')
    expect(res.body.summary.ratingDistribution['5']).toBe(0)
  })

  it('rejects unauthenticated review submission', async () => {
    const res = await request
      .post(`/api/v1/packages/${testPackageSlug}/reviews`)
      .set(asGuest())
      .send({
        rating: 5,
        comment: 'Amazing trip! Loved the views and houseboat stay.',
      })

    expect(res.status).toBe(401)
  })

  it('rejects invalid review rating and comment length', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })

    const invalidRatingRes = await request
      .post(`/api/v1/packages/${testPackageSlug}/reviews`)
      .set(customerAuth)
      .send({
        rating: 6,
        comment: 'Great Kashmir experience!',
      })
    expect(invalidRatingRes.status).toBe(400)

    const invalidCommentRes = await request
      .post(`/api/v1/packages/${testPackageSlug}/reviews`)
      .set(customerAuth)
      .send({
        rating: 5,
        comment: 'Bad',
      })
    expect(invalidCommentRes.status).toBe(400)
  })

  let customerReviewId: string

  it('creates customer review as pending when not auto-approved and unverified', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })

    const res = await request
      .post(`/api/v1/packages/${testPackageSlug}/reviews`)
      .set(customerAuth)
      .send({
        rating: 5,
        title: 'Wonderful family vacation',
        comment: 'Everything was smooth and the hotels were top notch.',
        tripType: 'family',
      })

    expect(res.status).toBe(201)
    expect(res.body.status).toBe('pending')
    expect(res.body.data.rating).toBe(5)
    expect(res.body.data.authorName).toBe('Reviewer Customer One')
    expect(res.body.data.verifiedBooking).toBe(false)

    customerReviewId = res.body.data.id
    createdReviewIds.push(customerReviewId)

    const publicList = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(publicList.status).toBe(200)
    expect(publicList.body.data).toEqual([])
    expect(publicList.body.summary.reviewsCount).toBe(0)
  })

  it('rejects duplicate review from same customer for the same package', async () => {
    const customerAuth = await asCustomer({ userId: testCustomerUserId })

    const res = await request
      .post(`/api/v1/packages/${testPackageSlug}/reviews`)
      .set(customerAuth)
      .send({
        rating: 4,
        comment: 'Trying to review again from same account.',
      })

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('CONFLICT')
  })

  it('toggles helpful vote on review with authentication', async () => {
    const unauthRes = await request
      .post(`/api/v1/reviews/${customerReviewId}/helpful`)
      .set(asGuest())

    expect(unauthRes.status).toBe(401)

    const voterAuth = await asCustomer({ userId: testCustomerUserId2 })

    const vote1 = await request
      .post(`/api/v1/reviews/${customerReviewId}/helpful`)
      .set(voterAuth)

    expect(vote1.status).toBe(200)
    expect(vote1.body.data.helpful).toBe(true)
    expect(vote1.body.data.helpfulCount).toBe(1)

    const vote2 = await request
      .post(`/api/v1/reviews/${customerReviewId}/helpful`)
      .set(voterAuth)

    expect(vote2.status).toBe(200)
    expect(vote2.body.data.helpful).toBe(false)
    expect(vote2.body.data.helpfulCount).toBe(0)
  })

  let adminCreatedReviewId: string

  it('allows super admin to create an approved review and update package rating aggregates', async () => {
    const adminAuth = await asAdmin()

    const res = await request
      .post('/api/v1/admin/reviews')
      .set(adminAuth)
      .send({
        packageId: testPackageId,
        authorName: 'Admin Seeded Reviewer',
        authorLocation: 'Mumbai, India',
        rating: 4,
        title: 'Superb travel experience',
        comment: 'Clean vehicle, polite driver and delicious food throughout the tour.',
        tripType: 'couple',
        status: 'approved',
        showOnPackage: true,
        showOnHome: true,
        verifiedBooking: true,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.status).toBe('approved')
    expect(res.body.data.showOnPackage).toBe(true)
    expect(res.body.data.showOnHome).toBe(true)

    adminCreatedReviewId = res.body.data.id
    createdReviewIds.push(adminCreatedReviewId)

    const publicList = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(publicList.status).toBe(200)
    expect(publicList.body.data.length).toBe(1)
    expect(publicList.body.summary.reviewsCount).toBe(1)
    expect(publicList.body.summary.ratingAvg).toBe('4.00')
    expect(publicList.body.summary.ratingDistribution['4']).toBe(1)

    const testimonials = await request.get('/api/v1/testimonials')
    expect(testimonials.status).toBe(200)
    const matched = testimonials.body.data.find(
      (t: { id: string; packageTitle: string }) => t.id === adminCreatedReviewId,
    )
    expect(matched).toBeDefined()
    expect(matched?.packageTitle).toBe('Review Test Kashmir Tour')
  })

  it('allows super admin to list reviews with status facets and filters', async () => {
    const adminAuth = await asAdmin()

    const res = await request
      .get(`/api/v1/admin/reviews?packageId=${testPackageId}`)
      .set(adminAuth)

    expect(res.status).toBe(200)
    expect(res.body.data.length).toBe(2)
    expect(res.body.facets.byStatus.pending).toBeGreaterThanOrEqual(1)
    expect(res.body.facets.byStatus.approved).toBeGreaterThanOrEqual(1)
  })

  it('allows super admin to approve pending customer review and recomputes aggregates', async () => {
    const adminAuth = await asAdmin()

    const res = await request
      .patch(`/api/v1/admin/reviews/${customerReviewId}/status`)
      .set(adminAuth)
      .send({ status: 'approved' })

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('approved')
    expect(res.body.data.showOnPackage).toBe(true)

    const publicList = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(publicList.status).toBe(200)
    expect(publicList.body.data.length).toBe(2)
    expect(publicList.body.summary.reviewsCount).toBe(2)
    expect(publicList.body.summary.ratingAvg).toBe('4.50')
    expect(publicList.body.summary.ratingDistribution['5']).toBe(1)
    expect(publicList.body.summary.ratingDistribution['4']).toBe(1)
  })

  it('allows super admin to reply to a review', async () => {
    const adminAuth = await asAdmin()

    const res = await request
      .put(`/api/v1/admin/reviews/${customerReviewId}/reply`)
      .set(adminAuth)
      .send({
        reply: 'Thank you for choosing KrikoTrip! We are delighted you enjoyed your tour.',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.adminReply).toContain('Thank you for choosing KrikoTrip')
    expect(res.body.data.adminRepliedAt).toBeDefined()

    const publicList = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(publicList.status).toBe(200)
    const customerRev = publicList.body.data.find(
      (r: { id: string; adminReply: string | null }) => r.id === customerReviewId,
    )
    expect(customerRev?.adminReply).toContain('Thank you for choosing KrikoTrip')
  })

  it('allows super admin to soft delete a review and recomputes package aggregates', async () => {
    const adminAuth = await asAdmin()

    const res = await request
      .delete(`/api/v1/admin/reviews/${customerReviewId}`)
      .set(adminAuth)

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)

    const publicList = await request.get(`/api/v1/packages/${testPackageSlug}/reviews`)
    expect(publicList.status).toBe(200)
    expect(publicList.body.data.length).toBe(1)
    expect(publicList.body.summary.reviewsCount).toBe(1)
    expect(publicList.body.summary.ratingAvg).toBe('4.00')
  })
})
