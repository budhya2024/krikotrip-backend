import { and, asc, count, desc, eq, ilike, inArray, isNull, or, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  authUsers,
  customerProfiles,
  loyaltyLedger,
  mediaAssets,
  systemSettings,
  type CustomerProfile,
  type LoyaltyEntryType,
  type LoyaltyLedgerEntry,
  type LoyaltyTier,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { AppError } from '@/shared/errors'
import {
  applyLedgerEffect,
  resolveLoyaltyConfig,
  type LoyaltyConfig,
} from './loyalty.policy'

export interface AuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
}

export interface RecordLoyaltyInput {
  customerUserId: string
  entryType: LoyaltyEntryType
  points: number
  enquiryId?: string | null | undefined
  note?: string | null | undefined
  createdByUserId?: string | null | undefined
}

export interface ListCustomersOptions {
  q?: string | undefined
  tier?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export interface ListLoyaltyTransactionsOptions {
  page?: number | undefined
  limit?: number | undefined
}

const resolveAvatarUrl = async (
  avatarMediaId: string | null | undefined,
  fallbackImage: string | null,
): Promise<string | null> => {
  if (!avatarMediaId) {
    return fallbackImage
  }
  const [asset] = await db
    .select({ objectKey: mediaAssets.objectKey, externalUrl: mediaAssets.externalUrl })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, avatarMediaId))
    .limit(1)

  if (!asset) {
    return fallbackImage
  }
  if (asset.objectKey) {
    return publicObjectUrl(asset.objectKey)
  }
  return asset.externalUrl ?? fallbackImage
}

export const recordLoyaltyTransaction = async (
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: RecordLoyaltyInput,
) => {
  let [profile] = await tx
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, input.customerUserId))
    .for('update')

  if (!profile) {
    const [inserted] = await tx
      .insert(customerProfiles)
      .values({
        userId: input.customerUserId,
        loyaltyPointsBalance: 0,
        loyaltyPointsLifetime: 0,
        tier: 'silver_explorer',
      })
      .returning()
    profile = inserted
  }

  if (!profile) {
    throw new AppError('INTERNAL', 'Failed to initialize customer profile for loyalty')
  }

  const [settings] = await tx
    .select({ loyaltyConfig: systemSettings.loyaltyConfig })
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)

  const config = resolveLoyaltyConfig(settings?.loyaltyConfig)
  const effect = applyLedgerEffect(
    profile.loyaltyPointsBalance,
    profile.loyaltyPointsLifetime,
    input.entryType,
    input.points,
    config,
  )

  await tx
    .update(customerProfiles)
    .set({
      loyaltyPointsBalance: effect.balanceAfter,
      loyaltyPointsLifetime: effect.lifetimeAfter,
      tier: effect.tierAfter,
      updatedAt: new Date(),
    })
    .where(eq(customerProfiles.userId, input.customerUserId))

  const [entry] = await tx
    .insert(loyaltyLedger)
    .values({
      customerUserId: input.customerUserId,
      enquiryId: input.enquiryId ?? null,
      entryType: input.entryType,
      points: input.points,
      balanceAfter: effect.balanceAfter,
      note: input.note ?? null,
      createdByUserId: input.createdByUserId ?? null,
    })
    .returning()

  if (!entry) {
    throw new AppError('INTERNAL', 'Failed to create loyalty ledger entry')
  }

  return {
    entry,
    balanceAfter: effect.balanceAfter,
    lifetimeAfter: effect.lifetimeAfter,
    tierAfter: effect.tierAfter,
  }
}

export const getCustomerTransactions = async (
  customerUserId: string,
  options: ListLoyaltyTransactionsOptions = {},
) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const [totalRes] = await db
    .select({ total: count() })
    .from(loyaltyLedger)
    .where(eq(loyaltyLedger.customerUserId, customerUserId))

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const items = await db
    .select()
    .from(loyaltyLedger)
    .where(eq(loyaltyLedger.customerUserId, customerUserId))
    .orderBy(desc(loyaltyLedger.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: items.map((i) => ({
      ...i,
      createdAt: i.createdAt.toISOString(),
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const listAdminCustomers = async (options: ListCustomersOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [isNull(customerProfiles.deletedAt)]

  if (options.tier && options.tier !== 'all') {
    conditions.push(eq(customerProfiles.tier, options.tier as LoyaltyTier))
  }

  if (options.q && options.q.trim().length > 0) {
    const pattern = `%${options.q.trim()}%`
    conditions.push(
      or(
        ilike(authUsers.name, pattern),
        ilike(authUsers.email, pattern),
        ilike(customerProfiles.fullName, pattern),
        ilike(customerProfiles.phone, pattern),
      )!,
    )
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db
    .select({ total: count() })
    .from(customerProfiles)
    .leftJoin(authUsers, eq(customerProfiles.userId, authUsers.id))
    .where(whereClause)

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const rows = await db
    .select({
      id: customerProfiles.userId,
      fullName: customerProfiles.fullName,
      userName: authUsers.name,
      email: authUsers.email,
      phone: customerProfiles.phone,
      location: customerProfiles.location,
      avatarMediaId: customerProfiles.avatarMediaId,
      userImage: authUsers.image,
      pointsBalance: customerProfiles.loyaltyPointsBalance,
      pointsLifetime: customerProfiles.loyaltyPointsLifetime,
      tier: customerProfiles.tier,
      createdAt: customerProfiles.createdAt,
    })
    .from(customerProfiles)
    .leftJoin(authUsers, eq(customerProfiles.userId, authUsers.id))
    .where(whereClause)
    .orderBy(desc(customerProfiles.createdAt))
    .limit(limit)
    .offset(offset)

  const data = await Promise.all(
    rows.map(async (row) => {
      const avatarUrl = await resolveAvatarUrl(row.avatarMediaId, row.userImage)
      return {
        id: row.id,
        name: row.fullName?.trim() || row.userName?.trim() || 'Customer',
        email: row.email || `${row.id}@example.com`,
        phone: row.phone,
        location: row.location,
        avatarUrl,
        pointsBalance: row.pointsBalance,
        pointsLifetime: row.pointsLifetime,
        tier: row.tier,
        totalBookings: 0,
        createdAt: row.createdAt.toISOString(),
      }
    }),
  )

  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const getAdminCustomerById = async (userId: string) => {
  const [row] = await db
    .select({
      id: customerProfiles.userId,
      fullName: customerProfiles.fullName,
      userName: authUsers.name,
      email: authUsers.email,
      phone: customerProfiles.phone,
      location: customerProfiles.location,
      bio: customerProfiles.bio,
      avatarMediaId: customerProfiles.avatarMediaId,
      userImage: authUsers.image,
      marketingOptIn: customerProfiles.marketingOptIn,
      pointsBalance: customerProfiles.loyaltyPointsBalance,
      pointsLifetime: customerProfiles.loyaltyPointsLifetime,
      tier: customerProfiles.tier,
      createdAt: customerProfiles.createdAt,
      updatedAt: customerProfiles.updatedAt,
    })
    .from(customerProfiles)
    .leftJoin(authUsers, eq(customerProfiles.userId, authUsers.id))
    .where(and(eq(customerProfiles.userId, userId), isNull(customerProfiles.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Customer profile not found')
  }

  const avatarUrl = await resolveAvatarUrl(row.avatarMediaId, row.userImage)

  const transactions = await db
    .select()
    .from(loyaltyLedger)
    .where(eq(loyaltyLedger.customerUserId, userId))
    .orderBy(desc(loyaltyLedger.createdAt))
    .limit(20)

  return {
    id: row.id,
    name: row.fullName?.trim() || row.userName?.trim() || 'Customer',
    email: row.email || `${row.id}@example.com`,
    phone: row.phone,
    location: row.location,
    bio: row.bio,
    avatarUrl,
    marketingOptIn: row.marketingOptIn,
    pointsBalance: row.pointsBalance,
    pointsLifetime: row.pointsLifetime,
    tier: row.tier,
    totalBookings: 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    recentTransactions: transactions.map((t) => ({
      ...t,
      createdAt: t.createdAt.toISOString(),
    })),
  }
}

export const adjustCustomerLoyalty = async (
  userId: string,
  input: { points: number; note: string },
  adminUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const result = await recordLoyaltyTransaction(tx, {
      customerUserId: userId,
      entryType: 'adjust',
      points: input.points,
      note: input.note,
      createdByUserId: adminUserId,
    })

    await auditLog(tx, {
      actorUserId: adminUserId,
      actorType: 'super_admin',
      action: 'customer.loyalty_adjustment',
      entityType: 'customer_profile',
      entityId: userId,
      changes: {
        pointsAdjusted: input.points,
        note: input.note,
        balanceAfter: result.balanceAfter,
        tierAfter: result.tierAfter,
      },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })
  })

  return await getAdminCustomerById(userId)
}
