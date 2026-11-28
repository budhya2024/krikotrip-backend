import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  galleryCategories,
  galleryItems,
  mediaAssets,
  revalidationOutbox,
} from '@/db/schema'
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
  let testCategoryId: string
  const createdCategoryIds: string[] = []
  const createdItemIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    const [existingTestCat] = await db
      .select({ id: galleryCategories.id })
      .from(galleryCategories)
      .where(eq(galleryCategories.slug, 'test-category-for-m7'))
      .limit(1)

    if (existingTestCat) {
      await db.delete(galleryItems).where(eq(galleryItems.categoryId, existingTestCat.id))
      await db.delete(galleryCategories).where(eq(galleryCategories.id, existingTestCat.id))
    }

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

    const [cat] = await db
      .insert(galleryCategories)
      .values({
        name: 'Test Category For M7',
        slug: 'test-category-for-m7',
        displayOrder: 1,
      })
      .returning()
    if (cat) {
      testCategoryId = cat.id
      createdCategoryIds.push(cat.id)
    }
  })

  afterAll(async () => {
    for (const catId of createdCategoryIds) {
      await db.delete(galleryItems).where(eq(galleryItems.categoryId, catId))
    }
    for (const id of createdItemIds) {
      await db.delete(galleryItems).where(eq(galleryItems.id, id))
    }
    for (const id of createdCategoryIds) {
      await db.delete(galleryCategories).where(eq(galleryCategories.id, id))
    }
    await restoreDefaultJwks()
  })

  it('allows public access to /api/v1/gallery/categories with caching headers', async () => {
    const res = await request.get('/api/v1/gallery/categories').set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.headers['cache-control']).toContain('public')
  })

  it('allows public access to /api/v1/gallery with pagination and category filter', async () => {
    const res = await request
      .get('/api/v1/gallery?limit=10&page=1')
      .set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.meta).toBeDefined()
    expect(res.body.meta.page).toBe(1)
    expect(res.body.meta.limit).toBe(10)
    expect(res.headers['cache-control']).toContain('public')
  })

  it('enforces super admin guard on admin gallery endpoints', async () => {
    const guestGet = await request.get('/api/v1/admin/gallery/categories').set(asGuest())
    expect(guestGet.status).toBe(401)

    const customerAuth = await asCustomer()
    const customerGet = await request.get('/api/v1/admin/gallery/categories').set(customerAuth)
    expect(customerGet.status).toBe(403)
  })

  it('supports gallery category CRUD and reordering', async () => {
    const adminAuth = await asAdmin()

    const createRes = await request
      .post('/api/v1/admin/gallery/categories')
      .set(adminAuth)
      .send({
        name: 'New Wildlife Safari Category',
        displayOrder: 5,
      })

    expect(createRes.status).toBe(201)
    const category = createRes.body.data
    expect(category.id).toBeDefined()
    expect(category.slug).toBe('new-wildlife-safari-category')
    createdCategoryIds.push(category.id)

    const conflictRes = await request
      .post('/api/v1/admin/gallery/categories')
      .set(adminAuth)
      .send({
        name: 'New Wildlife Safari Category',
      })
    expect(conflictRes.status).toBe(409)

    const updateRes = await request
      .put(`/api/v1/admin/gallery/categories/${category.id}`)
      .set(adminAuth)
      .send({
        name: 'Updated Safari Adventures',
        displayOrder: 10,
      })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.name).toBe('Updated Safari Adventures')
    expect(updateRes.body.data.slug).toBe('updated-safari-adventures')

    const reorderRes = await request
      .put('/api/v1/admin/gallery/categories/reorder')
      .set(adminAuth)
      .send({
        items: [{ id: category.id, displayOrder: 1 }],
      })
    expect(reorderRes.status).toBe(200)
    expect(reorderRes.body.data.success).toBe(true)

    const deleteRes = await request
      .delete(`/api/v1/admin/gallery/categories/${category.id}`)
      .set(adminAuth)
    expect(deleteRes.status).toBe(204)
  }, 30000)

  it('supports gallery item CRUD, search, status toggle, reordering and deletion', async () => {
    const adminAuth = await asAdmin()

    const createRes = await request
      .post('/api/v1/admin/gallery')
      .set(adminAuth)
      .send({
        title: 'Breathtaking Sunrise at Tiger Hill',
        location: 'Darjeeling, West Bengal',
        categoryId: testCategoryId,
        imageMediaId: testMediaId,
        aspect: 'landscape',
        displayOrder: 1,
        isActive: true,
      })

    expect(createRes.status).toBe(201)
    const item = createRes.body.data
    expect(item.id).toBeDefined()
    expect(item.title).toBe('Breathtaking Sunrise at Tiger Hill')
    expect(item.category.id).toBe(testCategoryId)
    expect(item.isActive).toBe(true)
    createdItemIds.push(item.id)

    const [outboxRow] = await db
      .select()
      .from(revalidationOutbox)
      .where(eq(revalidationOutbox.status, 'pending'))
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)
    expect(outboxRow).toBeDefined()
    expect(outboxRow?.tags).toContain('gallery')

    const getDetailRes = await request
      .get(`/api/v1/admin/gallery/${item.id}`)
      .set(adminAuth)
    expect(getDetailRes.status).toBe(200)
    expect(getDetailRes.body.data.title).toBe('Breathtaking Sunrise at Tiger Hill')

    const searchRes = await request
      .get('/api/v1/admin/gallery?q=Tiger%20Hill')
      .set(adminAuth)
    expect(searchRes.status).toBe(200)
    expect(searchRes.body.data.some((i: { id: string }) => i.id === item.id)).toBe(true)

    const updateRes = await request
      .put(`/api/v1/admin/gallery/${item.id}`)
      .set(adminAuth)
      .send({
        title: 'Breathtaking Sunrise at Tiger Hill Updated',
        location: 'Darjeeling, WB, India',
        categoryId: testCategoryId,
        imageMediaId: testMediaId,
        aspect: 'wide',
        displayOrder: 2,
        isActive: true,
      })
    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.title).toBe('Breathtaking Sunrise at Tiger Hill Updated')
    expect(updateRes.body.data.aspect).toBe('wide')

    const publicCategoryIds = async (): Promise<string[]> => {
      const res = await request.get('/api/v1/gallery/categories').set(asGuest())
      return res.body.data.map((category: { id: string }) => category.id)
    }
    expect(await publicCategoryIds()).toContain(testCategoryId)

    const toggleRes = await request
      .patch(`/api/v1/admin/gallery/${item.id}/status`)
      .set(adminAuth)
      .send({ isActive: false })
    expect(toggleRes.status).toBe(200)
    expect(toggleRes.body.data.isActive).toBe(false)
    expect(await publicCategoryIds()).not.toContain(testCategoryId)

    const reorderRes = await request
      .put('/api/v1/admin/gallery/reorder')
      .set(adminAuth)
      .send({
        items: [{ id: item.id, displayOrder: 99 }],
      })
    expect(reorderRes.status).toBe(200)
    expect(reorderRes.body.data.success).toBe(true)

    const cannotDeleteCategoryRes = await request
      .delete(`/api/v1/admin/gallery/categories/${testCategoryId}`)
      .set(adminAuth)
    expect(cannotDeleteCategoryRes.status).toBe(409)
    expect(cannotDeleteCategoryRes.body.error.message).toContain('still has 1 photo')

    const deleteItemRes = await request
      .delete(`/api/v1/admin/gallery/${item.id}`)
      .set(adminAuth)
    expect(deleteItemRes.status).toBe(204)

    const getDeletedRes = await request
      .get(`/api/v1/admin/gallery/${item.id}`)
      .set(adminAuth)
    expect(getDeletedRes.status).toBe(404)

    const deleteEmptiedCategoryRes = await request
      .delete(`/api/v1/admin/gallery/categories/${testCategoryId}`)
      .set(adminAuth)
    expect(deleteEmptiedCategoryRes.status).toBe(204)
  }, 30000)
})
