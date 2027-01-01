import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray, sql } from 'drizzle-orm'
import { env } from '@/config/env'
import { db } from '@/db/client'
import { blogCategories, blogPosts, homeOffers, mediaAssets } from '@/db/schema'
import { TRACKED_IMAGE_REFERENCE_COLUMNS } from './media-cleanup.repository'
import { cleanupUnusedImages } from './media-cleanup.service'

const imageIds = {
  unused: '01a1ff00-0000-7000-8000-000000000301',
  usedByOffer: '01a1ff00-0000-7000-8000-000000000302',
  usedAgain: '01a1ff00-0000-7000-8000-000000000303',
  onlyOnDeletedOffer: '01a1ff00-0000-7000-8000-000000000304',
  inBlogText: '01a1ff00-0000-7000-8000-000000000305',
  storageFails: '01a1ff00-0000-7000-8000-000000000306',
  external: '01a1ff00-0000-7000-8000-000000000307',
  otherBucket: '01a1ff00-0000-7000-8000-000000000308',
  blogCover: '01a1ff00-0000-7000-8000-000000000309',
}
const liveOfferId = '01a1ff00-0000-7000-8000-000000000311'
const deletedOfferId = '01a1ff00-0000-7000-8000-000000000312'
const reusingOfferId = '01a1ff00-0000-7000-8000-000000000313'
const blogCategoryId = '01a1ff00-0000-7000-8000-000000000314'
const blogPostId = '01a1ff00-0000-7000-8000-000000000315'

const keyFor = (id: string) => `cleanup-test/${id}.webp`
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)

const storedImage = (id: string) => ({
  id,
  source: 'storage' as const,
  bucket: env.STORAGE_PUBLIC_BUCKET,
  objectKey: keyFor(id),
  kind: 'image' as const,
  mimeType: 'image/webp',
  sizeBytes: 1000,
  purpose: 'offer' as const,
  status: 'ready' as const,
})

const imageRow = async (id: string) => {
  const [row] = await db
    .select({ unusedSince: mediaAssets.unusedSince, deletedAt: mediaAssets.deletedAt })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
  return row
}

const ageUnusedMark = (ids: string[], days: number) =>
  db.update(mediaAssets).set({ unusedSince: daysAgo(days) }).where(inArray(mediaAssets.id, ids))

describe('Unused image cleanup', () => {
  const removedKeys: string[] = []
  const recordRemoval = async (objectKey: string) => {
    removedKeys.push(objectKey)
  }

  beforeAll(async () => {
    await db.insert(mediaAssets).values([
      storedImage(imageIds.unused),
      storedImage(imageIds.usedByOffer),
      storedImage(imageIds.usedAgain),
      storedImage(imageIds.onlyOnDeletedOffer),
      storedImage(imageIds.inBlogText),
      storedImage(imageIds.storageFails),
      storedImage(imageIds.blogCover),
      {
        id: imageIds.external,
        source: 'external',
        externalUrl: 'https://images.unsplash.com/photo-cleanup-test',
        kind: 'image',
        mimeType: 'image/webp',
        sizeBytes: 1000,
        purpose: 'offer',
        status: 'ready',
      },
      { ...storedImage(imageIds.otherBucket), bucket: env.STORAGE_PRIVATE_BUCKET },
    ])
    const offerBase = { title: 'Cleanup Test Offer', linkUrl: '/tour-packages', displayOrder: 950 }
    await db.insert(homeOffers).values([
      { ...offerBase, id: liveOfferId, photoMediaId: imageIds.usedByOffer },
      { ...offerBase, id: deletedOfferId, photoMediaId: imageIds.onlyOnDeletedOffer, deletedAt: new Date() },
    ])
    await db.insert(blogCategories).values({ id: blogCategoryId, slug: 'cleanup-test-category', name: 'Cleanup Test' })
    await db.insert(blogPosts).values({
      id: blogPostId,
      slug: 'cleanup-test-post',
      title: 'Cleanup Test Post',
      excerpt: 'Cleanup test',
      contentMarkdown: `Look at this view ![view](https://media.example.com/public/${keyFor(imageIds.inBlogText)})`,
      coverMediaId: imageIds.blogCover,
      categoryId: blogCategoryId,
    })
  })

  afterAll(async () => {
    await db.delete(blogPosts).where(eq(blogPosts.id, blogPostId))
    await db.delete(blogCategories).where(eq(blogCategories.id, blogCategoryId))
    await db.delete(homeOffers).where(inArray(homeOffers.id, [liveOfferId, deletedOfferId, reusingOfferId]))
    await db.delete(mediaAssets).where(inArray(mediaAssets.id, Object.values(imageIds)))
  })

  it('marks an unused image on the first run without deleting it', async () => {
    await cleanupUnusedImages({ removeStoredImage: recordRemoval })

    const unused = await imageRow(imageIds.unused)
    expect(unused?.unusedSince).toBeInstanceOf(Date)
    expect(unused?.deletedAt).toBeNull()
    expect(removedKeys).not.toContain(keyFor(imageIds.unused))
  })

  it('never marks images that a live record, a blog text or a blog cover still uses', async () => {
    for (const id of [imageIds.usedByOffer, imageIds.inBlogText, imageIds.blogCover]) {
      expect((await imageRow(id))?.unusedSince).toBeNull()
    }
  })

  it('treats an image used only by a deleted record as unused', async () => {
    expect((await imageRow(imageIds.onlyOnDeletedOffer))?.unusedSince).toBeInstanceOf(Date)
  })

  it('never touches external images or files in another bucket', async () => {
    for (const id of [imageIds.external, imageIds.otherBucket]) {
      expect((await imageRow(id))?.unusedSince).toBeNull()
    }
  })

  it('keeps an unused image that is less than seven days old', async () => {
    await ageUnusedMark([imageIds.unused], 6)
    await cleanupUnusedImages({ removeStoredImage: recordRemoval })
    expect((await imageRow(imageIds.unused))?.deletedAt).toBeNull()
    expect(removedKeys).not.toContain(keyFor(imageIds.unused))
  })

  it('clears the mark when an image is used again before seven days pass', async () => {
    await ageUnusedMark([imageIds.usedAgain], 6)
    await db.insert(homeOffers).values({
      id: reusingOfferId,
      title: 'Cleanup Reuse Offer',
      linkUrl: '/tour-packages',
      displayOrder: 951,
      photoMediaId: imageIds.usedAgain,
    })
    await cleanupUnusedImages({ removeStoredImage: recordRemoval })
    const row = await imageRow(imageIds.usedAgain)
    expect(row?.unusedSince).toBeNull()
    expect(row?.deletedAt).toBeNull()
  })

  it('deletes the stored file of images unused for more than seven days and keeps their rows for old links', async () => {
    await ageUnusedMark([imageIds.unused, imageIds.onlyOnDeletedOffer], 8)
    const result = await cleanupUnusedImages({ removeStoredImage: recordRemoval })

    expect(result.deleted).toBeGreaterThanOrEqual(2)
    expect(removedKeys).toContain(keyFor(imageIds.unused))
    expect(removedKeys).toContain(keyFor(imageIds.onlyOnDeletedOffer))
    expect((await imageRow(imageIds.unused))?.deletedAt).toBeInstanceOf(Date)
    expect((await imageRow(imageIds.onlyOnDeletedOffer))?.deletedAt).toBeInstanceOf(Date)
    expect(removedKeys).not.toContain(keyFor(imageIds.usedByOffer))
    expect(removedKeys).not.toContain(keyFor(imageIds.inBlogText))
  })

  it('keeps the image and tries again later when storage refuses the delete', async () => {
    await cleanupUnusedImages({ removeStoredImage: recordRemoval })
    await ageUnusedMark([imageIds.storageFails], 8)
    const failingKey = keyFor(imageIds.storageFails)
    const result = await cleanupUnusedImages({
      removeStoredImage: async (objectKey) => {
        if (objectKey === failingKey) throw new Error('storage unavailable')
        await recordRemoval(objectKey)
      },
    })
    expect(result.failed).toBeGreaterThanOrEqual(1)
    const afterFailure = await imageRow(imageIds.storageFails)
    expect(afterFailure?.deletedAt).toBeNull()
    expect(afterFailure?.unusedSince).toBeInstanceOf(Date)

    await cleanupUnusedImages({ removeStoredImage: recordRemoval })
    expect(removedKeys).toContain(failingKey)
    expect((await imageRow(imageIds.storageFails))?.deletedAt).toBeInstanceOf(Date)
  })

  it('checks every database column that points at an image', async () => {
    const result = await db.execute(sql`
      select kcu.table_name || '.' || kcu.column_name as reference
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
      join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
      where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and ccu.table_name = 'media_assets'
      order by 1
    `)
    const references = result.rows.flatMap((row) =>
      typeof row === 'object' && row !== null && 'reference' in row && typeof row.reference === 'string' ? [row.reference] : [],
    )
    expect(references.length).toBeGreaterThan(0)
    expect(references.filter((reference) => !TRACKED_IMAGE_REFERENCE_COLUMNS.includes(reference))).toEqual([])
  })
})
