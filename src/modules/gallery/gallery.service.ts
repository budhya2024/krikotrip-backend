import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import { galleryItems, mediaAssets } from '@/db/schema'
import { resolveMediaUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import type {
  AdminGalleryItem,
  ListAdminGalleryQuery,
  ListPublicGalleryQuery,
  PublicGalleryItem,
  SaveGalleryItemInput,
} from './gallery.schemas'

export interface GalleryAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

interface PageQuery {
  page: number
  limit: number
}

const galleryRowColumns = {
  id: galleryItems.id,
  title: galleryItems.title,
  location: galleryItems.location,
  imageMediaId: galleryItems.imageMediaId,
  imageObjectKey: mediaAssets.objectKey,
  imageExternalUrl: mediaAssets.externalUrl,
  isActive: galleryItems.isActive,
  createdAt: galleryItems.createdAt,
  updatedAt: galleryItems.updatedAt,
}

type GalleryRow = {
  id: string
  title: string | null
  location: string | null
  imageMediaId: string
  imageObjectKey: string | null
  imageExternalUrl: string | null
  isActive: boolean
  createdAt: Date
  updatedAt: Date
}

const toPublicItem = (row: GalleryRow): PublicGalleryItem => ({
  id: row.id,
  title: row.title,
  location: row.location,
  imageMediaId: row.imageMediaId,
  imageUrl: resolveMediaUrl(row.imageObjectKey, row.imageExternalUrl) ?? '',
})

const toAdminItem = (row: GalleryRow): AdminGalleryItem => ({
  ...toPublicItem(row),
  isActive: row.isActive,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

const toGalleryValues = (input: SaveGalleryItemInput) => ({
  title: input.title || null,
  location: input.location || null,
  imageMediaId: input.imageMediaId,
  isActive: input.isActive,
})

const auditFields = (auditContext: GalleryAuditContext | undefined) => ({
  actorType: 'super_admin' as const,
  actorUserId: auditContext?.actorUserId ?? null,
  ip: auditContext?.ip ?? null,
  userAgent: auditContext?.userAgent ?? null,
  requestId: auditContext?.requestId ?? null,
})

const listGalleryPage = async (where: SQL | undefined, query: PageQuery) => {
  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(galleryItems)
    .where(where)
  const total = countResult?.count ?? 0
  const rows = await db
    .select(galleryRowColumns)
    .from(galleryItems)
    .leftJoin(mediaAssets, eq(galleryItems.imageMediaId, mediaAssets.id))
    .where(where)
    .orderBy(desc(galleryItems.createdAt), desc(galleryItems.id))
    .limit(query.limit)
    .offset((query.page - 1) * query.limit)
  return {
    rows,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit) || 1,
    },
  }
}

export const listPublicGallery = async (query: ListPublicGalleryQuery) => {
  const { rows, meta } = await listGalleryPage(
    and(eq(galleryItems.isActive, true), isNull(galleryItems.deletedAt)),
    query,
  )
  return { data: rows.map(toPublicItem), meta }
}

export const listAdminGallery = async (query: ListAdminGalleryQuery) => {
  const { rows, meta } = await listGalleryPage(isNull(galleryItems.deletedAt), query)
  return { data: rows.map(toAdminItem), meta }
}

const findLiveItem = async (id: string) => {
  const [existing] = await db
    .select()
    .from(galleryItems)
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }
  return existing
}

const assertMediaExists = async (mediaId: string) => {
  const [media] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)
  if (!media) {
    throw new AppError('BAD_REQUEST', 'Media asset not found')
  }
}

export const getGalleryItemById = async (id: string): Promise<AdminGalleryItem> => {
  const [row] = await db
    .select(galleryRowColumns)
    .from(galleryItems)
    .leftJoin(mediaAssets, eq(galleryItems.imageMediaId, mediaAssets.id))
    .where(and(eq(galleryItems.id, id), isNull(galleryItems.deletedAt)))
    .limit(1)
  if (!row) {
    throw new AppError('NOT_FOUND', 'Gallery photo not found')
  }
  return toAdminItem(row)
}

export const createGalleryItem = async (
  input: SaveGalleryItemInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryItem> => {
  await assertMediaExists(input.imageMediaId)
  const id = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(galleryItems)
      .values(toGalleryValues(input))
      .returning()
    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to add the gallery photo')
    }
    await auditLog(tx, {
      ...auditFields(auditContext),
      action: 'gallery_item.create',
      entityType: 'gallery_item',
      entityId: inserted.id,
      changes: { title: inserted.title, imageMediaId: inserted.imageMediaId },
    })
    return inserted.id
  })
  await contentChanged(['gallery'])
  return getGalleryItemById(id)
}

export const updateGalleryItem = async (
  id: string,
  input: SaveGalleryItemInput,
  auditContext?: GalleryAuditContext,
): Promise<AdminGalleryItem> => {
  const existing = await findLiveItem(id)
  await assertMediaExists(input.imageMediaId)
  await db.transaction(async (tx) => {
    await tx
      .update(galleryItems)
      .set({ ...toGalleryValues(input), updatedAt: new Date() })
      .where(eq(galleryItems.id, id))
    await auditLog(tx, {
      ...auditFields(auditContext),
      action: 'gallery_item.update',
      entityType: 'gallery_item',
      entityId: id,
      changes: {
        before: {
          title: existing.title,
          location: existing.location,
          imageMediaId: existing.imageMediaId,
          isActive: existing.isActive,
        },
        after: toGalleryValues(input),
      },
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
  const existing = await findLiveItem(id)
  await db.transaction(async (tx) => {
    await tx.update(galleryItems).set({ isActive, updatedAt: new Date() }).where(eq(galleryItems.id, id))
    await auditLog(tx, {
      ...auditFields(auditContext),
      action: 'gallery_item.toggle_status',
      entityType: 'gallery_item',
      entityId: id,
      changes: { before: existing.isActive, after: isActive },
    })
  })
  await contentChanged(['gallery'])
  return getGalleryItemById(id)
}

export const deleteGalleryItem = async (id: string, auditContext?: GalleryAuditContext): Promise<void> => {
  const existing = await findLiveItem(id)
  await db.transaction(async (tx) => {
    const now = new Date()
    await tx.update(galleryItems).set({ deletedAt: now, updatedAt: now }).where(eq(galleryItems.id, id))
    await auditLog(tx, {
      ...auditFields(auditContext),
      action: 'gallery_item.delete',
      entityType: 'gallery_item',
      entityId: id,
      changes: { deleted: existing },
    })
  })
  await contentChanged(['gallery'])
}
