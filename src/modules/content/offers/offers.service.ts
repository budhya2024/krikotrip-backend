import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import { homeOffers, mediaAssets } from '@/db/schema'
import { resolveMediaUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import type {
  AdminOffer,
  CreateOfferInput,
  PublicOffer,
  ReorderOffersInput,
  UpdateOfferInput,
} from './offers.schemas'

export interface OfferAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

export const listPublicOffers = async (): Promise<PublicOffer[]> => {
  const rows = await db
    .select({
      id: homeOffers.id,
      photoMediaId: homeOffers.photoMediaId,
      linkUrl: homeOffers.linkUrl,
      displayOrder: homeOffers.displayOrder,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(homeOffers)
    .leftJoin(mediaAssets, eq(homeOffers.photoMediaId, mediaAssets.id))
    .where(and(eq(homeOffers.isActive, true), isNull(homeOffers.deletedAt)))
    .orderBy(asc(homeOffers.displayOrder), desc(homeOffers.createdAt))

  return rows.map((row) => ({
    id: row.id,
    photoUrl: resolveMediaUrl(row.photoObjectKey, row.photoExternalUrl),
    photoMediaId: row.photoMediaId,
    linkUrl: row.linkUrl,
    displayOrder: row.displayOrder,
  }))
}

export const listAdminOffers = async (): Promise<AdminOffer[]> => {
  const rows = await db
    .select({
      id: homeOffers.id,
      photoMediaId: homeOffers.photoMediaId,
      linkUrl: homeOffers.linkUrl,
      displayOrder: homeOffers.displayOrder,
      isActive: homeOffers.isActive,
      createdAt: homeOffers.createdAt,
      updatedAt: homeOffers.updatedAt,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(homeOffers)
    .leftJoin(mediaAssets, eq(homeOffers.photoMediaId, mediaAssets.id))
    .where(isNull(homeOffers.deletedAt))
    .orderBy(asc(homeOffers.displayOrder), desc(homeOffers.createdAt))

  return rows.map((row) => ({
    id: row.id,
    photoMediaId: row.photoMediaId,
    photoUrl: resolveMediaUrl(row.photoObjectKey, row.photoExternalUrl),
    linkUrl: row.linkUrl,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const getOfferById = async (id: string): Promise<AdminOffer> => {
  const [row] = await db
    .select({
      id: homeOffers.id,
      photoMediaId: homeOffers.photoMediaId,
      linkUrl: homeOffers.linkUrl,
      displayOrder: homeOffers.displayOrder,
      isActive: homeOffers.isActive,
      createdAt: homeOffers.createdAt,
      updatedAt: homeOffers.updatedAt,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(homeOffers)
    .leftJoin(mediaAssets, eq(homeOffers.photoMediaId, mediaAssets.id))
    .where(and(eq(homeOffers.id, id), isNull(homeOffers.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Offer not found')
  }

  return {
    id: row.id,
    photoMediaId: row.photoMediaId,
    photoUrl: resolveMediaUrl(row.photoObjectKey, row.photoExternalUrl),
    linkUrl: row.linkUrl,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createOffer = async (
  input: CreateOfferInput,
  auditContext: OfferAuditContext,
): Promise<AdminOffer> => {
  const [media] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, input.photoMediaId), isNull(mediaAssets.deletedAt)))
    .limit(1)

  if (!media) {
    throw new AppError('BAD_REQUEST', 'Photo media asset not found')
  }

  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(homeOffers)
      .values({
        photoMediaId: input.photoMediaId,
        linkUrl: input.linkUrl,
        displayOrder: input.displayOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create offer')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'offer.create',
      entityType: 'home_offer',
      entityId: inserted.id,
      changes: { after: inserted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['offers'])
  return getOfferById(result.id)
}

export const updateOffer = async (
  id: string,
  input: UpdateOfferInput,
  auditContext: OfferAuditContext,
): Promise<AdminOffer> => {
  const existing = await getOfferById(id)

  if (input.photoMediaId && input.photoMediaId !== existing.photoMediaId) {
    const [media] = await db
      .select({ id: mediaAssets.id })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, input.photoMediaId), isNull(mediaAssets.deletedAt)))
      .limit(1)

    if (!media) {
      throw new AppError('BAD_REQUEST', 'Photo media asset not found')
    }
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(homeOffers)
      .set({
        ...(input.photoMediaId !== undefined ? { photoMediaId: input.photoMediaId } : {}),
        ...(input.linkUrl !== undefined ? { linkUrl: input.linkUrl } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(homeOffers.id, id), isNull(homeOffers.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Offer not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'offer.update',
      entityType: 'home_offer',
      entityId: id,
      changes: { before: existing, after: updated },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['offers'])
  return getOfferById(id)
}

export const toggleOfferActive = async (
  id: string,
  isActive: boolean,
  auditContext: OfferAuditContext,
): Promise<AdminOffer> => {
  const existing = await getOfferById(id)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(homeOffers)
      .set({
        isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(homeOffers.id, id), isNull(homeOffers.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Offer not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'offer.toggle_active',
      entityType: 'home_offer',
      entityId: id,
      changes: { before: { isActive: existing.isActive }, after: { isActive } },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['offers'])
  return getOfferById(id)
}

export const reorderOffers = async (
  input: ReorderOffersInput,
  auditContext: OfferAuditContext,
): Promise<AdminOffer[]> => {
  await db.transaction(async (tx) => {
    for (let index = 0; index < input.ids.length; index += 1) {
      const offerId = input.ids[index]
      if (!offerId) {
        continue
      }
      await tx
        .update(homeOffers)
        .set({
          displayOrder: index + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(homeOffers.id, offerId), isNull(homeOffers.deletedAt)))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'offer.reorder',
      entityType: 'home_offer',
      entityId: input.ids[0] ?? '',
      changes: { order: input.ids },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['offers'])
  return listAdminOffers()
}

export const deleteOffer = async (
  id: string,
  auditContext: OfferAuditContext,
): Promise<void> => {
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .update(homeOffers)
      .set({
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(homeOffers.id, id), isNull(homeOffers.deletedAt)))
      .returning()

    if (!deleted) {
      throw new AppError('NOT_FOUND', 'Offer not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'offer.delete',
      entityType: 'home_offer',
      entityId: id,
      changes: { before: deleted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['offers'])
}
