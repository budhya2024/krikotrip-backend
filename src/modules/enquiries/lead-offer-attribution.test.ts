import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { adminNotifications, destinations, enquiries, homeOffers, mediaAssets, tourPackages } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import { asAdmin, asGuest, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'

const destinationId = '01a1ff00-0000-7000-8000-000000000201'
const packageId = '01a1ff00-0000-7000-8000-000000000202'
const mediaId = '01a1ff00-0000-7000-8000-000000000203'
const liveOfferId = '01a1ff00-0000-7000-8000-000000000204'
const expiredOfferId = '01a1ff00-0000-7000-8000-000000000205'
const inactiveOfferId = '01a1ff00-0000-7000-8000-000000000206'
const upcomingOfferId = '01a1ff00-0000-7000-8000-000000000207'
const packageSlug = 'lead-offer-attribution-test-tour'

let phoneSequence = 0
const uniquePhone = (): string => `8${String(Date.now() % 100000000).padStart(8, '0')}${phoneSequence++ % 10}`

const dateFromToday = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

describe('Lead offer attribution', () => {
  const { request } = createTestApp()
  const createdEnquiryIds: string[] = []

  const bookWithOffer = async (offerId: string | undefined) => {
    const res = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .send({
        packageSlug,
        travellers: 2,
        travelDate: dateFromToday(40),
        customerName: 'Offer Traveller',
        phone: uniquePhone(),
        ...(offerId ? { offerId } : {}),
      })
    if (res.body.data?.id) createdEnquiryIds.push(res.body.data.id)
    return res
  }

  const adminDetail = async (enquiryId: string) => {
    const res = await request.get(`/api/v1/admin/enquiries/${enquiryId}`).set(await asAdmin())
    expect(res.status).toBe(200)
    return res.body.data
  }

  beforeAll(async () => {
    await installTestJwks()
    await db
      .insert(destinations)
      .values({
        id: destinationId,
        name: 'Offer Test Valley',
        slug: 'offer-test-valley',
        region: 'North India',
        country: 'India',
        summary: 'Destination for lead offer tests',
        isActive: true,
      })
      .onConflictDoNothing()
    await db
      .insert(tourPackages)
      .values({
        id: packageId,
        title: 'Lead Offer Attribution Test Tour',
        slug: packageSlug,
        destinationId,
        locationLabel: 'Offer Test Valley',
        days: 4,
        nights: 3,
        travelType: 'family',
        category: 'luxury',
        pricePaise: 1500000n,
        originalPricePaise: 1800000n,
        shortDescription: 'Lead offer test package',
        overview: 'Lead offer test package overview',
        status: 'published',
        inclusions: ['Hotel'],
      })
      .onConflictDoNothing()
    await db
      .insert(mediaAssets)
      .values({
        id: mediaId,
        source: 'external',
        externalUrl: 'https://images.unsplash.com/photo-lead-offer-test',
        kind: 'image',
        mimeType: 'image/webp',
        sizeBytes: 100,
        purpose: 'offer',
        status: 'ready',
      })
      .onConflictDoNothing()
    const offerBase = { photoMediaId: mediaId, linkUrl: '/tour-packages?promo=TEST', displayOrder: 900 }
    await db
      .insert(homeOffers)
      .values([
        {
          ...offerBase,
          id: liveOfferId,
          title: 'Winter Test Getaway',
          badgeLabel: 'FLAT 25% OFF',
          validFrom: dateFromToday(-5),
          validUntil: dateFromToday(5),
          isActive: true,
        },
        {
          ...offerBase,
          id: expiredOfferId,
          title: 'Expired Test Offer',
          badgeLabel: 'SAVE 10%',
          validFrom: dateFromToday(-30),
          validUntil: dateFromToday(-2),
          isActive: true,
        },
        { ...offerBase, id: inactiveOfferId, title: 'Switched Off Test Offer', badgeLabel: null, isActive: false },
        {
          ...offerBase,
          id: upcomingOfferId,
          title: 'Upcoming Test Offer',
          badgeLabel: null,
          validFrom: dateFromToday(3),
          isActive: true,
        },
      ])
      .onConflictDoNothing()
  })

  afterAll(async () => {
    if (createdEnquiryIds.length > 0) {
      await db.delete(adminNotifications).where(inArray(adminNotifications.entityId, createdEnquiryIds))
      await db.delete(enquiries).where(inArray(enquiries.id, createdEnquiryIds))
    }
    await db
      .delete(homeOffers)
      .where(inArray(homeOffers.id, [liveOfferId, expiredOfferId, inactiveOfferId, upcomingOfferId]))
    await db.delete(mediaAssets).where(eq(mediaAssets.id, mediaId))
    await db.delete(tourPackages).where(eq(tourPackages.id, packageId))
    await db.delete(destinations).where(eq(destinations.id, destinationId))
    restoreDefaultJwks()
  }, 30000)

  it('records a live offer on a booking and shows it in the admin list and detail', async () => {
    const res = await bookWithOffer(liveOfferId)
    expect(res.status).toBe(201)

    const detail = await adminDetail(res.body.data.id)
    expect(detail.offer).toEqual({ id: liveOfferId, title: 'Winter Test Getaway', badgeLabel: 'FLAT 25% OFF' })

    const list = await request
      .get(`/api/v1/admin/enquiries?q=${res.body.data.reference}`)
      .set(await asAdmin())
    expect(list.status).toBe(200)
    const row = list.body.data.find((item: { id: string }) => item.id === res.body.data.id)
    expect(row.offer).toEqual({ id: liveOfferId, title: 'Winter Test Getaway', badgeLabel: 'FLAT 25% OFF' })
  }, 30000)

  it('keeps the offer text the lead came with after the offer is edited', async () => {
    const res = await bookWithOffer(liveOfferId)
    expect(res.status).toBe(201)

    await db.update(homeOffers).set({ title: 'Renamed Test Getaway', badgeLabel: 'FLAT 5% OFF' }).where(eq(homeOffers.id, liveOfferId))
    try {
      const detail = await adminDetail(res.body.data.id)
      expect(detail.offer).toEqual({ id: liveOfferId, title: 'Winter Test Getaway', badgeLabel: 'FLAT 25% OFF' })
    } finally {
      await db.update(homeOffers).set({ title: 'Winter Test Getaway', badgeLabel: 'FLAT 25% OFF' }).where(eq(homeOffers.id, liveOfferId))
    }
  }, 30000)

  it('does not record expired, switched off, not yet started or unknown offers, and still takes the booking', async () => {
    for (const offerId of [expiredOfferId, inactiveOfferId, upcomingOfferId, '01a1ff00-0000-7000-8000-000000000299']) {
      const res = await bookWithOffer(offerId)
      expect(res.status).toBe(201)
      const detail = await adminDetail(res.body.data.id)
      expect(detail.offer).toBeNull()
    }
  }, 60000)

  it('leaves the offer empty when the booking came without one', async () => {
    const res = await bookWithOffer(undefined)
    expect(res.status).toBe(201)
    const detail = await adminDetail(res.body.data.id)
    expect(detail.offer).toBeNull()
  }, 30000)

  it('rejects an offer id that is not a valid id', async () => {
    const res = await bookWithOffer('not-an-offer-id')
    expect(res.status).toBe(400)
  }, 30000)

  it('records a live offer on a callback request', async () => {
    const res = await request
      .post('/api/v1/callback-requests')
      .set(asGuest())
      .send({
        customerName: 'Offer Callback',
        phone: uniquePhone(),
        pagePath: '/tour-packages',
        offerId: liveOfferId,
      })
    expect(res.status).toBe(201)
    createdEnquiryIds.push(res.body.data.id)

    const detail = await adminDetail(res.body.data.id)
    expect(detail.offer).toEqual({ id: liveOfferId, title: 'Winter Test Getaway', badgeLabel: 'FLAT 25% OFF' })
  }, 30000)

  it('keeps the recorded offer text when the offer is deleted', async () => {
    const res = await bookWithOffer(liveOfferId)
    expect(res.status).toBe(201)

    await db.update(homeOffers).set({ deletedAt: new Date() }).where(eq(homeOffers.id, liveOfferId))
    try {
      const detail = await adminDetail(res.body.data.id)
      expect(detail.offer?.title).toBe('Winter Test Getaway')
    } finally {
      await db.update(homeOffers).set({ deletedAt: null }).where(eq(homeOffers.id, liveOfferId))
    }
  }, 30000)
})
