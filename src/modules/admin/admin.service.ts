import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { adminProfiles } from '@/db/schema/admin'
import { users } from '@/db/schema/auth'
import { mediaAssets } from '@/db/schema/media'
import { auditLog } from '@/modules/audit/audit.service'
import { invalidateAccountCache } from '@/integrations/auth/account'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { AppError } from '@/shared/errors'
import type { AdminUser, UpdateAdminProfileInput } from './admin.schemas'

export interface AuditContext {
  ip?: string | null | undefined
  userAgent?: string | null | undefined
  requestId?: string | null | undefined
}

const resolveAvatarUrl = async (
  avatarMediaId: string | null | undefined,
  fallbackUrl: string | null,
): Promise<string | null> => {
  if (!avatarMediaId) {
    return fallbackUrl
  }
  const [asset] = await db
    .select({ objectKey: mediaAssets.objectKey, externalUrl: mediaAssets.externalUrl })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, avatarMediaId))
    .limit(1)

  if (!asset) {
    return fallbackUrl
  }
  if (asset.objectKey) {
    return publicObjectUrl(asset.objectKey)
  }
  return asset.externalUrl ?? fallbackUrl
}

export const getAdminSession = async (
  userId: string,
  userFallback?: { email?: string | null; name?: string | null },
): Promise<{ user: AdminUser }> => {
  let [profile] = await db
    .select()
    .from(adminProfiles)
    .where(eq(adminProfiles.userId, userId))
    .limit(1)

  if (!profile) {
    const [inserted] = await db
      .insert(adminProfiles)
      .values({ userId })
      .returning()
    profile = inserted
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  const email = user?.email || userFallback?.email || `${userId}@example.com`
  const name = user?.name || userFallback?.name || 'Super Admin'
  const fallbackAvatar = user?.image || null
  const avatarUrl = await resolveAvatarUrl(profile?.avatarMediaId, fallbackAvatar)

  return {
    user: {
      id: userId,
      email,
      name,
      role: 'super_admin',
      phone: profile?.phone ?? null,
      avatarUrl,
    },
  }
}

export const updateAdminProfile = async (
  userId: string,
  input: UpdateAdminProfileInput,
  context?: AuditContext,
  userFallback?: { email?: string | null; name?: string | null },
): Promise<{ user: AdminUser }> => {
  return db.transaction(async (tx) => {
    let [profile] = await tx
      .select()
      .from(adminProfiles)
      .where(eq(adminProfiles.userId, userId))
      .limit(1)

    if (!profile) {
      const [inserted] = await tx
        .insert(adminProfiles)
        .values({ userId })
        .returning()
      profile = inserted
    }

    if (!profile) {
      throw new AppError('INTERNAL', 'Failed to initialize admin profile')
    }

    if (input.avatarMediaId !== undefined && input.avatarMediaId !== null) {
      const [validMedia] = await tx
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, input.avatarMediaId))
        .limit(1)

      if (!validMedia || validMedia.status !== 'ready') {
        throw new AppError('BAD_REQUEST', 'Invalid or unready avatar media asset')
      }
    }

    const [currentUser] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)
    const beforeName = currentUser?.name ?? null
    const newName = input.name ?? beforeName
    if (input.name !== undefined && input.name !== beforeName) {
      await tx.update(users).set({ name: input.name }).where(eq(users.id, userId))
    }

    const beforePhone = profile.phone
    const beforeAvatarMediaId = profile.avatarMediaId
    const newPhone = input.phone !== undefined ? input.phone : profile.phone
    const newAvatarMediaId =
      input.avatarMediaId !== undefined ? input.avatarMediaId : profile.avatarMediaId

    const [updated] = await tx
      .update(adminProfiles)
      .set({
        phone: newPhone,
        avatarMediaId: newAvatarMediaId,
        updatedAt: new Date(),
      })
      .where(eq(adminProfiles.userId, userId))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Admin profile not found')
    }

    await auditLog(tx, {
      actorUserId: userId,
      actorType: 'super_admin',
      action: 'admin.profile_update',
      entityType: 'admin_profile',
      entityId: userId,
      changes: {
        before: { name: beforeName, phone: beforePhone, avatarMediaId: beforeAvatarMediaId },
        after: { name: newName, phone: newPhone, avatarMediaId: newAvatarMediaId },
      },
      ip: context?.ip ?? null,
      userAgent: context?.userAgent ?? null,
      requestId: context?.requestId ?? null,
    })

    invalidateAccountCache(userId)

    const [user] = await tx
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)

    const email = user?.email || userFallback?.email || `${userId}@example.com`
    const name = user?.name || userFallback?.name || 'Super Admin'
    const fallbackAvatar = user?.image || null
    const avatarUrl = await resolveAvatarUrl(updated.avatarMediaId, fallbackAvatar)

    return {
      user: {
        id: userId,
        email,
        name,
        role: 'super_admin',
        phone: updated.phone ?? null,
        avatarUrl,
      },
    }
  })
}
