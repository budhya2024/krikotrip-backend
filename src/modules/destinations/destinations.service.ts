import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, mediaAssets, tourPackages } from '@/db/schema'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import { releasedSlug, slugify } from '@/shared/slug'
import type {
  AdminDestination,
  CreateDestinationInput,
  PublicDestination,
  ReorderDestinationsInput,
  UpdateDestinationInput,
} from './destinations.schemas'

export interface DestinationAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const resolveHeroUrl = (
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string | null => {
  if (objectKey) {
    return publicObjectUrl(objectKey)
  }
  return externalUrl ?? null
}

export const listPublicDestinations = async (
  featured?: boolean,
): Promise<PublicDestination[]> => {
  const conditions = [
    eq(destinations.isActive, true),
    isNull(destinations.deletedAt),
  ]

  if (featured !== undefined) {
    conditions.push(eq(destinations.isFeatured, featured))
  }

  const rows = await db
    .select({
      id: destinations.id,
      slug: destinations.slug,
      name: destinations.name,
      region: destinations.region,
      country: destinations.country,
      continent: destinations.continent,
      summary: destinations.summary,
      activitiesLabel: destinations.activitiesLabel,
      isFeatured: destinations.isFeatured,
      displayOrder: destinations.displayOrder,
      packageCount: sql<number>`(select count(*)::int from ${tourPackages} where ${tourPackages.destinationId} = ${destinations.id} and ${tourPackages.status} = 'published' and ${tourPackages.deletedAt} is null)`,
      heroObjectKey: mediaAssets.objectKey,
      heroExternalUrl: mediaAssets.externalUrl,
    })
    .from(destinations)
    .leftJoin(mediaAssets, eq(destinations.heroMediaId, mediaAssets.id))
    .where(and(...conditions))
    .orderBy(asc(destinations.displayOrder), asc(destinations.name))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    region: row.region,
    country: row.country,
    continent: row.continent,
    summary: row.summary,
    heroImageUrl: resolveHeroUrl(row.heroObjectKey, row.heroExternalUrl),
    activitiesLabel: row.activitiesLabel,
    isFeatured: row.isFeatured,
    displayOrder: row.displayOrder,
    packageCount: Number(row.packageCount),
  }))
}

export const listAdminDestinations = async (
  search?: string,
  isActive?: boolean,
): Promise<AdminDestination[]> => {
  const conditions = [isNull(destinations.deletedAt)]

  if (isActive !== undefined) {
    conditions.push(eq(destinations.isActive, isActive))
  }

  if (search?.trim()) {
    const term = `%${search.trim()}%`
    const searchFilter = or(ilike(destinations.name, term), ilike(destinations.region, term))
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const rows = await db
    .select({
      id: destinations.id,
      slug: destinations.slug,
      name: destinations.name,
      region: destinations.region,
      country: destinations.country,
      continent: destinations.continent,
      summary: destinations.summary,
      heroMediaId: destinations.heroMediaId,
      activitiesLabel: destinations.activitiesLabel,
      isFeatured: destinations.isFeatured,
      isVendorTerritory: destinations.isVendorTerritory,
      displayOrder: destinations.displayOrder,
      isActive: destinations.isActive,
      createdAt: destinations.createdAt,
      updatedAt: destinations.updatedAt,
      heroObjectKey: mediaAssets.objectKey,
      heroExternalUrl: mediaAssets.externalUrl,
    })
    .from(destinations)
    .leftJoin(mediaAssets, eq(destinations.heroMediaId, mediaAssets.id))
    .where(and(...conditions))
    .orderBy(asc(destinations.displayOrder), desc(destinations.createdAt))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    region: row.region,
    country: row.country,
    continent: row.continent,
    summary: row.summary,
    heroMediaId: row.heroMediaId,
    heroImageUrl: resolveHeroUrl(row.heroObjectKey, row.heroExternalUrl),
    activitiesLabel: row.activitiesLabel,
    isFeatured: row.isFeatured,
    isVendorTerritory: row.isVendorTerritory,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const getDestinationById = async (id: string): Promise<AdminDestination> => {
  const [row] = await db
    .select({
      id: destinations.id,
      slug: destinations.slug,
      name: destinations.name,
      region: destinations.region,
      country: destinations.country,
      continent: destinations.continent,
      summary: destinations.summary,
      heroMediaId: destinations.heroMediaId,
      activitiesLabel: destinations.activitiesLabel,
      isFeatured: destinations.isFeatured,
      isVendorTerritory: destinations.isVendorTerritory,
      displayOrder: destinations.displayOrder,
      isActive: destinations.isActive,
      createdAt: destinations.createdAt,
      updatedAt: destinations.updatedAt,
      heroObjectKey: mediaAssets.objectKey,
      heroExternalUrl: mediaAssets.externalUrl,
    })
    .from(destinations)
    .leftJoin(mediaAssets, eq(destinations.heroMediaId, mediaAssets.id))
    .where(and(eq(destinations.id, id), isNull(destinations.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Destination not found')
  }

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    region: row.region,
    country: row.country,
    continent: row.continent,
    summary: row.summary,
    heroMediaId: row.heroMediaId,
    heroImageUrl: resolveHeroUrl(row.heroObjectKey, row.heroExternalUrl),
    activitiesLabel: row.activitiesLabel,
    isFeatured: row.isFeatured,
    isVendorTerritory: row.isVendorTerritory,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createDestination = async (
  input: CreateDestinationInput,
  auditContext: DestinationAuditContext,
): Promise<AdminDestination> => {
  const slug = (input.slug?.trim() || slugify(input.name)).toLowerCase()

  const [existing] = await db
    .select({ id: destinations.id })
    .from(destinations)
    .where(and(eq(destinations.slug, slug), isNull(destinations.deletedAt)))
    .limit(1)

  if (existing) {
    throw new AppError('CONFLICT', `Destination with slug '${slug}' already exists`)
  }

  const [created] = await db
    .insert(destinations)
    .values({
      slug,
      name: input.name,
      region: input.region,
      country: input.country,
      continent: input.continent,
      summary: input.summary ?? null,
      heroMediaId: input.heroMediaId ?? null,
      activitiesLabel: input.activitiesLabel ?? null,
      isFeatured: input.isFeatured,
      isVendorTerritory: input.isVendorTerritory,
      displayOrder: input.displayOrder,
      isActive: input.isActive,
    })
    .returning()

  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create destination')
  }

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'destination.create',
    entityType: 'destination',
    entityId: created.id,
    changes: { input: { ...input, slug } },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['destinations'])

  return getDestinationById(created.id)
}

export const updateDestination = async (
  id: string,
  input: UpdateDestinationInput,
  auditContext: DestinationAuditContext,
): Promise<AdminDestination> => {
  const existing = await getDestinationById(id)
  const slug = (input.slug?.trim() || slugify(input.name)).toLowerCase()

  if (slug !== existing.slug) {
    const [conflict] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(eq(destinations.slug, slug), isNull(destinations.deletedAt)))
      .limit(1)

    if (conflict && conflict.id !== id) {
      throw new AppError('CONFLICT', `Destination with slug '${slug}' already exists`)
    }
  }

  await db
    .update(destinations)
    .set({
      slug,
      name: input.name,
      region: input.region,
      country: input.country,
      continent: input.continent,
      summary: input.summary ?? null,
      heroMediaId: input.heroMediaId ?? null,
      activitiesLabel: input.activitiesLabel ?? null,
      isFeatured: input.isFeatured,
      isVendorTerritory: input.isVendorTerritory,
      displayOrder: input.displayOrder,
      isActive: input.isActive,
      updatedAt: new Date(),
    })
    .where(eq(destinations.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'destination.update',
    entityType: 'destination',
    entityId: id,
    changes: { before: existing, after: { ...input, slug } },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['destinations'])

  return getDestinationById(id)
}

export const toggleDestinationActive = async (
  id: string,
  isActive: boolean,
  auditContext: DestinationAuditContext,
): Promise<AdminDestination> => {
  const existing = await getDestinationById(id)

  await db
    .update(destinations)
    .set({
      isActive,
      updatedAt: new Date(),
    })
    .where(eq(destinations.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'destination.toggle_active',
    entityType: 'destination',
    entityId: id,
    changes: { before: existing.isActive, after: isActive },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['destinations'])

  return getDestinationById(id)
}

export const deleteDestination = async (
  id: string,
  auditContext: DestinationAuditContext,
): Promise<void> => {
  const existing = await getDestinationById(id)

  const [usage] = await db
    .select({ packageCount: sql<number>`count(*)::int` })
    .from(tourPackages)
    .where(and(eq(tourPackages.destinationId, id), isNull(tourPackages.deletedAt)))
  const packageCount = Number(usage?.packageCount ?? 0)
  if (packageCount > 0) {
    throw new AppError(
      'CONFLICT',
      `This destination still has ${packageCount} tour package${packageCount === 1 ? '' : 's'}. Move or delete them before deleting the destination.`,
    )
  }

  await db
    .update(destinations)
    .set({
      slug: releasedSlug(existing.slug, existing.id),
      isActive: false,
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(destinations.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'destination.delete',
    entityType: 'destination',
    entityId: id,
    changes: { deleted: existing },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['destinations'])
}

export const reorderDestinations = async (
  input: ReorderDestinationsInput,
  auditContext: DestinationAuditContext,
): Promise<void> => {
  await db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(destinations)
        .set({
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        })
        .where(eq(destinations.id, item.id))
    }
  })

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'destination.reorder',
    entityType: 'destination',
    entityId: 'batch',
    changes: { items: input.items },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['destinations'])
}
