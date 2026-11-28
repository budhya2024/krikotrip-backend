import { and, asc, desc, eq, exists, ilike, isNotNull, isNull, ne, or, sql } from 'drizzle-orm'
import { db } from '@/db/client'
import { galleryCategories, galleryItems, mediaAssets } from '@/db/schema'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import { slugify } from '@/shared/slug'
import type {
  AdminGalleryCategory,
  AdminGalleryItem,
  CreateGalleryCategoryInput,
  CreateGalleryItemInput,
  ListAdminGalleryQuery,
  ListPublicGalleryQuery,
  PublicGalleryCategory,
  PublicGalleryItem,
  ReorderGalleryCategoriesInput,
  ReorderGalleryItemsInput,
  UpdateGalleryCategoryInput,
  UpdateGalleryItemInput,
} from './gallery.schemas'

export interface GalleryAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const resolveImageUrl = (
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string => {
  if (objectKey) {
    return publicObjectUrl(objectKey)
  }
  return externalUrl ?? ''
}

export const listPublicGalleryCategories = async (): Promise<PublicGalleryCategory[]> => {
  const rows = await db
    .select({
      id: galleryCategories.id,
      slug: galleryCategories.slug,
      name: galleryCategories.name,
      displayOrder: galleryCategories.displayOrder,
    })
    .from(galleryCategories)
    .where(
      exists(
        db
          .select({ id: galleryItems.id })
          .from(galleryItems)
          .where(
            and(
              eq(galleryItems.categoryId, galleryCategories.id),
              eq(galleryItems.isActive, true),
              isNull(galleryItems.deletedAt),
            ),
          ),
      ),
    )
    .orderBy(asc(galleryCategories.displayOrder), asc(galleryCategories.name))

  return rows
}

export const listAdminGalleryCategories = async (): Promise<AdminGalleryCategory[]> => {
  const rows = await db
    .select({
      id: galleryCategories.id,
      slug: galleryCategories.slug,
      name: galleryCategories.name,
      displayOrder: galleryCategories.displayOrder,
      createdAt: galleryCategories.createdAt,
      updatedAt: galleryCategories.updatedAt,
    })
    .from(galleryCategories)
    .orderBy(asc(galleryCategories.displayOrder), asc(galleryCategories.name))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    displayOrder: row.displayOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const createGalleryCategory = async (
  input: CreateGalleryCategoryInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryCategory> => {
  const slug = input.slug || slugify(input.name)

  const [existing] = await db
    .select({ id: galleryCategories.id })
    .from(galleryCategories)
    .where(eq(galleryCategories.slug, slug))
    .limit(1)

  if (existing) {
    throw new AppError('CONFLICT', 'Gallery category with this slug already exists')
  }

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(galleryCategories)
      .values({
        name: input.name,
        slug,
        displayOrder: input.displayOrder ?? 0,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create gallery category')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_category.create',
      entityType: 'gallery_category',
      entityId: inserted.id,
      changes: { name: inserted.name, slug: inserted.slug },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['gallery'])

  return {
    id: result.id,
    slug: result.slug,
    name: result.name,
    displayOrder: result.displayOrder,
    createdAt: result.createdAt.toISOString(),
    updatedAt: result.updatedAt.toISOString(),
  }
}

export const updateGalleryCategory = async (
  id: string,
  input: UpdateGalleryCategoryInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryCategory> => {
  const [existing] = await db
    .select()
    .from(galleryCategories)
    .where(eq(galleryCategories.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery category not found')
  }

  const slug = input.slug || slugify(input.name)

  const [duplicate] = await db
    .select({ id: galleryCategories.id })
    .from(galleryCategories)
    .where(and(eq(galleryCategories.slug, slug), ne(galleryCategories.id, id)))
    .limit(1)

  if (duplicate) {
    throw new AppError('CONFLICT', 'Gallery category with this slug already exists')
  }

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(galleryCategories)
      .set({
        name: input.name,
        slug,
        displayOrder: input.displayOrder ?? 0,
        updatedAt: new Date(),
      })
      .where(eq(galleryCategories.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update gallery category')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_category.update',
      entityType: 'gallery_category',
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

  await contentChanged(['gallery'])

  return {
    id: result.id,
    slug: result.slug,
    name: result.name,
    displayOrder: result.displayOrder,
    createdAt: result.createdAt.toISOString(),
    updatedAt: result.updatedAt.toISOString(),
  }
}

export const deleteGalleryCategory = async (
  id: string,
  auditContext?: GalleryAuditContext,
): Promise<void> => {
  const [existing] = await db
    .select()
    .from(galleryCategories)
    .where(eq(galleryCategories.id, id))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery category not found')
  }

  const [itemUsage] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleryItems)
    .where(and(eq(galleryItems.categoryId, id), isNull(galleryItems.deletedAt)))

  const photoCount = itemUsage?.count ?? 0
  if (photoCount > 0) {
    throw new AppError(
      'CONFLICT',
      `This category still has ${photoCount} photo${photoCount === 1 ? '' : 's'}. Move or delete them before deleting the category.`,
    )
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(galleryItems)
      .where(and(eq(galleryItems.categoryId, id), isNotNull(galleryItems.deletedAt)))
    await tx.delete(galleryCategories).where(eq(galleryCategories.id, id))

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_category.delete',
      entityType: 'gallery_category',
      entityId: id,
      changes: { deleted: existing },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])
}

export const reorderGalleryCategories = async (
  input: ReorderGalleryCategoriesInput,
  auditContext?: GalleryAuditContext,
): Promise<{ success: boolean }> => {
  await db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(galleryCategories)
        .set({
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        })
        .where(eq(galleryCategories.id, item.id))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_category.reorder',
      entityType: 'gallery_category',
      entityId: 'reorder',
      changes: { items: input.items },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])

  return { success: true }
}

export const listPublicGallery = async (
  query: ListPublicGalleryQuery,
): Promise<{
  data: PublicGalleryItem[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}> => {
  const conditions = [
    eq(galleryItems.isActive, true),
    isNull(galleryItems.deletedAt),
  ]

  if (query.category) {
    conditions.push(eq(galleryCategories.slug, query.category))
  }

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleryItems)
    .innerJoin(galleryCategories, eq(galleryItems.categoryId, galleryCategories.id))
    .where(and(...conditions))

  const total = countResult?.count ?? 0
  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: galleryItems.id,
      title: galleryItems.title,
      location: galleryItems.location,
      categoryId: galleryItems.categoryId,
      categorySlug: galleryCategories.slug,
      categoryName: galleryCategories.name,
      imageMediaId: galleryItems.imageMediaId,
      imageObjectKey: mediaAssets.objectKey,
      imageExternalUrl: mediaAssets.externalUrl,
      aspect: galleryItems.aspect,
      displayOrder: galleryItems.displayOrder,
    })
    .from(galleryItems)
    .innerJoin(galleryCategories, eq(galleryItems.categoryId, galleryCategories.id))
    .leftJoin(mediaAssets, eq(galleryItems.imageMediaId, mediaAssets.id))
    .where(and(...conditions))
    .orderBy(asc(galleryItems.displayOrder), desc(galleryItems.createdAt))
    .limit(query.limit)
    .offset(offset)

  return {
    data: rows.map((row) => ({
      id: row.id,
      title: row.title,
      location: row.location ?? null,
      category: {
        id: row.categoryId,
        slug: row.categorySlug,
        name: row.categoryName,
      },
      imageMediaId: row.imageMediaId,
      imageUrl: resolveImageUrl(row.imageObjectKey, row.imageExternalUrl),
      aspect: row.aspect,
      displayOrder: row.displayOrder,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  }
}

export const listAdminGallery = async (
  query: ListAdminGalleryQuery,
): Promise<{
  data: AdminGalleryItem[]
  meta: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}> => {
  const conditions = [isNull(galleryItems.deletedAt)]

  if (query.categoryId) {
    conditions.push(eq(galleryItems.categoryId, query.categoryId))
  }

  if (query.isActive !== undefined) {
    conditions.push(eq(galleryItems.isActive, query.isActive === 'true'))
  }

  if (query.q) {
    const searchPattern = `%${query.q}%`
    const searchFilter = or(
      ilike(galleryItems.title, searchPattern),
      ilike(galleryItems.location, searchPattern),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleryItems)
    .innerJoin(galleryCategories, eq(galleryItems.categoryId, galleryCategories.id))
    .where(and(...conditions))

  const total = countResult?.count ?? 0
  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: galleryItems.id,
      title: galleryItems.title,
      location: galleryItems.location,
      categoryId: galleryItems.categoryId,
      categorySlug: galleryCategories.slug,
      categoryName: galleryCategories.name,
      imageMediaId: galleryItems.imageMediaId,
      imageObjectKey: mediaAssets.objectKey,
      imageExternalUrl: mediaAssets.externalUrl,
      aspect: galleryItems.aspect,
      displayOrder: galleryItems.displayOrder,
      isActive: galleryItems.isActive,
      createdAt: galleryItems.createdAt,
      updatedAt: galleryItems.updatedAt,
    })
    .from(galleryItems)
    .innerJoin(galleryCategories, eq(galleryItems.categoryId, galleryCategories.id))
    .leftJoin(mediaAssets, eq(galleryItems.imageMediaId, mediaAssets.id))
    .where(and(...conditions))
    .orderBy(asc(galleryItems.displayOrder), desc(galleryItems.createdAt))
    .limit(query.limit)
    .offset(offset)

  return {
    data: rows.map((row) => ({
      id: row.id,
      title: row.title,
      location: row.location ?? null,
      categoryId: row.categoryId,
      category: {
        id: row.categoryId,
        slug: row.categorySlug,
        name: row.categoryName,
      },
      imageMediaId: row.imageMediaId,
      imageUrl: resolveImageUrl(row.imageObjectKey, row.imageExternalUrl),
      aspect: row.aspect,
      displayOrder: row.displayOrder,
      isActive: row.isActive,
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

export const getGalleryItemById = async (id: string): Promise<AdminGalleryItem> => {
  const [row] = await db
    .select({
      id: galleryItems.id,
      title: galleryItems.title,
      location: galleryItems.location,
      categoryId: galleryItems.categoryId,
      categorySlug: galleryCategories.slug,
      categoryName: galleryCategories.name,
      imageMediaId: galleryItems.imageMediaId,
      imageObjectKey: mediaAssets.objectKey,
      imageExternalUrl: mediaAssets.externalUrl,
      aspect: galleryItems.aspect,
      displayOrder: galleryItems.displayOrder,
      isActive: galleryItems.isActive,
      createdAt: galleryItems.createdAt,
      updatedAt: galleryItems.updatedAt,
    })
    .from(galleryItems)
    .innerJoin(galleryCategories, eq(galleryItems.categoryId, galleryCategories.id))
    .leftJoin(mediaAssets, eq(galleryItems.imageMediaId, mediaAssets.id))
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }

  return {
    id: row.id,
    title: row.title,
    location: row.location ?? null,
    categoryId: row.categoryId,
    category: {
      id: row.categoryId,
      slug: row.categorySlug,
      name: row.categoryName,
    },
    imageMediaId: row.imageMediaId,
    imageUrl: resolveImageUrl(row.imageObjectKey, row.imageExternalUrl),
    aspect: row.aspect,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createGalleryItem = async (
  input: CreateGalleryItemInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryItem> => {
  const [category] = await db
    .select({ id: galleryCategories.id })
    .from(galleryCategories)
    .where(eq(galleryCategories.id, input.categoryId))
    .limit(1)

  if (!category) {
    throw new AppError('BAD_REQUEST', 'Category not found')
  }

  const [media] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, input.imageMediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)

  if (!media) {
    throw new AppError('BAD_REQUEST', 'Media asset not found')
  }

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(galleryItems)
      .values({
        title: input.title,
        location: input.location ?? null,
        categoryId: input.categoryId,
        imageMediaId: input.imageMediaId,
        aspect: input.aspect ?? 'landscape',
        displayOrder: input.displayOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create gallery photo')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_item.create',
      entityType: 'gallery_item',
      entityId: inserted.id,
      changes: {
        title: inserted.title,
        categoryId: inserted.categoryId,
        imageMediaId: inserted.imageMediaId,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['gallery'])

  return getGalleryItemById(result.id)
}

export const updateGalleryItem = async (
  id: string,
  input: UpdateGalleryItemInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryItem> => {
  const [existing] = await db
    .select()
    .from(galleryItems)
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }

  const [category] = await db
    .select({ id: galleryCategories.id })
    .from(galleryCategories)
    .where(eq(galleryCategories.id, input.categoryId))
    .limit(1)

  if (!category) {
    throw new AppError('BAD_REQUEST', 'Category not found')
  }

  const [media] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, input.imageMediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)

  if (!media) {
    throw new AppError('BAD_REQUEST', 'Media asset not found')
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(galleryItems)
      .set({
        title: input.title,
        location: input.location ?? null,
        categoryId: input.categoryId,
        imageMediaId: input.imageMediaId,
        aspect: input.aspect ?? 'landscape',
        displayOrder: input.displayOrder ?? 0,
        isActive: input.isActive ?? true,
        updatedAt: new Date(),
      })
      .where(eq(galleryItems.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update gallery photo')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_item.update',
      entityType: 'gallery_item',
      entityId: id,
      changes: {
        before: {
          title: existing.title,
          location: existing.location,
          categoryId: existing.categoryId,
          imageMediaId: existing.imageMediaId,
          aspect: existing.aspect,
          displayOrder: existing.displayOrder,
          isActive: existing.isActive,
        },
        after: {
          title: updated.title,
          location: updated.location,
          categoryId: updated.categoryId,
          imageMediaId: updated.imageMediaId,
          aspect: updated.aspect,
          displayOrder: updated.displayOrder,
          isActive: updated.isActive,
        },
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])

  return getGalleryItemById(id)
}

export const toggleGalleryItemStatus = async (
  id: string,
  isActive: boolean,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryItem> => {
  const [existing] = await db
    .select()
    .from(galleryItems)
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(galleryItems)
      .set({
        isActive,
        updatedAt: new Date(),
      })
      .where(eq(galleryItems.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update gallery photo status')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_item.toggle_status',
      entityType: 'gallery_item',
      entityId: id,
      changes: { before: existing.isActive, after: isActive },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])

  return getGalleryItemById(id)
}

export const deleteGalleryItem = async (
  id: string,
  auditContext?: GalleryAuditContext,
): Promise<void> => {
  const [existing] = await db
    .select()
    .from(galleryItems)
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }

  await db.transaction(async (tx) => {
    await tx
      .update(galleryItems)
      .set({
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(galleryItems.id, id))

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_item.delete',
      entityType: 'gallery_item',
      entityId: id,
      changes: { deleted: existing },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])
}

export const reorderGalleryItems = async (
  input: ReorderGalleryItemsInput,
  auditContext?: GalleryAuditContext,
): Promise<{ success: boolean }> => {
  await db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(galleryItems)
        .set({
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        })
        .where(eq(galleryItems.id, item.id))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext?.actorUserId ?? null,
      action: 'gallery_item.reorder',
      entityType: 'gallery_item',
      entityId: 'reorder',
      changes: { items: input.items },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  await contentChanged(['gallery'])

  return { success: true }
}
