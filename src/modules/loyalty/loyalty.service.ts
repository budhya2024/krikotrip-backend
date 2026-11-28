import { aliasedTable, and, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  authUsers,
  customerProfiles,
  enquiries,
  loyaltyLedger,
  mediaAssets,
  systemSettings,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { resolveMediaUrl } from '@/integrations/storage/object-storage'
import { AppError } from '@/shared/errors'
import {
  applyLedgerEffect,
  resolveLoyaltyConfig,
  type LoyaltyEntryType,
  type LoyaltyTier,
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
  tier?: LoyaltyTier | 'all' | undefined
  page?: number | undefined
  limit?: number | undefined
}

export interface ListLoyaltyTransactionsOptions {
  page?: number | undefined
  limit?: number | undefined
}

const customerAvatarMedia = aliasedTable(mediaAssets, 'customer_avatar_media')

const totalBookingsSql = sql<number>`(
  select count(*) from ${enquiries}
  where ${enquiries.customerUserId} = ${customerProfiles.userId} and ${enquiries.deletedAt} is null
)::int`

const customerSummaryColumns = {
  id: customerProfiles.userId,
  fullName: customerProfiles.fullName,
  userName: authUsers.name,
  email: authUsers.email,
  phoneCountryCode: customerProfiles.phoneCountryCode,
  phone: customerProfiles.phone,
  location: customerProfiles.location,
  avatarObjectKey: customerAvatarMedia.objectKey,
  avatarExternalUrl: customerAvatarMedia.externalUrl,
  userImage: authUsers.image,
  pointsBalance: customerProfiles.loyaltyPointsBalance,
  pointsLifetime: customerProfiles.loyaltyPointsLifetime,
  tier: customerProfiles.tier,
  totalBookings: totalBookingsSql,
  createdAt: customerProfiles.createdAt,
}

const customerDetailColumns = {
  ...customerSummaryColumns,
  bio: customerProfiles.bio,
  marketingOptIn: customerProfiles.marketingOptIn,
  updatedAt: customerProfiles.updatedAt,
}

const customerDetailQuery = () =>
  db
    .select(customerDetailColumns)
    .from(customerProfiles)
    .leftJoin(authUsers, eq(customerProfiles.userId, authUsers.id))
    .leftJoin(customerAvatarMedia, eq(customerProfiles.avatarMediaId, customerAvatarMedia.id))

interface CustomerSummaryRow {
  id: string
  fullName: string | null
  userName: string | null
  email: string | null
  phoneCountryCode: string | null
  phone: string | null
  location: string | null
  avatarObjectKey: string | null
  avatarExternalUrl: string | null
  userImage: string | null
  pointsBalance: number
  pointsLifetime: number
  tier: LoyaltyTier
  totalBookings: number
  createdAt: Date
}

const toCustomerSummary = (row: CustomerSummaryRow) => ({
  id: row.id,
  name: row.fullName?.trim() || row.userName?.trim() || 'Customer',
  email: row.email,
  phone: row.phone ? `${row.phoneCountryCode ?? ''} ${row.phone}`.trim() : null,
  location: row.location,
  avatarUrl: resolveMediaUrl(row.avatarObjectKey, row.avatarExternalUrl) ?? row.userImage,
  pointsBalance: row.pointsBalance,
  pointsLifetime: row.pointsLifetime,
  tier: row.tier,
  totalBookings: row.totalBookings,
  createdAt: row.createdAt.toISOString(),
})

const ledgerColumns = {
  entry: loyaltyLedger,
  enquiryReference: enquiries.reference,
}

const ledgerQuery = () =>
  db.select(ledgerColumns).from(loyaltyLedger).leftJoin(enquiries, eq(loyaltyLedger.enquiryId, enquiries.id))

const toLedgerItem = (row: { entry: typeof loyaltyLedger.$inferSelect; enquiryReference: string | null }) => ({
  ...row.entry,
  enquiryReference: row.enquiryReference,
  createdAt: row.entry.createdAt.toISOString(),
})

export const recordLoyaltyTransaction = async (
  tx: DbTransaction,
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

  const items = await ledgerQuery()
    .where(eq(loyaltyLedger.customerUserId, customerUserId))
    .orderBy(desc(loyaltyLedger.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: items.map(toLedgerItem),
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
    conditions.push(eq(customerProfiles.tier, options.tier))
  }

  if (options.q && options.q.trim().length > 0) {
    const pattern = `%${options.q.trim()}%`
    const searchFilter = or(
      ilike(authUsers.name, pattern),
      ilike(authUsers.email, pattern),
      ilike(customerProfiles.fullName, pattern),
      ilike(customerProfiles.phone, pattern),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db
    .select({ total: count() })
    .from(customerProfiles)
    .leftJoin(authUsers, eq(customerProfiles.userId, authUsers.id))
    .where(whereClause)

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const rows = await customerDetailQuery()
    .where(whereClause)
    .orderBy(desc(customerProfiles.createdAt))
    .limit(limit)
    .offset(offset)

  const data = rows.map(toCustomerSummary)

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
  const [row] = await customerDetailQuery()
    .where(and(eq(customerProfiles.userId, userId), isNull(customerProfiles.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Customer profile not found')
  }

  const [transactions, bookings] = await Promise.all([
    ledgerQuery()
      .where(eq(loyaltyLedger.customerUserId, userId))
      .orderBy(desc(loyaltyLedger.createdAt))
      .limit(20),
    db
      .select({
        id: enquiries.id,
        reference: enquiries.reference,
        packageTitle: enquiries.packageTitleSnapshot,
        status: enquiries.status,
        finalPricePaise: enquiries.finalPricePaise,
        estimatePaise: enquiries.estimatePaise,
        createdAt: enquiries.createdAt,
      })
      .from(enquiries)
      .where(and(eq(enquiries.customerUserId, userId), isNull(enquiries.deletedAt)))
      .orderBy(desc(enquiries.createdAt))
      .limit(10),
  ])

  return {
    ...toCustomerSummary(row),
    bio: row.bio,
    marketingOptIn: row.marketingOptIn,
    updatedAt: row.updatedAt.toISOString(),
    recentTransactions: transactions.map(toLedgerItem),
    recentBookings: bookings.map((booking) => ({
      ...booking,
      createdAt: booking.createdAt.toISOString(),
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
    const [profile] = await tx
      .select({ userId: customerProfiles.userId })
      .from(customerProfiles)
      .where(and(eq(customerProfiles.userId, userId), isNull(customerProfiles.deletedAt)))
      .limit(1)
    if (!profile) {
      throw new AppError('NOT_FOUND', 'Customer profile not found')
    }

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
