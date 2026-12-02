import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { users } from '@/db/schema/auth'
import { systemSettings } from '@/db/schema'
import { LruCache } from '@/shared/lru-cache'
import { AppError } from '@/shared/errors'

export interface ResolvedAccount {
  userId: string
  email: string
  name: string
  emailVerified: boolean
  banned: boolean
  banReason: string | null
  banExpires: Date | null
  isSuperAdmin: boolean
  role: 'super_admin' | 'customer' | 'vendor_member'
}

const accountCache = new LruCache<string, ResolvedAccount>(1000, 60_000)

type AccountResolverOverride = (userId: string) => Promise<ResolvedAccount | null> | ResolvedAccount | null
let resolverOverride: AccountResolverOverride | null = null

export const setTestAccountResolver = (override: AccountResolverOverride | null) => {
  resolverOverride = override
}

export const invalidateAccountCache = (userId?: string) => {
  if (userId) {
    accountCache.delete(userId)
  } else {
    accountCache.clear()
  }
}

export const resolveAccount = async (userId: string): Promise<ResolvedAccount> => {
  if (resolverOverride) {
    const overridden = await resolverOverride(userId)
    if (!overridden) {
      throw new AppError('UNAUTHENTICATED', 'User account not found')
    }
    return overridden
  }

  const cached = accountCache.get(userId)
  if (cached) {
    return cached
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'User account not found')
  }

  const isBanned = user.banned && (!user.banExpiresAt || user.banExpiresAt > new Date())

  const [settings] = await db
    .select({ superAdminUserId: systemSettings.superAdminUserId })
    .from(systemSettings)
    .limit(1)

  const isSuperAdmin =
    Boolean(settings?.superAdminUserId) &&
    settings?.superAdminUserId === user.id &&
    !isBanned

  const role: ResolvedAccount['role'] = isSuperAdmin ? 'super_admin' : 'customer'

  const account: ResolvedAccount = {
    userId: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerifiedAt !== null,
    banned: isBanned,
    banReason: user.banReason,
    banExpires: user.banExpiresAt,
    isSuperAdmin,
    role,
  }

  accountCache.set(userId, account)
  return account
}
