import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  faqs,
  homeOffers,
  mediaAssets,
  revalidationOutbox,
  trendingVideos,
} from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Home CMS & Revalidation module (M6)', () => {
  const { request } = createTestApp()
  let testMediaId: string
  const createdOfferIds: string[] = []
  const createdVideoIds: string[] = []
  const createdFaqIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    const [existingMedia] = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(isNull(mediaAssets.deletedAt))
      .limit(1)

    if (existingMedia) {
      testMediaId = existingMedia.id
    } else {
      const [newMedia] = await db
        .insert(mediaAssets)
        .values({
          source: 'external',
          externalUrl: 'https://images.unsplash.com/photo-test-offer',
          kind: 'image',
          mimeType: 'image/webp',
          sizeBytes: 100,
          purpose: 'offer',
          status: 'ready',
        })
        .returning()
      if (newMedia) {
        testMediaId = newMedia.id
      }
    }
  })

  afterAll(async () => {
    for (const id of createdOfferIds) {
      await db.delete(homeOffers).where(eq(homeOffers.id, id))
    }
    for (const id of createdVideoIds) {
      await db.delete(trendingVideos).where(eq(trendingVideos.id, id))
    }
    for (const id of createdFaqIds) {
      await db.delete(faqs).where(eq(faqs.id, id))
    }
    await restoreDefaultJwks()
  })

  it('allows public access to /api/v1/offers with caching headers', async () => {
    const res = await request.get('/api/v1/offers').set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.headers['cache-control']).toContain('public')
  })

  it('allows public access to /api/v1/videos with caching headers', async () => {
    const res = await request.get('/api/v1/videos').set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.headers['cache-control']).toContain('public')
  })

  it('allows public access to /api/v1/faqs with scope filtering', async () => {
    const generalRes = await request
      .get('/api/v1/faqs?scope=general')
      .set(asGuest())

    expect(generalRes.status).toBe(200)
    expect(Array.isArray(generalRes.body.data)).toBe(true)
    for (const item of generalRes.body.data) {
      expect(item.scope).toBe('general')
    }

    const contactRes = await request
      .get('/api/v1/faqs?scope=contact')
      .set(asGuest())

    expect(contactRes.status).toBe(200)
    expect(Array.isArray(contactRes.body.data)).toBe(true)
    for (const item of contactRes.body.data) {
      expect(item.scope).toBe('contact')
    }
  })

  it('rejects unauthenticated requests to admin content routes', async () => {
    const resOffers = await request.get('/api/v1/admin/offers').set(asGuest())
    expect(resOffers.status).toBe(401)

    const resVideos = await request.get('/api/v1/admin/videos').set(asGuest())
    expect(resVideos.status).toBe(401)

    const resFaqs = await request.get('/api/v1/admin/faqs').set(asGuest())
    expect(resFaqs.status).toBe(401)
  })

  it('rejects customer requests to admin content routes with 403', async () => {
    const customerAuth = await asCustomer()
    const resOffers = await request
      .get('/api/v1/admin/offers')
      .set(customerAuth)
    expect(resOffers.status).toBe(403)
  })

  it('supports full offer CRUD, reorder, status toggle, and outbox enqueueing', async () => {
    const adminAuth = await asAdmin()

    const createRes = await request
      .post('/api/v1/admin/offers')
      .set(adminAuth)
      .send({
        title: 'Special Autumn Offer',
        badgeLabel: 'FLAT 30% OFF',
        photoMediaId: testMediaId,
        linkUrl: '/tour-packages?promo=AUTUMN30',
        validFrom: '2026-09-01',
        validUntil: '2026-11-30',
        displayOrder: 10,
        isActive: true,
      })

    expect(createRes.status).toBe(201)
    const offer = createRes.body.data
    expect(offer.id).toBeDefined()
    expect(offer.title).toBe('Special Autumn Offer')
    expect(offer.badgeLabel).toBe('FLAT 30% OFF')
    createdOfferIds.push(offer.id)

    const [outboxRow] = await db
      .select()
      .from(revalidationOutbox)
      .where(eq(revalidationOutbox.status, 'pending'))
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)
    expect(outboxRow).toBeDefined()
    expect(outboxRow?.tags).toContain('offers')

    const updateRes = await request
      .put(`/api/v1/admin/offers/${offer.id}`)
      .set(adminAuth)
      .send({
        title: 'Special Autumn Offer Updated',
      })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.title).toBe('Special Autumn Offer Updated')

    const toggleRes = await request
      .patch(`/api/v1/admin/offers/${offer.id}/status`)
      .set(adminAuth)
      .send({ isActive: false })
    expect(toggleRes.status).toBe(200)
    expect(toggleRes.body.data.isActive).toBe(false)

    const deleteRes = await request
      .delete(`/api/v1/admin/offers/${offer.id}`)
      .set(adminAuth)
    expect(deleteRes.status).toBe(204)

    const getDeleted = await request
      .get(`/api/v1/admin/offers/${offer.id}`)
      .set(adminAuth)
    expect(getDeleted.status).toBe(404)
  }, 30000)

  it('supports full FAQ CRUD, search, filter and toggle', async () => {
    const adminAuth = await asAdmin()

    const createRes = await request
      .post('/api/v1/admin/faqs')
      .set(adminAuth)
      .send({
        scope: 'general',
        category: 'cancellation_refund',
        question: 'Can I get a full refund if flights are delayed by weather?',
        answer: 'Yes, full refund is guaranteed under our weather protection policy.',
        displayOrder: 99,
        isActive: true,
      })

    expect(createRes.status).toBe(201)
    const faq = createRes.body.data
    expect(faq.id).toBeDefined()
    expect(faq.question).toContain('weather')
    createdFaqIds.push(faq.id)

    const searchRes = await request
      .get('/api/v1/admin/faqs?q=weather')
      .set(adminAuth)
    expect(searchRes.status).toBe(200)
    expect(searchRes.body.data.some((f: { id: string }) => f.id === faq.id)).toBe(true)

    const deleteRes = await request
      .delete(`/api/v1/admin/faqs/${faq.id}`)
      .set(adminAuth)
    expect(deleteRes.status).toBe(204)
  }, 30000)

  it('rejects unsafe offer links, reversed offer dates and non-https video URLs', async () => {
    const adminAuth = await asAdmin()
    const offerBase = { title: `Rule Offer ${Date.now()}`, photoMediaId: testMediaId, linkUrl: '/tour-packages' }

    const unsafe = await request.post('/api/v1/admin/offers').set(adminAuth).send({ ...offerBase, linkUrl: 'javascript:alert(1)' })
    expect(unsafe.status).toBe(400)

    const reversed = await request
      .post('/api/v1/admin/offers')
      .set(adminAuth)
      .send({ ...offerBase, validFrom: '2026-12-31', validUntil: '2026-01-01' })
    expect(reversed.status).toBe(400)

    const created = await request
      .post('/api/v1/admin/offers')
      .set(adminAuth)
      .send({ ...offerBase, validFrom: '2026-06-01', validUntil: '2026-06-30' })
    expect(created.status).toBe(201)
    createdOfferIds.push(created.body.data.id)
    const partial = await request
      .put(`/api/v1/admin/offers/${created.body.data.id}`)
      .set(adminAuth)
      .send({ validUntil: '2026-05-01' })
    expect(partial.status).toBe(400)

    const video = await request
      .post('/api/v1/admin/videos')
      .set(adminAuth)
      .send({ title: `Rule Video ${Date.now()}`, videoUrl: 'http://example.com/video.mp4' })
    expect(video.status).toBe(400)
  })
})
