import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { db } from '@/db/client'
import { mediaAssets, packageThemes, tourPackages, travelThemes } from '@/db/schema'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import { slugify } from '@/shared/slug'
import type {
  AdminTheme,
  CreateThemeInput,
  PublicTheme,
  ReorderThemesInput,
  UpdateThemeInput,
} from './themes.schemas'

export interface ThemeAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const resolvePhotoUrl = (
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string | null => {
  if (objectKey) {
    return publicObjectUrl(objectKey)
  }
  return externalUrl ?? null
}

const computeEffectiveLinkUrl = (slug: string, linkUrl?: string | null): string => {
  const trimmed = linkUrl?.trim()
  if (trimmed) {
    return trimmed
  }
  return `/tour-packages?theme=${slug}`
}

export const listPublicThemes = async (): Promise<PublicTheme[]> => {
  const rows = await db
    .select({
      id: travelThemes.id,
      slug: travelThemes.slug,
      name: travelThemes.name,
      linkUrl: travelThemes.linkUrl,
      displayOrder: travelThemes.displayOrder,
      packageCount: sql<number>`(select count(*)::int from ${packageThemes} join ${tourPackages} on ${tourPackages.id} = ${packageThemes.packageId} where ${packageThemes.themeId} = ${travelThemes.id} and ${tourPackages.status} = 'published' and ${tourPackages.deletedAt} is null)`,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(travelThemes)
    .leftJoin(mediaAssets, eq(travelThemes.photoMediaId, mediaAssets.id))
    .where(eq(travelThemes.isActive, true))
    .orderBy(asc(travelThemes.displayOrder), asc(travelThemes.name))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    photoUrl: resolvePhotoUrl(row.photoObjectKey, row.photoExternalUrl),
    linkUrl: computeEffectiveLinkUrl(row.slug, row.linkUrl),
    displayOrder: row.displayOrder,
    packageCount: Number(row.packageCount),
  }))
}

export const listAdminThemes = async (): Promise<AdminTheme[]> => {
  const rows = await db
    .select({
      id: travelThemes.id,
      slug: travelThemes.slug,
      name: travelThemes.name,
      photoMediaId: travelThemes.photoMediaId,
      linkUrl: travelThemes.linkUrl,
      displayOrder: travelThemes.displayOrder,
      isActive: travelThemes.isActive,
      createdAt: travelThemes.createdAt,
      updatedAt: travelThemes.updatedAt,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(travelThemes)
    .leftJoin(mediaAssets, eq(travelThemes.photoMediaId, mediaAssets.id))
    .orderBy(asc(travelThemes.displayOrder), desc(travelThemes.createdAt))

  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    photoMediaId: row.photoMediaId,
    photoUrl: resolvePhotoUrl(row.photoObjectKey, row.photoExternalUrl),
    linkUrl: row.linkUrl,
    effectiveLinkUrl: computeEffectiveLinkUrl(row.slug, row.linkUrl),
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const getThemeById = async (id: string): Promise<AdminTheme> => {
  const [row] = await db
    .select({
      id: travelThemes.id,
      slug: travelThemes.slug,
      name: travelThemes.name,
      photoMediaId: travelThemes.photoMediaId,
      linkUrl: travelThemes.linkUrl,
      displayOrder: travelThemes.displayOrder,
      isActive: travelThemes.isActive,
      createdAt: travelThemes.createdAt,
      updatedAt: travelThemes.updatedAt,
      photoObjectKey: mediaAssets.objectKey,
      photoExternalUrl: mediaAssets.externalUrl,
    })
    .from(travelThemes)
    .leftJoin(mediaAssets, eq(travelThemes.photoMediaId, mediaAssets.id))
    .where(eq(travelThemes.id, id))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Travel theme not found')
  }

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    photoMediaId: row.photoMediaId,
    photoUrl: resolvePhotoUrl(row.photoObjectKey, row.photoExternalUrl),
    linkUrl: row.linkUrl,
    effectiveLinkUrl: computeEffectiveLinkUrl(row.slug, row.linkUrl),
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createTheme = async (
  input: CreateThemeInput,
  auditContext: ThemeAuditContext,
): Promise<AdminTheme> => {
  const slug = (input.slug?.trim() || slugify(input.name)).toLowerCase()

  const [existing] = await db
    .select({ id: travelThemes.id })
    .from(travelThemes)
    .where(eq(travelThemes.slug, slug))
    .limit(1)

  if (existing) {
    throw new AppError('CONFLICT', `Theme with slug '${slug}' already exists`)
  }

  const [created] = await db
    .insert(travelThemes)
    .values({
      slug,
      name: input.name,
      photoMediaId: input.photoMediaId ?? null,
      linkUrl: input.linkUrl?.trim() || null,
      displayOrder: input.displayOrder,
      isActive: input.isActive,
    })
    .returning()

  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create travel theme')
  }

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'theme.create',
    entityType: 'theme',
    entityId: created.id,
    changes: { input: { ...input, slug } },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['themes'])

  return getThemeById(created.id)
}

export const updateTheme = async (
  id: string,
  input: UpdateThemeInput,
  auditContext: ThemeAuditContext,
): Promise<AdminTheme> => {
  const existing = await getThemeById(id)
  const slug = (input.slug?.trim() || slugify(input.name)).toLowerCase()

  if (slug !== existing.slug) {
    const [conflict] = await db
      .select({ id: travelThemes.id })
      .from(travelThemes)
      .where(eq(travelThemes.slug, slug))
      .limit(1)

    if (conflict && conflict.id !== id) {
      throw new AppError('CONFLICT', `Theme with slug '${slug}' already exists`)
    }
  }

  await db
    .update(travelThemes)
    .set({
      slug,
      name: input.name,
      photoMediaId: input.photoMediaId ?? null,
      linkUrl: input.linkUrl?.trim() || null,
      displayOrder: input.displayOrder,
      isActive: input.isActive,
      updatedAt: new Date(),
    })
    .where(eq(travelThemes.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'theme.update',
    entityType: 'theme',
    entityId: id,
    changes: { before: existing, after: { ...input, slug } },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['themes'])

  return getThemeById(id)
}

export const toggleThemeActive = async (
  id: string,
  isActive: boolean,
  auditContext: ThemeAuditContext,
): Promise<AdminTheme> => {
  const existing = await getThemeById(id)

  await db
    .update(travelThemes)
    .set({
      isActive,
      updatedAt: new Date(),
    })
    .where(eq(travelThemes.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'theme.toggle_active',
    entityType: 'theme',
    entityId: id,
    changes: { before: existing.isActive, after: isActive },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['themes'])

  return getThemeById(id)
}

export const deleteTheme = async (
  id: string,
  auditContext: ThemeAuditContext,
): Promise<void> => {
  const existing = await getThemeById(id)

  const [usage] = await db
    .select({ packageCount: sql<number>`count(*)::int` })
    .from(packageThemes)
    .innerJoin(tourPackages, eq(tourPackages.id, packageThemes.packageId))
    .where(and(eq(packageThemes.themeId, id), isNull(tourPackages.deletedAt)))
  const packageCount = Number(usage?.packageCount ?? 0)
  if (packageCount > 0) {
    throw new AppError(
      'CONFLICT',
      `This theme is assigned to ${packageCount} tour package${packageCount === 1 ? '' : 's'}. Remove it from those packages before deleting it.`,
    )
  }

  await db.delete(travelThemes).where(eq(travelThemes.id, id))

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'theme.delete',
    entityType: 'theme',
    entityId: id,
    changes: { deleted: existing },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['themes'])
}

export const reorderThemes = async (
  input: ReorderThemesInput,
  auditContext: ThemeAuditContext,
): Promise<void> => {
  await db.transaction(async (tx) => {
    for (const item of input.items) {
      await tx
        .update(travelThemes)
        .set({
          displayOrder: item.displayOrder,
          updatedAt: new Date(),
        })
        .where(eq(travelThemes.id, item.id))
    }
  })

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'theme.reorder',
    entityType: 'theme',
    entityId: 'batch',
    changes: { items: input.items },
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['themes'])
}
