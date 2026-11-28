import { and, asc, count, desc, eq, ilike, inArray, isNull, lt, lte, gte, ne, or, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  couponPackages,
  couponRedemptions,
  coupons,
  enquiries,
  tourPackages,
  type InsertCoupon,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import { assertValidCouponRules, evaluateCouponDiscount } from './coupon.policy'

const PUBLIC_COUPON_TAGS = ['settings']

const releasedCouponCode = (code: string, id: string) => `${code}__DELETED_${id.replace(/-/g, '').slice(-12).toUpperCase()}`

const assertPackagesExist = async (packageIds: string[]) => {
  if (packageIds.length === 0) return
  const found = await db
    .select({ id: tourPackages.id })
    .from(tourPackages)
    .where(and(inArray(tourPackages.id, packageIds), isNull(tourPackages.deletedAt)))
  if (found.length !== new Set(packageIds).size) {
    throw new AppError('BAD_REQUEST', 'One or more selected packages no longer exist')
  }
}

export interface AuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
}

export interface ValidateCouponInput {
  code: string
  packageSlug: string
  travellers: number
  customerUserId?: string | null | undefined
  ip?: string | null | undefined
}

export const validateCoupon = async (input: ValidateCouponInput) => {
  const normalizedCode = input.code.trim().toUpperCase()

  const [pkg] = await db
    .select({
      id: tourPackages.id,
      title: tourPackages.title,
      pricePaise: tourPackages.pricePaise,
      status: tourPackages.status,
    })
    .from(tourPackages)
    .where(and(eq(tourPackages.slug, input.packageSlug), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!pkg || pkg.status !== 'published') {
    throw new AppError('NOT_FOUND', 'Selected tour package not found or unavailable')
  }

  const [coupon] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.code, normalizedCode), isNull(coupons.deletedAt)))
    .limit(1)

  if (!coupon) {
    throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
  }

  let allowedPackageIds: string[] = []
  if (coupon.appliesTo === 'selected_packages') {
    const pkgLinks = await db
      .select({ packageId: couponPackages.packageId })
      .from(couponPackages)
      .where(eq(couponPackages.couponId, coupon.id))

    allowedPackageIds = pkgLinks.map((p) => p.packageId)
  }

  let userRedemptionsCount = 0
  if (coupon.perUserLimit !== null && input.customerUserId) {
    const [countRes] = await db
      .select({ total: count() })
      .from(couponRedemptions)
      .where(
        and(
          eq(couponRedemptions.couponId, coupon.id),
          eq(couponRedemptions.customerUserId, input.customerUserId),
          ne(couponRedemptions.status, 'released'),
        ),
      )
    userRedemptionsCount = Number(countRes?.total ?? 0)
  }

  const estimatePaise = Number(pkg.pricePaise) * input.travellers

  return evaluateCouponDiscount(
    {
      ...coupon,
      validFrom: coupon.validFrom,
      validUntil: coupon.validUntil,
    },
    {
      estimatePaise,
      packageId: pkg.id,
      allowedPackageIds,
      customerUserId: input.customerUserId,
      userRedemptionsCount,
      now: new Date(),
    },
  )
}

export interface ListCouponsOptions {
  q?: string | undefined
  isActive?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export const listAdminCoupons = async (options: ListCouponsOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [isNull(coupons.deletedAt)]

  if (options.isActive && options.isActive !== 'all') {
    conditions.push(eq(coupons.isActive, options.isActive === 'true'))
  }

  if (options.q && options.q.trim().length > 0) {
    const searchPattern = `%${options.q.trim()}%`
    const searchFilter = or(ilike(coupons.code, searchPattern), ilike(coupons.description, searchPattern))
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db
    .select({ total: count() })
    .from(coupons)
    .where(whereClause)

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const items = await db
    .select()
    .from(coupons)
    .where(whereClause)
    .orderBy(desc(coupons.createdAt))
    .limit(limit)
    .offset(offset)

  const couponIds = items.map((c) => c.id)
  const packagesByCoupon: Record<string, string[]> = {}

  if (couponIds.length > 0) {
    const links = await db
      .select({
        couponId: couponPackages.couponId,
        packageId: couponPackages.packageId,
      })
      .from(couponPackages)
      .where(inArray(couponPackages.couponId, couponIds))

    for (const link of links) {
      const list = packagesByCoupon[link.couponId] ?? []
      list.push(link.packageId)
      packagesByCoupon[link.couponId] = list
    }
  }

  return {
    data: items.map((c) => ({
      ...c,
      discountValue: Number(c.discountValue),
      validFrom: c.validFrom ? c.validFrom.toISOString() : null,
      validUntil: c.validUntil ? c.validUntil.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      packageIds: packagesByCoupon[c.id] ?? [],
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const getAdminCouponById = async (id: string) => {
  const [coupon] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)))
    .limit(1)

  if (!coupon) {
    throw new AppError('NOT_FOUND', 'Coupon not found')
  }

  const links = await db
    .select({ packageId: couponPackages.packageId })
    .from(couponPackages)
    .where(eq(couponPackages.couponId, id))

  return {
    ...coupon,
    discountValue: Number(coupon.discountValue),
    validFrom: coupon.validFrom ? coupon.validFrom.toISOString() : null,
    validUntil: coupon.validUntil ? coupon.validUntil.toISOString() : null,
    createdAt: coupon.createdAt.toISOString(),
    updatedAt: coupon.updatedAt.toISOString(),
    packageIds: links.map((l) => l.packageId),
  }
}

export interface CreateCouponInput {
  code: string
  description?: string | null | undefined
  discountType: 'percent' | 'fixed'
  discountValue: number
  maxDiscountPaise?: number | null | undefined
  minOrderPaise?: number | null | undefined
  validFrom?: string | null | undefined
  validUntil?: string | null | undefined
  usageLimit?: number | null | undefined
  perUserLimit?: number | null | undefined
  isPublic?: boolean | undefined
  isActive?: boolean | undefined
  appliesTo?: 'all' | 'selected_packages' | undefined
  packageIds?: string[] | undefined
}

export const createAdminCoupon = async (
  input: CreateCouponInput,
  userId: string,
  auditContext?: AuditContext,
) => {
  const normalizedCode = input.code.trim().toUpperCase()

  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.code, normalizedCode), isNull(coupons.deletedAt)))
    .limit(1)

  if (existing) {
    throw new AppError('CONFLICT', `Coupon with code "${normalizedCode}" already exists`)
  }

  const appliesTo = input.appliesTo ?? 'all'
  const packageIds = appliesTo === 'selected_packages' ? (input.packageIds ?? []) : []
  assertValidCouponRules({
    discountType: input.discountType,
    discountValue: input.discountValue,
    validFrom: input.validFrom ? new Date(input.validFrom) : null,
    validUntil: input.validUntil ? new Date(input.validUntil) : null,
    appliesTo,
    packageCount: packageIds.length,
  })
  await assertPackagesExist(packageIds)

  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(coupons)
      .values({
        code: normalizedCode,
        description: input.description ?? null,
        discountType: input.discountType,
        discountValue: String(input.discountValue),
        maxDiscountPaise: input.maxDiscountPaise ?? null,
        minOrderPaise: input.minOrderPaise ?? null,
        validFrom: input.validFrom ? new Date(input.validFrom) : null,
        validUntil: input.validUntil ? new Date(input.validUntil) : null,
        usageLimit: input.usageLimit ?? null,
        perUserLimit: input.perUserLimit ?? null,
        isPublic: input.isPublic ?? false,
        isActive: input.isActive ?? true,
        appliesTo,
      })
      .returning()

    if (!created) {
      throw new AppError('INTERNAL', 'Failed to create coupon')
    }

    if (packageIds.length > 0) {
      await tx.insert(couponPackages).values(
        packageIds.map((packageId) => ({
          couponId: created.id,
          packageId,
        })),
      )
    }

    await auditLog(tx, {
      actorUserId: userId,
      actorType: 'super_admin',
      action: 'coupon.create',
      entityType: 'coupon',
      entityId: created.id,
      changes: { after: created },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })

    return {
      ...created,
      discountValue: Number(created.discountValue),
      validFrom: created.validFrom ? created.validFrom.toISOString() : null,
      validUntil: created.validUntil ? created.validUntil.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
      packageIds,
    }
  })

  await contentChanged(PUBLIC_COUPON_TAGS)
  return result
}

export interface UpdateCouponInput {
  code?: string | undefined
  description?: string | null | undefined
  discountType?: 'percent' | 'fixed' | undefined
  discountValue?: number | undefined
  maxDiscountPaise?: number | null | undefined
  minOrderPaise?: number | null | undefined
  validFrom?: string | null | undefined
  validUntil?: string | null | undefined
  usageLimit?: number | null | undefined
  perUserLimit?: number | null | undefined
  isPublic?: boolean | undefined
  isActive?: boolean | undefined
  appliesTo?: 'all' | 'selected_packages' | undefined
  packageIds?: string[] | undefined
}

export const updateAdminCoupon = async (
  id: string,
  input: UpdateCouponInput,
  userId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Coupon not found')
  }

  if (input.code) {
    const normalizedCode = input.code.trim().toUpperCase()
    if (normalizedCode !== existing.code) {
      const [duplicate] = await db
        .select()
        .from(coupons)
        .where(and(eq(coupons.code, normalizedCode), isNull(coupons.deletedAt)))
        .limit(1)

      if (duplicate) {
        throw new AppError('CONFLICT', `Coupon code "${normalizedCode}" is already in use`)
      }
    }
  }

  const appliesTo = input.appliesTo ?? existing.appliesTo
  const existingPackageLinks = await db
    .select({ packageId: couponPackages.packageId })
    .from(couponPackages)
    .where(eq(couponPackages.couponId, id))
  const nextPackageIds =
    appliesTo === 'selected_packages'
      ? (input.packageIds ?? existingPackageLinks.map((link) => link.packageId))
      : []
  const pickDate = (value: string | null | undefined, current: Date | null) =>
    value === undefined ? current : value ? new Date(value) : null
  assertValidCouponRules({
    discountType: input.discountType ?? existing.discountType,
    discountValue: input.discountValue ?? Number(existing.discountValue),
    validFrom: pickDate(input.validFrom, existing.validFrom),
    validUntil: pickDate(input.validUntil, existing.validUntil),
    appliesTo,
    packageCount: nextPackageIds.length,
  })
  await assertPackagesExist(nextPackageIds)

  const result = await db.transaction(async (tx) => {
    const updateValues: Partial<InsertCoupon> = {
      updatedAt: new Date(),
    }

    if (input.code !== undefined) updateValues.code = input.code.trim().toUpperCase()
    if (input.description !== undefined) updateValues.description = input.description
    if (input.discountType !== undefined) updateValues.discountType = input.discountType
    if (input.discountValue !== undefined) updateValues.discountValue = String(input.discountValue)
    if (input.maxDiscountPaise !== undefined) updateValues.maxDiscountPaise = input.maxDiscountPaise
    if (input.minOrderPaise !== undefined) updateValues.minOrderPaise = input.minOrderPaise
    if (input.validFrom !== undefined)
      updateValues.validFrom = input.validFrom ? new Date(input.validFrom) : null
    if (input.validUntil !== undefined)
      updateValues.validUntil = input.validUntil ? new Date(input.validUntil) : null
    if (input.usageLimit !== undefined) updateValues.usageLimit = input.usageLimit
    if (input.perUserLimit !== undefined) updateValues.perUserLimit = input.perUserLimit
    if (input.isPublic !== undefined) updateValues.isPublic = input.isPublic
    if (input.isActive !== undefined) updateValues.isActive = input.isActive
    if (input.appliesTo !== undefined) updateValues.appliesTo = input.appliesTo

    const [updated] = await tx
      .update(coupons)
      .set(updateValues)
      .where(eq(coupons.id, id))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update coupon')
    }

    await tx.delete(couponPackages).where(eq(couponPackages.couponId, id))
    if (nextPackageIds.length > 0) {
      await tx.insert(couponPackages).values(
        nextPackageIds.map((packageId) => ({
          couponId: id,
          packageId,
        })),
      )
    }

    await auditLog(tx, {
      actorUserId: userId,
      actorType: 'super_admin',
      action: 'coupon.update',
      entityType: 'coupon',
      entityId: id,
      changes: { before: existing, after: updated },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })

    return {
      ...updated,
      discountValue: Number(updated.discountValue),
      validFrom: updated.validFrom ? updated.validFrom.toISOString() : null,
      validUntil: updated.validUntil ? updated.validUntil.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      packageIds: nextPackageIds,
    }
  })

  await contentChanged(PUBLIC_COUPON_TAGS)
  return result
}

export const toggleAdminCouponActive = async (
  id: string,
  isActive: boolean,
  userId: string,
  auditContext?: AuditContext,
) => {
  return await updateAdminCoupon(id, { isActive }, userId, auditContext)
}

export const deleteAdminCoupon = async (
  id: string,
  userId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(coupons)
    .where(and(eq(coupons.id, id), isNull(coupons.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Coupon not found')
  }

  await db.transaction(async (tx) => {
    const now = new Date()
    await tx
      .update(coupons)
      .set({
        code: releasedCouponCode(existing.code, existing.id),
        isActive: false,
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(coupons.id, id))

    await auditLog(tx, {
      actorUserId: userId,
      actorType: 'super_admin',
      action: 'coupon.delete',
      entityType: 'coupon',
      entityId: id,
      changes: { before: existing, after: { deletedAt: now } },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })
  })

  await contentChanged(PUBLIC_COUPON_TAGS)
  return { success: true }
}

export const listCouponRedemptions = async (
  couponId: string,
  options: { page?: number; limit?: number } = {},
) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const [totalRes] = await db
    .select({ total: count() })
    .from(couponRedemptions)
    .where(eq(couponRedemptions.couponId, couponId))

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const items = await db
    .select({
      redemption: couponRedemptions,
      enquiryReference: enquiries.reference,
      customerName: enquiries.customerName,
    })
    .from(couponRedemptions)
    .leftJoin(enquiries, eq(couponRedemptions.enquiryId, enquiries.id))
    .where(eq(couponRedemptions.couponId, couponId))
    .orderBy(desc(couponRedemptions.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    data: items.map((row) => ({
      ...row.redemption,
      enquiryReference: row.enquiryReference,
      customerName: row.customerName,
      createdAt: row.redemption.createdAt.toISOString(),
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const getActivePublicCoupons = async () => {
  const now = new Date()
  const rows = await db
    .select({
      code: coupons.code,
      description: coupons.description,
      discountType: coupons.discountType,
      discountValue: coupons.discountValue,
      maxDiscountPaise: coupons.maxDiscountPaise,
      minOrderPaise: coupons.minOrderPaise,
    })
    .from(coupons)
    .where(
      and(
        eq(coupons.isPublic, true),
        eq(coupons.isActive, true),
        isNull(coupons.deletedAt),
        or(isNull(coupons.validFrom), lte(coupons.validFrom, now)),
        or(isNull(coupons.validUntil), gte(coupons.validUntil, now)),
        or(isNull(coupons.usageLimit), lt(coupons.usedCount, coupons.usageLimit)),
      ),
    )
    .orderBy(asc(coupons.createdAt))

  return rows.map((r) => ({
    code: r.code,
    description: r.description,
    discountType: r.discountType,
    discountValue: Number(r.discountValue),
    maxDiscountPaise: r.maxDiscountPaise,
    minOrderPaise: r.minOrderPaise,
  }))
}

export const seedCoupons = async () => {
  const seedList = [
    {
      code: 'KRIKO10',
      description: '10% Off on Premium Tours',
      discountType: 'percent' as const,
      discountValue: '10',
      maxDiscountPaise: 500000,
      minOrderPaise: 1500000,
      isPublic: true,
      isActive: true,
      appliesTo: 'all' as const,
    },
    {
      code: 'EXPLORE2000',
      description: 'Flat ₹2,000 Off on Early Bookings',
      discountType: 'fixed' as const,
      discountValue: '2000',
      maxDiscountPaise: null,
      minOrderPaise: 2000000,
      isPublic: true,
      isActive: true,
      appliesTo: 'all' as const,
    },
    {
      code: 'FESTIVE15',
      description: '15% Festive Special Discount',
      discountType: 'percent' as const,
      discountValue: '15',
      maxDiscountPaise: 750000,
      minOrderPaise: 3000000,
      isPublic: true,
      isActive: true,
      appliesTo: 'all' as const,
    },
    {
      code: 'WELCOME',
      description: 'Welcome to KrikoTrip',
      discountType: 'percent' as const,
      discountValue: '10',
      maxDiscountPaise: 300000,
      minOrderPaise: 1000000,
      isPublic: false,
      isActive: true,
      appliesTo: 'all' as const,
    },
    {
      code: 'TRAVEL',
      description: 'Travel More with KrikoTrip',
      discountType: 'fixed' as const,
      discountValue: '1500',
      maxDiscountPaise: null,
      minOrderPaise: 1500000,
      isPublic: false,
      isActive: true,
      appliesTo: 'all' as const,
    },
    {
      code: 'HOLIDAY',
      description: 'Exclusive Holiday Offer',
      discountType: 'fixed' as const,
      discountValue: '3000',
      maxDiscountPaise: null,
      minOrderPaise: 3500000,
      isPublic: false,
      isActive: true,
      appliesTo: 'all' as const,
    },
  ]

  for (const item of seedList) {
    const [existing] = await db
      .select({ id: coupons.id })
      .from(coupons)
      .where(eq(coupons.code, item.code))
      .limit(1)

    if (!existing) {
      await db.insert(coupons).values(item)
    }
  }
}
