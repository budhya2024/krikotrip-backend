import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db } from '@/db/client'
import { destinations, mediaAssets, trendingVideos } from '@/db/schema'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import type {
  AdminVideo,
  CreateVideoInput,
  PublicVideo,
  ReorderVideosInput,
  UpdateVideoInput,
} from './videos.schemas'

export interface VideoAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const videoMedia = alias(mediaAssets, 'video_media')
const thumbMedia = alias(mediaAssets, 'thumb_media')

const resolveAssetUrl = (
  directUrl: string | null | undefined,
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string | null => {
  if (directUrl && directUrl.trim().length > 0) {
    return directUrl.trim()
  }
  if (objectKey) {
    return publicObjectUrl(objectKey)
  }
  return externalUrl ?? null
}

export const listPublicVideos = async (): Promise<PublicVideo[]> => {
  const rows = await db
    .select({
      id: trendingVideos.id,
      title: trendingVideos.title,
      destinationId: trendingVideos.destinationId,
      destinationName: destinations.name,
      videoUrl: trendingVideos.videoUrl,
      thumbnailUrl: trendingVideos.thumbnailUrl,
      durationSeconds: trendingVideos.durationSeconds,
      viewsLabel: trendingVideos.viewsLabel,
      displayOrder: trendingVideos.displayOrder,
      videoObjectKey: videoMedia.objectKey,
      videoExternalUrl: videoMedia.externalUrl,
      thumbObjectKey: thumbMedia.objectKey,
      thumbExternalUrl: thumbMedia.externalUrl,
    })
    .from(trendingVideos)
    .leftJoin(destinations, eq(trendingVideos.destinationId, destinations.id))
    .leftJoin(videoMedia, eq(trendingVideos.videoMediaId, videoMedia.id))
    .leftJoin(thumbMedia, eq(trendingVideos.thumbnailMediaId, thumbMedia.id))
    .where(and(eq(trendingVideos.isActive, true), isNull(trendingVideos.deletedAt)))
    .orderBy(asc(trendingVideos.displayOrder), desc(trendingVideos.createdAt))

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    videoUrl: resolveAssetUrl(row.videoUrl, row.videoObjectKey, row.videoExternalUrl),
    thumbnailUrl: resolveAssetUrl(row.thumbnailUrl, row.thumbObjectKey, row.thumbExternalUrl),
    durationSeconds: row.durationSeconds,
    viewsLabel: row.viewsLabel,
    displayOrder: row.displayOrder,
  }))
}

export const listAdminVideos = async (): Promise<AdminVideo[]> => {
  const rows = await db
    .select({
      id: trendingVideos.id,
      title: trendingVideos.title,
      destinationId: trendingVideos.destinationId,
      destinationName: destinations.name,
      videoMediaId: trendingVideos.videoMediaId,
      videoUrl: trendingVideos.videoUrl,
      thumbnailMediaId: trendingVideos.thumbnailMediaId,
      thumbnailUrl: trendingVideos.thumbnailUrl,
      durationSeconds: trendingVideos.durationSeconds,
      viewsLabel: trendingVideos.viewsLabel,
      displayOrder: trendingVideos.displayOrder,
      isActive: trendingVideos.isActive,
      createdAt: trendingVideos.createdAt,
      updatedAt: trendingVideos.updatedAt,
      videoObjectKey: videoMedia.objectKey,
      videoExternalUrl: videoMedia.externalUrl,
      thumbObjectKey: thumbMedia.objectKey,
      thumbExternalUrl: thumbMedia.externalUrl,
    })
    .from(trendingVideos)
    .leftJoin(destinations, eq(trendingVideos.destinationId, destinations.id))
    .leftJoin(videoMedia, eq(trendingVideos.videoMediaId, videoMedia.id))
    .leftJoin(thumbMedia, eq(trendingVideos.thumbnailMediaId, thumbMedia.id))
    .where(isNull(trendingVideos.deletedAt))
    .orderBy(asc(trendingVideos.displayOrder), desc(trendingVideos.createdAt))

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    videoMediaId: row.videoMediaId,
    videoUrl: resolveAssetUrl(row.videoUrl, row.videoObjectKey, row.videoExternalUrl),
    thumbnailMediaId: row.thumbnailMediaId,
    thumbnailUrl: resolveAssetUrl(row.thumbnailUrl, row.thumbObjectKey, row.thumbExternalUrl),
    durationSeconds: row.durationSeconds,
    viewsLabel: row.viewsLabel,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const getVideoById = async (id: string): Promise<AdminVideo> => {
  const [row] = await db
    .select({
      id: trendingVideos.id,
      title: trendingVideos.title,
      destinationId: trendingVideos.destinationId,
      destinationName: destinations.name,
      videoMediaId: trendingVideos.videoMediaId,
      videoUrl: trendingVideos.videoUrl,
      thumbnailMediaId: trendingVideos.thumbnailMediaId,
      thumbnailUrl: trendingVideos.thumbnailUrl,
      durationSeconds: trendingVideos.durationSeconds,
      viewsLabel: trendingVideos.viewsLabel,
      displayOrder: trendingVideos.displayOrder,
      isActive: trendingVideos.isActive,
      createdAt: trendingVideos.createdAt,
      updatedAt: trendingVideos.updatedAt,
      videoObjectKey: videoMedia.objectKey,
      videoExternalUrl: videoMedia.externalUrl,
      thumbObjectKey: thumbMedia.objectKey,
      thumbExternalUrl: thumbMedia.externalUrl,
    })
    .from(trendingVideos)
    .leftJoin(destinations, eq(trendingVideos.destinationId, destinations.id))
    .leftJoin(videoMedia, eq(trendingVideos.videoMediaId, videoMedia.id))
    .leftJoin(thumbMedia, eq(trendingVideos.thumbnailMediaId, thumbMedia.id))
    .where(and(eq(trendingVideos.id, id), isNull(trendingVideos.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Video not found')
  }

  return {
    id: row.id,
    title: row.title,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    videoMediaId: row.videoMediaId,
    videoUrl: resolveAssetUrl(row.videoUrl, row.videoObjectKey, row.videoExternalUrl),
    thumbnailMediaId: row.thumbnailMediaId,
    thumbnailUrl: resolveAssetUrl(row.thumbnailUrl, row.thumbObjectKey, row.thumbExternalUrl),
    durationSeconds: row.durationSeconds,
    viewsLabel: row.viewsLabel,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createVideo = async (
  input: CreateVideoInput,
  auditContext: VideoAuditContext,
): Promise<AdminVideo> => {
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

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(trendingVideos)
      .values({
        title: input.title,
        destinationId: input.destinationId ?? null,
        videoMediaId: input.videoMediaId ?? null,
        videoUrl: input.videoUrl ?? null,
        thumbnailMediaId: input.thumbnailMediaId ?? null,
        thumbnailUrl: input.thumbnailUrl ?? null,
        durationSeconds: input.durationSeconds ?? null,
        viewsLabel: input.viewsLabel ?? null,
        displayOrder: input.displayOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create video')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'video.create',
      entityType: 'trending_video',
      entityId: inserted.id,
      changes: { after: inserted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['videos'])
  return getVideoById(result.id)
}

export const updateVideo = async (
  id: string,
  input: UpdateVideoInput,
  auditContext: VideoAuditContext,
): Promise<AdminVideo> => {
  const existing = await getVideoById(id)

  if (input.destinationId && input.destinationId !== existing.destinationId) {
    const [dest] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(eq(destinations.id, input.destinationId), isNull(destinations.deletedAt)))
      .limit(1)

    if (!dest) {
      throw new AppError('BAD_REQUEST', 'Destination not found')
    }
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(trendingVideos)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.destinationId !== undefined ? { destinationId: input.destinationId } : {}),
        ...(input.videoMediaId !== undefined ? { videoMediaId: input.videoMediaId } : {}),
        ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
        ...(input.thumbnailMediaId !== undefined ? { thumbnailMediaId: input.thumbnailMediaId } : {}),
        ...(input.thumbnailUrl !== undefined ? { thumbnailUrl: input.thumbnailUrl } : {}),
        ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
        ...(input.viewsLabel !== undefined ? { viewsLabel: input.viewsLabel } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(trendingVideos.id, id), isNull(trendingVideos.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Video not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'video.update',
      entityType: 'trending_video',
      entityId: id,
      changes: { before: existing, after: updated },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['videos'])
  return getVideoById(id)
}

export const toggleVideoActive = async (
  id: string,
  isActive: boolean,
  auditContext: VideoAuditContext,
): Promise<AdminVideo> => {
  const existing = await getVideoById(id)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(trendingVideos)
      .set({
        isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(trendingVideos.id, id), isNull(trendingVideos.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Video not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'video.toggle_active',
      entityType: 'trending_video',
      entityId: id,
      changes: { before: { isActive: existing.isActive }, after: { isActive } },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['videos'])
  return getVideoById(id)
}

export const reorderVideos = async (
  input: ReorderVideosInput,
  auditContext: VideoAuditContext,
): Promise<AdminVideo[]> => {
  await db.transaction(async (tx) => {
    for (let index = 0; index < input.ids.length; index += 1) {
      const videoId = input.ids[index]
      if (!videoId) {
        continue
      }
      await tx
        .update(trendingVideos)
        .set({
          displayOrder: index + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(trendingVideos.id, videoId), isNull(trendingVideos.deletedAt)))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'video.reorder',
      entityType: 'trending_video',
      entityId: input.ids[0] ?? '',
      changes: { order: input.ids },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['videos'])
  return listAdminVideos()
}

export const deleteVideo = async (
  id: string,
  auditContext: VideoAuditContext,
): Promise<void> => {
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .update(trendingVideos)
      .set({
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(trendingVideos.id, id), isNull(trendingVideos.deletedAt)))
      .returning()

    if (!deleted) {
      throw new AppError('NOT_FOUND', 'Video not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'video.delete',
      entityType: 'trending_video',
      entityId: id,
      changes: { before: deleted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['videos'])
}
