import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm'
import { db } from '@/db/client'
import {
  blogCategories,
  blogPosts,
  destinations,
  mediaAssets,
} from '@/db/schema'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { goesLiveLater, normalizeBlogTerms, resolveBlogPublishedAt, scheduledWithoutDate } from './blogs.policy'
import { AppError } from '@/shared/errors'
import { releasedSlug, slugify } from '@/shared/slug'
import type {
  AdminBlogCategory,
  BlogStatus,
  AdminBlogDetail,
  AdminBlogListItem,
  CreateBlogCategoryInput,
  CreateBlogPostInput,
  ListAdminBlogsQuery,
  ListPublicBlogsQuery,
  PatchBlogStatusInput,
  PublicBlogCategory,
  PublicBlogDetail,
  PublicBlogListItem,
  ReorderBlogCategoriesInput,
  UpdateBlogCategoryInput,
  UpdateBlogPostInput,
} from './blogs.schemas'

export interface BlogAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const coverMedia = aliasedTable(mediaAssets, 'cover_media')
const authorAvatarMedia = aliasedTable(mediaAssets, 'author_avatar_media')

export const calculateReadTime = (content: string): number => {
  const wordCount = content.trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(wordCount / 200))
}

const resolveMediaUrl = (
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string => {
  if (objectKey) {
    return publicObjectUrl(objectKey)
  }
  return externalUrl ?? ''
}

const announceBlogChange = async (tags: string[], status: BlogStatus, publishedAt: Date | null) => {
  await contentChanged(tags)
  if (goesLiveLater(status, publishedAt, new Date())) {
    await contentChanged(tags, { notBefore: publishedAt })
  }
}

const assertPublishable = (status: BlogStatus, publishedAt: Date | null) => {
  if (scheduledWithoutDate(status, publishedAt)) {
    throw new AppError('BAD_REQUEST', 'Choose a publish date for a scheduled article')
  }
}

export const listPublicBlogCategories = async (): Promise<PublicBlogCategory[]> => {
  const now = new Date()

  const rows = await db
    .select({
      id: blogCategories.id,
      slug: blogCategories.slug,
      name: blogCategories.name,
      displayOrder: blogCategories.displayOrder,
      postCount: sql<number>`count(${blogPosts.id})::int`,
    })
    .from(blogCategories)
    .leftJoin(
      blogPosts,
      and(
        eq(blogPosts.categoryId, blogCategories.id),
        isNull(blogPosts.deletedAt),
        or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
        lte(blogPosts.publishedAt, now),
      ),
    )
    .groupBy(blogCategories.id)
    .orderBy(asc(blogCategories.displayOrder), asc(blogCategories.name))

  return rows
}

export const listAdminBlogCategories = async (): Promise<AdminBlogCategory[]> => {
  const rows = await db
    .select({
      id: blogCategories.id,
      slug: blogCategories.slug,
      name: blogCategories.name,
      displayOrder: blogCategories.displayOrder,
      createdAt: blogCategories.createdAt,
      updatedAt: blogCategories.updatedAt,
    })
    .from(blogCategories)
    .orderBy(asc(blogCategories.displayOrder), asc(blogCategories.name))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    displayOrder: row.displayOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const createBlogCategory = async (
  input: CreateBlogCategoryInput,
  auditContext?: BlogAuditContext,
): Promise<AdminBlogCategory> => {
  const slug = input.slug || slugify(input.name)

  const [existing] = await db
    .select({ id: blogCategories.id })
    .from(blogCategories)
    .where(eq(blogCategories.slug, slug))
    .limit(1)

  if (existing) {
    throw new AppError('CONFLICT', 'Blog category with this slug already exists')
  }

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(blogCategories)
      .values({
        name: input.name,
        slug,
        displayOrder: input.displayOrder ?? 0,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create blog category')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_category.create',
      entityType: 'blog_category',
      entityId: inserted.id,
      changes: { name: inserted.name, slug: inserted.slug },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['blogs'])

  return {
    id: result.id,
    slug: result.slug,
    name: result.name,
    displayOrder: result.displayOrder,
    createdAt: result.createdAt.toISOString(),
    updatedAt: result.updatedAt.toISOString(),
  }
}

export const updateBlogCategory = async (
  id: string,
  input: UpdateBlogCategoryInput,
  auditContext?: BlogAuditContext,
): Promise<AdminBlogCategory> => {
  const [existing] = await db
    .select()
    .from(blogCategories)
    .where(eq(blogCategories.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Blog category not found')
  }

  const slug = input.slug || slugify(input.name)

  const [duplicate] = await db
    .select({ id: blogCategories.id })
    .from(blogCategories)
    .where(and(eq(blogCategories.slug, slug), ne(blogCategories.id, id)))
    .limit(1)

  if (duplicate) {
    throw new AppError('CONFLICT', 'Blog category with this slug already exists')
  }

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(blogCategories)
      .set({
        name: input.name,
        slug,
        displayOrder: input.displayOrder ?? 0,
        updatedAt: new Date(),
      })
      .where(eq(blogCategories.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update blog category')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_category.update',
      entityType: 'blog_category',
      entityId: updated.id,
      changes: {
        before: { name: existing.name, slug: existing.slug, displayOrder: existing.displayOrder },
        after: { name: updated.name, slug: updated.slug, displayOrder: updated.displayOrder },
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return updated
  })

  await contentChanged(['blogs'])

  return {
    id: result.id,
    slug: result.slug,
    name: result.name,
    displayOrder: result.displayOrder,
    createdAt: result.createdAt.toISOString(),
    updatedAt: result.updatedAt.toISOString(),
  }
}

export const deleteBlogCategory = async (
  id: string,
  auditContext?: BlogAuditContext,
): Promise<void> => {
  const [existing] = await db
    .select()
    .from(blogCategories)
    .where(eq(blogCategories.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Blog category not found')
  }

  const [postUsage] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(blogPosts)
    .where(and(eq(blogPosts.categoryId, id), isNull(blogPosts.deletedAt)))

  const articleCount = postUsage?.count ?? 0
  if (articleCount > 0) {
    throw new AppError(
      'CONFLICT',
      `This category still has ${articleCount} article${articleCount === 1 ? '' : 's'}. Move or delete them before deleting the category.`,
    )
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(blogPosts)
      .where(and(eq(blogPosts.categoryId, id), isNotNull(blogPosts.deletedAt)))
    await tx.delete(blogCategories).where(eq(blogCategories.id, id))

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_category.delete',
      entityType: 'blog_category',
      entityId: id,
      changes: { deleted: existing },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['blogs'])
}

export const reorderBlogCategories = async (
  input: ReorderBlogCategoriesInput,
  auditContext?: BlogAuditContext,
): Promise<{ success: boolean }> => {
  await db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(blogCategories)
        .set({
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        })
        .where(eq(blogCategories.id, item.id))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_category.reorder',
      entityType: 'blog_category',
      entityId: 'reorder',
      changes: { items: input.items },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['blogs'])

  return { success: true }
}

export const listPublicBlogs = async (
  query: ListPublicBlogsQuery,
): Promise<{
  data: PublicBlogListItem[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}> => {
  const now = new Date()

  const conditions = [
    isNull(blogPosts.deletedAt),
    or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
    lte(blogPosts.publishedAt, now),
  ]

  if (query.category) {
    conditions.push(eq(blogCategories.slug, query.category))
  }

  if (query.destinationId) {
    conditions.push(eq(blogPosts.destinationId, query.destinationId))
  }

  if (query.tag) {
    conditions.push(sql`${query.tag} = ANY(${blogPosts.tags})`)
  }

  if (query.search) {
    const searchPattern = `%${query.search}%`
    const searchFilter = or(
      ilike(blogPosts.title, searchPattern),
      ilike(blogPosts.excerpt, searchPattern),
      ilike(blogPosts.locationLabel, searchPattern),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .where(and(...conditions))

  const total = countResult?.count ?? 0
  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(and(...conditions))
    .orderBy(desc(blogPosts.publishedAt))
    .limit(query.limit)
    .offset(offset)

  return {
    data: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      coverUrl: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl),
      coverAlt: row.coverAlt ?? null,
      category: {
        id: row.categoryId,
        slug: row.categorySlug,
        name: row.categoryName,
      },
      destination: row.destinationId && row.destinationSlug && row.destinationName
        ? {
            id: row.destinationId,
            slug: row.destinationSlug,
            name: row.destinationName,
          }
        : null,
      locationLabel: row.locationLabel ?? null,
      badgeLabel: row.badgeLabel ?? null,
      tags: row.tags ?? [],
      author: {
        name: row.authorName,
        role: row.authorRole,
        avatarUrl: resolveMediaUrl(row.authorAvatarObjectKey, row.authorAvatarExternalUrl) || null,
      },
      readTimeMinutes: row.readTimeMinutes,
      publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
      viewsCount: Number(row.viewsCount ?? 0),
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  }
}

export const getPublicBlogBySlug = async (
  slug: string,
): Promise<{
  data: PublicBlogDetail
  related: PublicBlogListItem[]
  recent: PublicBlogListItem[]
}> => {
  const now = new Date()

  const [row] = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      contentMarkdown: blogPosts.contentMarkdown,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
      seoTitle: blogPosts.seoTitle,
      metaDescription: blogPosts.metaDescription,
      canonicalUrl: blogPosts.canonicalUrl,
      focusKeywords: blogPosts.focusKeywords,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(
      and(
        eq(blogPosts.slug, slug),
        isNull(blogPosts.deletedAt),
        or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
        lte(blogPosts.publishedAt, now),
      ),
    )
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  const postDetail: PublicBlogDetail = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    contentMarkdown: row.contentMarkdown,
    coverUrl: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl),
    coverAlt: row.coverAlt ?? null,
    category: {
      id: row.categoryId,
      slug: row.categorySlug,
      name: row.categoryName,
    },
    destination: row.destinationId && row.destinationSlug && row.destinationName
      ? {
          id: row.destinationId,
          slug: row.destinationSlug,
          name: row.destinationName,
        }
      : null,
    locationLabel: row.locationLabel ?? null,
    badgeLabel: row.badgeLabel ?? null,
    tags: row.tags ?? [],
    author: {
      name: row.authorName,
      role: row.authorRole,
      avatarUrl: resolveMediaUrl(row.authorAvatarObjectKey, row.authorAvatarExternalUrl) || null,
    },
    readTimeMinutes: row.readTimeMinutes,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    viewsCount: Number(row.viewsCount ?? 0),
    seoTitle: row.seoTitle ?? null,
    metaDescription: row.metaDescription ?? null,
    canonicalUrl: row.canonicalUrl ?? null,
    focusKeywords: row.focusKeywords ?? [],
  }

  const relatedRows = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(
      and(
        ne(blogPosts.slug, slug),
        eq(blogPosts.categoryId, row.categoryId),
        isNull(blogPosts.deletedAt),
        or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
        lte(blogPosts.publishedAt, now),
      ),
    )
    .orderBy(desc(blogPosts.publishedAt))
    .limit(2)

  const recentRows = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(
      and(
        ne(blogPosts.slug, slug),
        isNull(blogPosts.deletedAt),
        or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
        lte(blogPosts.publishedAt, now),
      ),
    )
    .orderBy(desc(blogPosts.publishedAt))
    .limit(4)

  const mapPostItem = (r: typeof relatedRows[number]): PublicBlogListItem => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt,
    coverUrl: resolveMediaUrl(r.coverObjectKey, r.coverExternalUrl),
    coverAlt: r.coverAlt ?? null,
    category: {
      id: r.categoryId,
      slug: r.categorySlug,
      name: r.categoryName,
    },
    destination: r.destinationId && r.destinationSlug && r.destinationName
      ? {
          id: r.destinationId,
          slug: r.destinationSlug,
          name: r.destinationName,
        }
      : null,
    locationLabel: r.locationLabel ?? null,
    badgeLabel: r.badgeLabel ?? null,
    tags: r.tags ?? [],
    author: {
      name: r.authorName,
      role: r.authorRole,
      avatarUrl: resolveMediaUrl(r.authorAvatarObjectKey, r.authorAvatarExternalUrl) || null,
    },
    readTimeMinutes: r.readTimeMinutes,
    publishedAt: r.publishedAt ? r.publishedAt.toISOString() : null,
    viewsCount: Number(r.viewsCount ?? 0),
  })

  return {
    data: postDetail,
    related: relatedRows.map(mapPostItem),
    recent: recentRows.map(mapPostItem),
  }
}

export const incrementBlogViews = async (
  slug: string,
): Promise<{ success: boolean; viewsCount: number }> => {
  const [updated] = await db
    .update(blogPosts)
    .set({
      viewsCount: sql`${blogPosts.viewsCount} + 1`,
    })
    .where(
      and(
        eq(blogPosts.slug, slug),
        isNull(blogPosts.deletedAt),
        or(eq(blogPosts.status, 'published'), eq(blogPosts.status, 'scheduled')),
        lte(blogPosts.publishedAt, new Date()),
      ),
    )
    .returning({ viewsCount: blogPosts.viewsCount })

  if (!updated) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  return {
    success: true,
    viewsCount: Number(updated.viewsCount),
  }
}

export const listAdminBlogs = async (
  query: ListAdminBlogsQuery,
): Promise<{
  data: AdminBlogListItem[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}> => {
  const conditions = [isNull(blogPosts.deletedAt)]

  if (query.status) {
    conditions.push(eq(blogPosts.status, query.status))
  }

  if (query.categoryId) {
    conditions.push(eq(blogPosts.categoryId, query.categoryId))
  }

  if (query.destinationId) {
    conditions.push(eq(blogPosts.destinationId, query.destinationId))
  }

  if (query.q) {
    const searchPattern = `%${query.q}%`
    const searchFilter = or(
      ilike(blogPosts.title, searchPattern),
      ilike(blogPosts.slug, searchPattern),
      ilike(blogPosts.authorName, searchPattern),
      ilike(blogPosts.excerpt, searchPattern),
      sql`array_to_string(${blogPosts.tags}, ' ') ilike ${searchPattern}`,
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(blogPosts)
    .where(and(...conditions))

  const total = countResult?.count ?? 0
  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      coverMediaId: blogPosts.coverMediaId,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarMediaId: blogPosts.authorAvatarMediaId,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      status: blogPosts.status,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
      createdAt: blogPosts.createdAt,
      updatedAt: blogPosts.updatedAt,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(and(...conditions))
    .orderBy(desc(blogPosts.createdAt))
    .limit(query.limit)
    .offset(offset)

  return {
    data: rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      coverUrl: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl),
      coverAlt: row.coverAlt ?? null,
      coverMediaId: row.coverMediaId,
      categoryId: row.categoryId,
      category: {
        id: row.categoryId,
        slug: row.categorySlug,
        name: row.categoryName,
      },
      destinationId: row.destinationId,
      destination: row.destinationId && row.destinationSlug && row.destinationName
        ? {
            id: row.destinationId,
            slug: row.destinationSlug,
            name: row.destinationName,
          }
        : null,
      locationLabel: row.locationLabel ?? null,
      badgeLabel: row.badgeLabel ?? null,
      tags: row.tags ?? [],
      author: {
        name: row.authorName,
        role: row.authorRole,
        avatarUrl: resolveMediaUrl(row.authorAvatarObjectKey, row.authorAvatarExternalUrl) || null,
      },
      authorAvatarMediaId: row.authorAvatarMediaId ?? null,
      readTimeMinutes: row.readTimeMinutes,
      status: row.status,
      publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
      viewsCount: Number(row.viewsCount ?? 0),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  }
}

export const getAdminBlogById = async (id: string): Promise<AdminBlogDetail> => {
  const [row] = await db
    .select({
      id: blogPosts.id,
      slug: blogPosts.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      contentMarkdown: blogPosts.contentMarkdown,
      coverMediaId: blogPosts.coverMediaId,
      coverObjectKey: coverMedia.objectKey,
      coverExternalUrl: coverMedia.externalUrl,
      coverAlt: blogPosts.coverAlt,
      categoryId: blogPosts.categoryId,
      categorySlug: blogCategories.slug,
      categoryName: blogCategories.name,
      destinationId: blogPosts.destinationId,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      locationLabel: blogPosts.locationLabel,
      badgeLabel: blogPosts.badgeLabel,
      tags: blogPosts.tags,
      authorName: blogPosts.authorName,
      authorRole: blogPosts.authorRole,
      authorAvatarMediaId: blogPosts.authorAvatarMediaId,
      authorAvatarObjectKey: authorAvatarMedia.objectKey,
      authorAvatarExternalUrl: authorAvatarMedia.externalUrl,
      readTimeMinutes: blogPosts.readTimeMinutes,
      status: blogPosts.status,
      publishedAt: blogPosts.publishedAt,
      viewsCount: blogPosts.viewsCount,
      seoTitle: blogPosts.seoTitle,
      metaDescription: blogPosts.metaDescription,
      canonicalUrl: blogPosts.canonicalUrl,
      focusKeywords: blogPosts.focusKeywords,
      createdAt: blogPosts.createdAt,
      updatedAt: blogPosts.updatedAt,
    })
    .from(blogPosts)
    .innerJoin(blogCategories, eq(blogPosts.categoryId, blogCategories.id))
    .leftJoin(destinations, eq(blogPosts.destinationId, destinations.id))
    .leftJoin(coverMedia, eq(blogPosts.coverMediaId, coverMedia.id))
    .leftJoin(authorAvatarMedia, eq(blogPosts.authorAvatarMediaId, authorAvatarMedia.id))
    .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    contentMarkdown: row.contentMarkdown,
    coverUrl: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl),
    coverAlt: row.coverAlt ?? null,
    coverMediaId: row.coverMediaId,
    categoryId: row.categoryId,
    category: {
      id: row.categoryId,
      slug: row.categorySlug,
      name: row.categoryName,
    },
    destinationId: row.destinationId,
    destination: row.destinationId && row.destinationSlug && row.destinationName
      ? {
          id: row.destinationId,
          slug: row.destinationSlug,
          name: row.destinationName,
        }
      : null,
    locationLabel: row.locationLabel ?? null,
    badgeLabel: row.badgeLabel ?? null,
    tags: row.tags ?? [],
    author: {
      name: row.authorName,
      role: row.authorRole,
      avatarUrl: resolveMediaUrl(row.authorAvatarObjectKey, row.authorAvatarExternalUrl) || null,
    },
    authorAvatarMediaId: row.authorAvatarMediaId ?? null,
    readTimeMinutes: row.readTimeMinutes,
    status: row.status,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    viewsCount: Number(row.viewsCount ?? 0),
    seoTitle: row.seoTitle ?? null,
    metaDescription: row.metaDescription ?? null,
    canonicalUrl: row.canonicalUrl ?? null,
    focusKeywords: row.focusKeywords ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createBlogPost = async (
  input: CreateBlogPostInput,
  auditContext?: BlogAuditContext,
): Promise<AdminBlogDetail> => {
  const slug = input.slug || slugify(input.title)

  const [existingSlug] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(and(eq(blogPosts.slug, slug), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (existingSlug) {
    throw new AppError('CONFLICT', 'Blog article with this slug already exists')
  }

  const [category] = await db
    .select({ id: blogCategories.id })
    .from(blogCategories)
    .where(eq(blogCategories.id, input.categoryId))
    .limit(1)

  if (!category) {
    throw new AppError('BAD_REQUEST', 'Blog category not found')
  }

  const [cover] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, input.coverMediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)

  if (!cover) {
    throw new AppError('BAD_REQUEST', 'Cover media asset not found')
  }

  if (input.destinationId) {
    const [dest] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(eq(destinations.id, input.destinationId), isNull(destinations.deletedAt)))
      .limit(1)
    if (!dest) {
      throw new AppError('BAD_REQUEST', 'Destination not found')
    }
  }

  if (input.authorAvatarMediaId) {
    const [avatar] = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.authorAvatarMediaId), isNull(mediaAssets.deletedAt)))
      .limit(1)
    if (!avatar) {
      throw new AppError('BAD_REQUEST', 'Author avatar media asset not found')
    }
  }

  const readTimeMinutes = calculateReadTime(input.contentMarkdown)
  const status = input.status ?? 'draft'
  const publishedAt = resolveBlogPublishedAt(status, input.publishedAt, null, new Date())
  assertPublishable(status, publishedAt)

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(blogPosts)
      .values({
        title: input.title,
        slug,
        excerpt: input.excerpt,
        contentMarkdown: input.contentMarkdown,
        coverMediaId: input.coverMediaId,
        coverAlt: input.coverAlt ?? null,
        categoryId: input.categoryId,
        destinationId: input.destinationId ?? null,
        locationLabel: input.locationLabel ?? null,
        badgeLabel: input.badgeLabel ?? null,
        tags: normalizeBlogTerms(input.tags ?? []),
        authorName: input.authorName ?? 'Admin',
        authorRole: input.authorRole ?? 'Editor',
        authorAvatarMediaId: input.authorAvatarMediaId ?? null,
        readTimeMinutes,
        status,
        publishedAt,
        seoTitle: input.seoTitle ?? null,
        metaDescription: input.metaDescription ?? null,
        canonicalUrl: input.canonicalUrl ?? null,
        focusKeywords: normalizeBlogTerms(input.focusKeywords ?? []),
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create blog article')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_post.create',
      entityType: 'blog_post',
      entityId: inserted.id,
      changes: { title: inserted.title, slug: inserted.slug, status: inserted.status },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return inserted
  })

  await announceBlogChange(['blogs', `blog:${result.slug}`], status, publishedAt)

  return getAdminBlogById(result.id)
}

export const updateBlogPost = async (
  id: string,
  input: UpdateBlogPostInput,
  auditContext?: BlogAuditContext,
): Promise<AdminBlogDetail> => {
  const [existing] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  const slug = input.slug || slugify(input.title)

  const [duplicate] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(and(eq(blogPosts.slug, slug), ne(blogPosts.id, id), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (duplicate) {
    throw new AppError('CONFLICT', 'Blog article with this slug already exists')
  }

  const [category] = await db
    .select({ id: blogCategories.id })
    .from(blogCategories)
    .where(eq(blogCategories.id, input.categoryId))
    .limit(1)

  if (!category) {
    throw new AppError('BAD_REQUEST', 'Blog category not found')
  }

  const [cover] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, input.coverMediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)

  if (!cover) {
    throw new AppError('BAD_REQUEST', 'Cover media asset not found')
  }

  if (input.destinationId) {
    const [dest] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(eq(destinations.id, input.destinationId), isNull(destinations.deletedAt)))
      .limit(1)
    if (!dest) {
      throw new AppError('BAD_REQUEST', 'Destination not found')
    }
  }

  if (input.authorAvatarMediaId) {
    const [avatar] = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.authorAvatarMediaId), isNull(mediaAssets.deletedAt)))
      .limit(1)
    if (!avatar) {
      throw new AppError('BAD_REQUEST', 'Author avatar media asset not found')
    }
  }

  const readTimeMinutes = calculateReadTime(input.contentMarkdown)
  const status = input.status ?? existing.status
  const publishedAt = resolveBlogPublishedAt(status, input.publishedAt, existing.publishedAt, new Date())
  assertPublishable(status, publishedAt)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(blogPosts)
      .set({
        title: input.title,
        slug,
        excerpt: input.excerpt,
        contentMarkdown: input.contentMarkdown,
        coverMediaId: input.coverMediaId,
        coverAlt: input.coverAlt ?? null,
        categoryId: input.categoryId,
        destinationId: input.destinationId ?? null,
        locationLabel: input.locationLabel ?? null,
        badgeLabel: input.badgeLabel ?? null,
        tags: normalizeBlogTerms(input.tags ?? []),
        authorName: input.authorName ?? 'Admin',
        authorRole: input.authorRole ?? 'Editor',
        authorAvatarMediaId: input.authorAvatarMediaId ?? null,
        readTimeMinutes,
        status,
        publishedAt,
        seoTitle: input.seoTitle ?? null,
        metaDescription: input.metaDescription ?? null,
        canonicalUrl: input.canonicalUrl ?? null,
        focusKeywords: normalizeBlogTerms(input.focusKeywords ?? []),
        updatedAt: new Date(),
      })
      .where(eq(blogPosts.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update blog article')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_post.update',
      entityType: 'blog_post',
      entityId: id,
      changes: {
        before: { title: existing.title, slug: existing.slug, status: existing.status },
        after: { title: updated.title, slug: updated.slug, status: updated.status },
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await announceBlogChange(['blogs', `blog:${existing.slug}`, `blog:${slug}`], status, publishedAt)

  return getAdminBlogById(id)
}

export const patchBlogPostStatus = async (
  id: string,
  input: PatchBlogStatusInput,
  auditContext?: BlogAuditContext,
): Promise<AdminBlogDetail> => {
  const [existing] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  const publishedAt = resolveBlogPublishedAt(input.status, input.publishedAt, existing.publishedAt, new Date())
  assertPublishable(input.status, publishedAt)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(blogPosts)
      .set({
        status: input.status,
        publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(blogPosts.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update blog article status')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_post.patch_status',
      entityType: 'blog_post',
      entityId: id,
      changes: {
        before: { status: existing.status, publishedAt: existing.publishedAt },
        after: { status: updated.status, publishedAt: updated.publishedAt },
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await announceBlogChange(['blogs', `blog:${existing.slug}`], input.status, publishedAt)

  return getAdminBlogById(id)
}

export const deleteBlogPost = async (
  id: string,
  auditContext?: BlogAuditContext,
): Promise<void> => {
  const [existing] = await db
    .select()
    .from(blogPosts)
    .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Blog article not found')
  }

  await db.transaction(async (tx) => {
    await tx
      .update(blogPosts)
      .set({
        slug: releasedSlug(existing.slug, existing.id),
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(blogPosts.id, id))

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'blog_post.delete',
      entityType: 'blog_post',
      entityId: id,
      changes: { deleted: existing },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['blogs', `blog:${existing.slug}`])
}
