import { and, eq, lt, sql } from 'drizzle-orm'
import sharp, { type OutputInfo } from 'sharp'
import { env } from '@/config/env'
import { db } from '@/db/client'
import { adminProfiles, customerProfiles, mediaAssets } from '@/db/schema'
import {
  buildStorageObjectKey,
  deleteObject,
  headObject,
  presignUploadUrl,
  publicObjectUrl,
  putObject,
} from '@/integrations/storage/object-storage'
import { AppError } from '@/shared/errors'
import type { PresignVideoBody, UploadAdminImageBody } from './media.schemas'
import { validateImageBuffer } from './media.validator'

export interface UploadFileInput {
  buffer: Buffer
  originalname: string
  mimetype: string
  size: number
}

export const uploadAdminImage = async (
  file: UploadFileInput,
  body: UploadAdminImageBody,
  userId: string,
) => {
  validateImageBuffer(file.buffer, file.originalname)

  let processed: { data: Buffer; info: OutputInfo }
  try {
    processed = await sharp(file.buffer)
      .rotate()
      .resize({
        width: 2560,
        height: 2560,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new AppError('BAD_REQUEST', 'Corrupt or unreadable image file')
  }

  const key = buildStorageObjectKey(body.purpose, 'webp')
  await putObject({
    visibility: 'public',
    key,
    body: processed.data,
    contentType: 'image/webp',
  })

  const [asset] = await db
    .insert(mediaAssets)
    .values({
      source: 'storage',
      bucket: env.STORAGE_PUBLIC_BUCKET,
      objectKey: key,
      kind: 'image',
      mimeType: 'image/webp',
      sizeBytes: processed.info.size,
      width: processed.info.width,
      height: processed.info.height,
      purpose: body.purpose,
      altText: body.altText ?? null,
      status: 'ready',
      uploadedByUserId: userId,
    })
    .returning()

  if (!asset) {
    throw new AppError('INTERNAL', 'Failed to save uploaded image record')
  }

  return {
    id: asset.id,
    url: publicObjectUrl(key),
    width: processed.info.width,
    height: processed.info.height,
    sizeBytes: processed.info.size,
    mimeType: 'image/webp',
    purpose: body.purpose,
  }
}

export const uploadCustomerAvatar = async (
  file: UploadFileInput,
  userId: string,
) => {
  validateImageBuffer(file.buffer, file.originalname)

  let processed: { data: Buffer; info: OutputInfo }
  try {
    processed = await sharp(file.buffer)
      .rotate()
      .resize(512, 512, { fit: 'cover' })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true })
  } catch {
    throw new AppError('BAD_REQUEST', 'Corrupt or unreadable image file')
  }

  const key = buildStorageObjectKey('avatar', 'webp')
  await putObject({
    visibility: 'public',
    key,
    body: processed.data,
    contentType: 'image/webp',
  })

  return await db.transaction(async (tx) => {
    const [existingProfile] = await tx
      .select({ avatarMediaId: customerProfiles.avatarMediaId })
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, userId))
      .limit(1)

    const [newAsset] = await tx
      .insert(mediaAssets)
      .values({
        source: 'storage',
        bucket: env.STORAGE_PUBLIC_BUCKET,
        objectKey: key,
        kind: 'image',
        mimeType: 'image/webp',
        sizeBytes: processed.info.size,
        width: processed.info.width,
        height: processed.info.height,
        purpose: 'avatar',
        status: 'ready',
        uploadedByUserId: userId,
      })
      .returning()

    if (!newAsset) {
      throw new AppError('INTERNAL', 'Failed to save avatar asset')
    }

    if (existingProfile) {
      await tx
        .update(customerProfiles)
        .set({ avatarMediaId: newAsset.id })
        .where(eq(customerProfiles.userId, userId))
    } else {
      await tx.insert(customerProfiles).values({
        userId,
        avatarMediaId: newAsset.id,
      })
    }

    if (existingProfile?.avatarMediaId) {
      const [oldAsset] = await tx
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, existingProfile.avatarMediaId))
        .limit(1)

      if (oldAsset && oldAsset.source === 'storage' && oldAsset.objectKey) {
        await tx.delete(mediaAssets).where(eq(mediaAssets.id, oldAsset.id))
        try {
          await deleteObject('public', oldAsset.objectKey)
        } catch (error) {
          void error
        }
      }
    }

    return {
      avatarMediaId: newAsset.id,
      avatarUrl: publicObjectUrl(key),
    }
  })
}

export const deleteCustomerAvatar = async (userId: string) => {
  return await db.transaction(async (tx) => {
    const [existingProfile] = await tx
      .select({ avatarMediaId: customerProfiles.avatarMediaId })
      .from(customerProfiles)
      .where(eq(customerProfiles.userId, userId))
      .limit(1)

    if (!existingProfile?.avatarMediaId) {
      return { success: true }
    }

    await tx
      .update(customerProfiles)
      .set({ avatarMediaId: null })
      .where(eq(customerProfiles.userId, userId))

    const [oldAsset] = await tx
      .select()
      .from(mediaAssets)
      .where(eq(mediaAssets.id, existingProfile.avatarMediaId))
      .limit(1)

    if (oldAsset) {
      await tx.delete(mediaAssets).where(eq(mediaAssets.id, oldAsset.id))
      if (oldAsset.source === 'storage' && oldAsset.objectKey) {
        try {
          await deleteObject('public', oldAsset.objectKey)
        } catch (error) {
          void error
        }
      }
    }

    return { success: true }
  })
}

export const presignVideoUpload = async (
  input: PresignVideoBody,
  userId: string,
) => {
  const extension = input.contentType === 'video/mp4' ? 'mp4' : 'webm'
  const key = buildStorageObjectKey(input.purpose, extension)

  const [asset] = await db
    .insert(mediaAssets)
    .values({
      source: 'storage',
      bucket: env.STORAGE_PUBLIC_BUCKET,
      objectKey: key,
      kind: 'video',
      mimeType: input.contentType,
      sizeBytes: input.sizeBytes,
      purpose: input.purpose,
      altText: input.altText ?? null,
      status: 'pending',
      uploadedByUserId: userId,
    })
    .returning()

  if (!asset) {
    throw new AppError('INTERNAL', 'Failed to create pending video asset')
  }

  const uploadUrl = await presignUploadUrl({
    visibility: 'public',
    key,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    expiresInSeconds: 300,
  })

  return {
    mediaId: asset.id,
    uploadUrl,
    objectKey: key,
    publicUrl: publicObjectUrl(key),
    expiresInSeconds: 300,
  }
}

export const completeVideoUpload = async (mediaId: string) => {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1)

  if (!asset || asset.status !== 'pending' || !asset.objectKey) {
    throw new AppError('NOT_FOUND', 'Pending video asset not found')
  }

  let headInfo: { contentType: string | null; sizeBytes: number }
  try {
    headInfo = await headObject('public', asset.objectKey)
  } catch {
    throw new AppError('BAD_REQUEST', 'Uploaded video not found in storage')
  }

  if (headInfo.sizeBytes <= 0) {
    throw new AppError('BAD_REQUEST', 'Uploaded video is empty')
  }

  const [updated] = await db
    .update(mediaAssets)
    .set({
      status: 'ready',
      sizeBytes: headInfo.sizeBytes || asset.sizeBytes,
    })
    .where(eq(mediaAssets.id, mediaId))
    .returning()

  if (!updated) {
    throw new AppError('INTERNAL', 'Failed to update video asset status')
  }

  return {
    id: updated.id,
    url: publicObjectUrl(asset.objectKey),
    status: 'ready',
    sizeBytes: updated.sizeBytes,
    mimeType: updated.mimeType,
  }
}

export const deleteMediaAsset = async (mediaId: string) => {
  const [asset] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1)

  if (!asset) {
    throw new AppError('NOT_FOUND', 'Media asset not found')
  }

  const [inCustomer] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(customerProfiles)
    .where(eq(customerProfiles.avatarMediaId, mediaId))

  if ((inCustomer?.count ?? 0) > 0) {
    throw new AppError('CONFLICT', 'Cannot delete media asset in use by customer profile')
  }

  const [inAdmin] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(adminProfiles)
    .where(eq(adminProfiles.avatarMediaId, mediaId))

  if ((inAdmin?.count ?? 0) > 0) {
    throw new AppError('CONFLICT', 'Cannot delete media asset in use by admin profile')
  }

  if (asset.source === 'storage' && asset.objectKey) {
    try {
      await deleteObject('public', asset.objectKey)
    } catch (error) {
      void error
    }
  }

  await db.delete(mediaAssets).where(eq(mediaAssets.id, mediaId))

  return { success: true }
}

export interface ListMediaFilterInput {
  page?: number | undefined
  limit?: number | undefined
  purpose?: typeof mediaAssets.$inferSelect['purpose'] | undefined
  kind?: 'image' | 'video' | 'document' | undefined
  status?: 'pending' | 'ready' | 'failed' | undefined
}

export const listMediaAssets = async (query: ListMediaFilterInput) => {
  const page = Math.max(1, query.page ?? 1)
  const limit = Math.min(100, Math.max(1, query.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions = []
  if (query.purpose) {
    conditions.push(eq(mediaAssets.purpose, query.purpose))
  }
  if (query.kind) {
    conditions.push(eq(mediaAssets.kind, query.kind))
  }
  if (query.status) {
    conditions.push(eq(mediaAssets.status, query.status))
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mediaAssets)
    .where(whereClause)

  const total = countResult?.count ?? 0

  const rows = await db
    .select()
    .from(mediaAssets)
    .where(whereClause)
    .limit(limit)
    .offset(offset)
    .orderBy(sql`${mediaAssets.createdAt} desc`)

  const items = rows.map((item) => ({
    id: item.id,
    url: item.objectKey ? publicObjectUrl(item.objectKey) : (item.externalUrl ?? ''),
    kind: item.kind,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    width: item.width,
    height: item.height,
    durationSeconds: item.durationSeconds,
    altText: item.altText,
    purpose: item.purpose,
    status: item.status,
    createdAt: item.createdAt.toISOString(),
  }))

  return { items, total, page, limit }
}

export const cleanupExpiredPendingMedia = async (): Promise<number> => {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)

  const expiredAssets = await db
    .select()
    .from(mediaAssets)
    .where(and(eq(mediaAssets.status, 'pending'), lt(mediaAssets.createdAt, cutoff)))

  let deletedCount = 0

  for (const asset of expiredAssets) {
    if (asset.source === 'storage' && asset.objectKey) {
      try {
        await deleteObject('public', asset.objectKey)
      } catch (error) {
        void error
      }
    }
    await db.delete(mediaAssets).where(eq(mediaAssets.id, asset.id))
    deletedCount += 1
  }

  return deletedCount
}
