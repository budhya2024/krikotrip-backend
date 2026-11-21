import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { authUsers } from '@/db/schema/auth'
import { systemSettings } from '@/db/schema'
import { LruCache } from '@/shared/lru-cache'
import { AppError } from '@/shared/errors'
import type { Principal } from './principal'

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
  rawRole: string | null
}

const accountCache = new LruCache<string, ResolvedAccount>(1000, 60_000)

type AccountResolverOverride = (principal: Principal) => Promise<ResolvedAccount | null> | ResolvedAccount | null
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

export const resolveAccount = async (principal: Principal): Promise<ResolvedAccount> => {
  if (resolverOverride) {
    const overridden = await resolverOverride(principal)
    if (!overridden) {
      throw new AppError('UNAUTHENTICATED', 'User account not found')
    }
    return overridden
  }

  const cached = accountCache.get(principal.userId)
  if (cached) {
    return cached
  }

  const [user] = await db
    .select()
    .from(authUsers)
    .where(eq(authUsers.id, principal.userId))
    .limit(1)

  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'User account not found')
  }

  const isBanned = user.banned === true && (!user.banExpires || user.banExpires > new Date())

  const [settings] = await db
    .select({ superAdminUserId: systemSettings.superAdminUserId })
    .from(systemSettings)
    .limit(1)

  const isSuperAdmin =
    Boolean(settings?.superAdminUserId) &&
    settings?.superAdminUserId === user.id &&
    user.role === 'admin' &&
    !isBanned

  const role: ResolvedAccount['role'] = isSuperAdmin ? 'super_admin' : 'customer'

  const account: ResolvedAccount = {
    userId: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    banned: isBanned,
    banReason: user.banReason,
    banExpires: user.banExpires,
    isSuperAdmin,
    role,
    rawRole: user.role,
  }

  accountCache.set(principal.userId, account)
  return account
}
