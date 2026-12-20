import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import { galleryItems, mediaAssets, revalidationOutbox } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Gallery module (M7)', () => {
  const { request } = createTestApp()
  let testMediaId: string
  const createdItemIds: string[] = []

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
          externalUrl: 'https://images.unsplash.com/photo-test-gallery',
          kind: 'image',
          mimeType: 'image/webp',
          sizeBytes: 100,
          purpose: 'gallery',
          status: 'ready',
        })
        .returning()
      if (newMedia) {
        testMediaId = newMedia.id
      }
    }
  })

  afterAll(async () => {
    for (const id of createdItemIds) {
      await db.delete(galleryItems).where(eq(galleryItems.id, id))
    }
    await restoreDefaultJwks()
  })

  const publicIds = async (): Promise<string[]> => {
    const res = await request.get('/api/v1/gallery?limit=100').set(asGuest())
    return res.body.data.map((photo: { id: string }) => photo.id)
  }

  it('lists visible photos publicly with pagination and caching headers', async () => {
    const res = await request.get('/api/v1/gallery?limit=10&page=1').set(asGuest())

    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.meta.page).toBe(1)
    expect(res.body.meta.limit).toBe(10)
    expect(res.headers['cache-control']).toContain('public')
    expect((await request.get('/api/v1/gallery/categories').set(asGuest())).status).toBe(404)
  })

  it('enforces the super admin guard on admin gallery endpoints', async () => {
    expect((await request.get('/api/v1/admin/gallery').set(asGuest())).status).toBe(401)
    expect((await request.get('/api/v1/admin/gallery').set(await asCustomer())).status).toBe(403)
  })

  it('adds a photo with only an image, newest first, and stores no empty caption', async () => {
    const adminAuth = await asAdmin()
    const createRes = await request
      .post('/api/v1/admin/gallery')
      .set(adminAuth)
      .send({ imageMediaId: testMediaId, title: '  ' })

    expect(createRes.status).toBe(201)
    const item = createRes.body.data
    createdItemIds.push(item.id)
    expect(item).toMatchObject({ title: null, location: null, isActive: true })
    expect(item.imageUrl).not.toBe('')

    const firstPage = await request.get('/api/v1/gallery?limit=1').set(asGuest())
    expect(firstPage.body.data[0].id).toBe(item.id)
    expect(Object.keys(firstPage.body.data[0]).sort()).toEqual(['id', 'imageMediaId', 'imageUrl', 'location', 'title'])
  })

  it('updates the caption, hides, shows and deletes a photo', async () => {
    const adminAuth = await asAdmin()
    const createRes = await request
      .post('/api/v1/admin/gallery')
      .set(adminAuth)
      .send({ imageMediaId: testMediaId, title: 'Sunrise at Tiger Hill', location: 'Darjeeling' })
    expect(createRes.status).toBe(201)
    const item = createRes.body.data
    createdItemIds.push(item.id)

    const [outboxRow] = await db
      .select()
      .from(revalidationOutbox)
      .where(eq(revalidationOutbox.status, 'pending'))
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)
    expect(outboxRow?.tags).toContain('gallery')

    const updateRes = await request
      .put(`/api/v1/admin/gallery/${item.id}`)
      .set(adminAuth)
      .send({ imageMediaId: testMediaId, title: 'Sunrise at Tiger Hill, Darjeeling', location: null })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data).toMatchObject({ title: 'Sunrise at Tiger Hill, Darjeeling', location: null })

    const hidden = await request.patch(`/api/v1/admin/gallery/${item.id}/status`).set(adminAuth).send({ isActive: false })
    expect(hidden.body.data.isActive).toBe(false)
    expect(await publicIds()).not.toContain(item.id)

    await request.patch(`/api/v1/admin/gallery/${item.id}/status`).set(adminAuth).send({ isActive: true })
    expect(await publicIds()).toContain(item.id)

    expect((await request.delete(`/api/v1/admin/gallery/${item.id}`).set(adminAuth)).status).toBe(204)
    expect((await request.get(`/api/v1/admin/gallery/${item.id}`).set(adminAuth)).status).toBe(404)
    expect(await publicIds()).not.toContain(item.id)
  }, 30000)

  it('rejects a photo without an existing image', async () => {
    const res = await request
      .post('/api/v1/admin/gallery')
      .set(await asAdmin())
      .send({ imageMediaId: '01a20000-0000-7000-8000-000000000000' })
    expect(res.status).toBe(400)
  })
})
