import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  blogCategories,
  blogPosts,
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

describe('Blogs module (M8)', () => {
  const { request } = createTestApp()
  let testMediaId: string
  let testCategoryId: string
  const createdCategoryIds: string[] = []
  const createdPostIds: string[] = []

  const runSuffix = Date.now().toString(36)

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
          externalUrl: 'https://images.unsplash.com/photo-test-blogs',
          kind: 'image',
          mimeType: 'image/webp',
          sizeBytes: 100,
          purpose: 'blog_cover',
          status: 'ready',
        })
        .returning()
      if (newMedia) {
        testMediaId = newMedia.id
      }
    }

    const [cat] = await db
      .insert(blogCategories)
      .values({
        name: `Test Category For M8 ${runSuffix}`,
        slug: `test-category-for-m8-${runSuffix}`,
        displayOrder: 99,
      })
      .returning()
    if (cat) {
      testCategoryId = cat.id
      createdCategoryIds.push(cat.id)
    }
  })

  afterAll(async () => {
    for (const catId of createdCategoryIds) {
      await db.delete(blogPosts).where(eq(blogPosts.categoryId, catId))
    }
    for (const id of createdPostIds) {
      await db.delete(blogPosts).where(eq(blogPosts.id, id))
    }
    for (const id of createdCategoryIds) {
      await db.delete(blogCategories).where(eq(blogCategories.id, id))
    }
    await restoreDefaultJwks()
  })

  it('allows public access to /api/v1/blogs/categories with caching headers', async () => {
    const res = await request.get('/api/v1/blogs/categories').set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.headers['cache-control']).toContain('public')
  })

  it('allows public access to /api/v1/blogs with list pagination and caching headers', async () => {
    const res = await request.get('/api/v1/blogs').set(asGuest())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeDefined()
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.meta).toBeDefined()
    expect(res.headers['cache-control']).toContain('public')
  })

  it('increments views count via public /api/v1/blogs/:slug/views ping', async () => {
    const listRes = await request.get('/api/v1/blogs').set(asGuest())
    const firstSlug = listRes.body.data[0]?.slug
    if (!firstSlug) return

    const initialRes = await request.get(`/api/v1/blogs/${firstSlug}`).set(asGuest())
    const initialViews = Number(initialRes.body.data.viewsCount ?? 0)

    const pingRes = await request.post(`/api/v1/blogs/${firstSlug}/views`).set(asGuest())
    expect(pingRes.status).toBe(200)
    expect(pingRes.body.data.success).toBe(true)
    expect(Number(pingRes.body.data.viewsCount)).toBe(initialViews + 1)
  })

  it('enforces authentication and authorization on admin blogs routes', async () => {
    const guestRes = await request.post('/api/v1/admin/blogs').set(asGuest()).send({})
    expect(guestRes.status).toBe(401)

    const customerRes = await request.post('/api/v1/admin/blogs').set(await asCustomer()).send({})
    expect(customerRes.status).toBe(403)
  })

  it('supports admin blog category CRUD operations and reordering', async () => {
    const createRes = await request
      .post('/api/v1/admin/blog-categories')
      .set(await asAdmin())
      .send({
        name: 'Temporary Blog Category',
        displayOrder: 10,
      })

    expect(createRes.status).toBe(201)
    const newCatId = createRes.body.data.id
    createdCategoryIds.push(newCatId)
    expect(createRes.body.data.slug).toBe('temporary-blog-category')

    const updateRes = await request
      .patch(`/api/v1/admin/blog-categories/${newCatId}`)
      .set(await asAdmin())
      .send({
        name: 'Renamed Blog Category',
      })

    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.name).toBe('Renamed Blog Category')

    const reorderRes = await request
      .post('/api/v1/admin/blog-categories/reorder')
      .set(await asAdmin())
      .send({
        items: [
          { id: newCatId, displayOrder: 1 },
          { id: testCategoryId, displayOrder: 2 },
        ],
      })

    expect(reorderRes.status).toBe(200)
    expect(reorderRes.body.data.success).toBe(true)

    const deleteRes = await request
      .delete(`/api/v1/admin/blog-categories/${newCatId}`)
      .set(await asAdmin())

    expect(deleteRes.status).toBe(204)
  }, 30000)

  it('supports admin blog post lifecycle: create, calculate read time, status update, outbox enqueue, and soft delete', async () => {
    const createPayload = {
      title: 'Admin Automated Test Article Title',
      excerpt: 'Short excerpt for automated test article validation.',
      contentMarkdown: 'This is a test article body with multiple words to test automated reading time calculation. It contains well formatted content.',
      coverMediaId: testMediaId,
      coverAlt: 'Automated test cover image',
      categoryId: testCategoryId,
      tags: ['TestTag1', 'TestTag2'],
      authorName: 'Admin Tester',
      authorRole: 'System QA',
      status: 'draft',
    }

    const createRes = await request
      .post('/api/v1/admin/blogs')
      .set(await asAdmin())
      .send(createPayload)

    expect(createRes.status).toBe(201)
    const postId = createRes.body.data.id
    const postSlug = createRes.body.data.slug
    createdPostIds.push(postId)
    expect(createRes.body.data.title).toBe(createPayload.title)
    expect(createRes.body.data.readTimeMinutes).toBeGreaterThanOrEqual(1)
    expect(createRes.body.data.status).toBe('draft')

    const publicHiddenRes = await request.get(`/api/v1/blogs/${postSlug}`).set(asGuest())
    expect(publicHiddenRes.status).toBe(404)

    const updateStatusRes = await request
      .patch(`/api/v1/admin/blogs/${postId}/status`)
      .set(await asAdmin())
      .send({
        status: 'published',
        publishedAt: new Date().toISOString(),
      })

    expect(updateStatusRes.status).toBe(200)
    expect(updateStatusRes.body.data.status).toBe('published')

    const publicVisibleRes = await request.get(`/api/v1/blogs/${postSlug}`).set(asGuest())
    expect(publicVisibleRes.status).toBe(200)
    expect(publicVisibleRes.body.data.id).toBe(postId)

    const [outboxRow] = await db
      .select({ tags: revalidationOutbox.tags })
      .from(revalidationOutbox)
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)

    expect(outboxRow).toBeDefined()
    expect(outboxRow?.tags).toContain('blogs')
    expect(outboxRow?.tags).toContain(`blog:${postSlug}`)

    const deleteRes = await request
      .delete(`/api/v1/admin/blogs/${postId}`)
      .set(await asAdmin())

    expect(deleteRes.status).toBe(204)

    const publicDeletedRes = await request.get(`/api/v1/blogs/${postSlug}`).set(asGuest())
    expect(publicDeletedRes.status).toBe(404)
  }, 30000)

  it('enforces publish dates, tag cleanup, https canonical links and the category delete guard', async () => {
    const admin = await asAdmin()
    const basePayload = {
      title: `Scheduling Rules Article ${runSuffix}`,
      excerpt: 'Excerpt for scheduling rules.',
      contentMarkdown: 'Body text for the scheduling rules article.',
      coverMediaId: testMediaId,
      categoryId: testCategoryId,
    }

    const scheduledWithoutDateRes = await request
      .post('/api/v1/admin/blogs')
      .set(admin)
      .send({ ...basePayload, status: 'scheduled' })
    expect(scheduledWithoutDateRes.status).toBe(400)
    expect(scheduledWithoutDateRes.body.error.message).toContain('publish date')

    const insecureCanonicalRes = await request
      .post('/api/v1/admin/blogs')
      .set(admin)
      .send({ ...basePayload, canonicalUrl: 'http://example.com/article' })
    expect(insecureCanonicalRes.status).toBe(400)

    const goLiveAt = new Date(Date.now() + 2 * 60 * 60 * 1000)
    const scheduledRes = await request
      .post('/api/v1/admin/blogs')
      .set(admin)
      .send({ ...basePayload, status: 'scheduled', publishedAt: goLiveAt.toISOString(), tags: [' Kerala ', 'kerala', '', 'Houseboat'] })
    expect(scheduledRes.status).toBe(201)
    createdPostIds.push(scheduledRes.body.data.id)
    expect(scheduledRes.body.data.tags).toEqual(['Kerala', 'Houseboat'])

    const scheduledSlug = scheduledRes.body.data.slug
    const hiddenRes = await request.get(`/api/v1/blogs/${scheduledSlug}`).set(asGuest())
    expect(hiddenRes.status).toBe(404)
    const hiddenViewRes = await request.post(`/api/v1/blogs/${scheduledSlug}/views`).set(asGuest())
    expect(hiddenViewRes.status).toBe(404)

    const [delayedRefresh] = await db
      .select({ nextAttemptAt: revalidationOutbox.nextAttemptAt, tags: revalidationOutbox.tags })
      .from(revalidationOutbox)
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)
    expect(delayedRefresh?.tags).toContain(`blog:${scheduledSlug}`)
    expect(delayedRefresh?.nextAttemptAt.getTime()).toBe(goLiveAt.getTime())

    const publishWithoutDateRes = await request
      .patch(`/api/v1/admin/blogs/${scheduledRes.body.data.id}/status`)
      .set(admin)
      .send({ status: 'published', publishedAt: null })
    expect(publishWithoutDateRes.status).toBe(200)
    expect(publishWithoutDateRes.body.data.publishedAt).not.toBeNull()
    const visibleRes = await request.get(`/api/v1/blogs/${scheduledSlug}`).set(asGuest())
    expect(visibleRes.status).toBe(200)

    const categoryDeleteRes = await request
      .delete(`/api/v1/admin/blog-categories/${testCategoryId}`)
      .set(admin)
    expect(categoryDeleteRes.status).toBe(409)
    expect(categoryDeleteRes.body.error.message).toContain('still has 1 article')

    const deleteScheduledRes = await request
      .delete(`/api/v1/admin/blogs/${scheduledRes.body.data.id}`)
      .set(admin)
    expect(deleteScheduledRes.status).toBe(204)

    const recreateRes = await request
      .post('/api/v1/admin/blogs')
      .set(admin)
      .send({ ...basePayload, slug: scheduledSlug })
    expect(recreateRes.status).toBe(201)
    expect(recreateRes.body.data.slug).toBe(scheduledSlug)

    const deleteRecreatedRes = await request
      .delete(`/api/v1/admin/blogs/${recreateRes.body.data.id}`)
      .set(admin)
    expect(deleteRecreatedRes.status).toBe(204)

    const emptiedCategoryDeleteRes = await request
      .delete(`/api/v1/admin/blog-categories/${testCategoryId}`)
      .set(admin)
    expect(emptiedCategoryDeleteRes.status).toBe(204)
  }, 30000)
})
