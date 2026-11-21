import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { adminProfiles } from '@/db/schema/admin'
import { authUsers } from '@/db/schema/auth'
import { auditLog } from '@/modules/audit/audit.service'
import { invalidateAccountCache } from '@/integrations/auth/account'
import { AppError } from '@/shared/errors'
import type { AdminUser, UpdateAdminProfileInput } from './admin.schemas'

export interface AuditContext {
  ip?: string | null | undefined
  userAgent?: string | null | undefined
  requestId?: string | null | undefined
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
    .from(authUsers)
    .where(eq(authUsers.id, userId))
    .limit(1)

  const email = user?.email || userFallback?.email || `${userId}@example.com`
  const name = user?.name || userFallback?.name || 'Super Admin'
  const avatarUrl = user?.image || null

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

    const beforePhone = profile.phone
    const newPhone = input.phone !== undefined ? input.phone : profile.phone

    const [updated] = await tx
      .update(adminProfiles)
      .set({
        phone: newPhone,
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
        before: { phone: beforePhone },
        after: { phone: newPhone },
      },
      ip: context?.ip ?? null,
      userAgent: context?.userAgent ?? null,
      requestId: context?.requestId ?? null,
    })

    invalidateAccountCache(userId)

    const [user] = await tx
      .select()
      .from(authUsers)
      .where(eq(authUsers.id, userId))
      .limit(1)

    const email = user?.email || userFallback?.email || `${userId}@example.com`
    const name = user?.name || userFallback?.name || 'Super Admin'
    const avatarUrl = user?.image || null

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
