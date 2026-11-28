import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  type SQL,
} from 'drizzle-orm'
import { db } from '@/db/client'
import {
  authUsers,
  customerProfiles,
  destinations,
  enquiries,
  reviewHelpfulVotes,
  reviews,
  systemSettings,
  tourPackages,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { notify } from '@/modules/notifications/notifications.service'
import { AppError } from '@/shared/errors'
import {
  assertVisibilityRules,
  calculatePackageRatingAggregates,
  canCustomerReviewPackage,
  determineInitialReviewStatus,
  getAllowedReviewTransitions,
  validateReviewComment,
  validateReviewRating,
  type ReviewStatus,
  type ReviewTripType,
} from './reviews.policy'

export interface AuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
  actorUserId?: string | undefined
}

export const recomputePackageRatingAggregates = async (packageId: string) => {
  const approvedRows = await db
    .select({ rating: reviews.rating })
    .from(reviews)
    .where(
      and(
        eq(reviews.packageId, packageId),
        eq(reviews.status, 'approved'),
        eq(reviews.showOnPackage, true),
        isNull(reviews.deletedAt),
      ),
    )

  const ratings = approvedRows.map((r) => r.rating)
  const aggs = calculatePackageRatingAggregates(ratings)

  const [updatedPackage] = await db
    .update(tourPackages)
    .set({
      ratingAvg: aggs.ratingAvg,
      reviewsCount: aggs.reviewsCount,
      ratingDistribution: aggs.ratingDistribution,
    })
    .where(eq(tourPackages.id, packageId))
    .returning({ slug: tourPackages.slug })

  await contentChanged(
    updatedPackage ? ['packages', `package:${updatedPackage.slug}`, 'testimonials'] : ['testimonials'],
  )

  return aggs
}

export interface ListPackageReviewsOptions {
  page?: number | undefined
  limit?: number | undefined
  rating?: number | undefined
}

export const getPackageReviews = async (
  slug: string,
  options: ListPackageReviewsOptions = {},
  currentUserId?: string,
) => {
  const [pkg] = await db
    .select()
    .from(tourPackages)
    .where(and(eq(tourPackages.slug, slug), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [
    eq(reviews.packageId, pkg.id),
    eq(reviews.status, 'approved'),
    eq(reviews.showOnPackage, true),
    isNull(reviews.deletedAt),
  ]

  if (options.rating && options.rating >= 1 && options.rating <= 5) {
    conditions.push(eq(reviews.rating, options.rating))
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db.select({ total: count() }).from(reviews).where(whereClause)
  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const rows = await db
    .select()
    .from(reviews)
    .where(whereClause)
    .orderBy(desc(reviews.createdAt))
    .limit(limit)
    .offset(offset)

  let votedReviewIds = new Set<string>()
  if (currentUserId && rows.length > 0) {
    const reviewIds = rows.map((r) => r.id)
    const votes = await db
      .select({ reviewId: reviewHelpfulVotes.reviewId })
      .from(reviewHelpfulVotes)
      .where(
        and(
          eq(reviewHelpfulVotes.voterUserId, currentUserId),
          inArray(reviewHelpfulVotes.reviewId, reviewIds),
        ),
      )
    votedReviewIds = new Set(votes.map((v) => v.reviewId))
  }

  const data = rows.map((r) => ({
    id: r.id,
    packageId: r.packageId,
    authorName: r.authorName,
    authorLocation: r.authorLocation,
    authorAvatarUrl: r.authorAvatarUrl,
    tripType: r.tripType,
    title: r.title,
    comment: r.comment,
    rating: r.rating,
    helpfulCount: r.helpfulCount,
    verifiedBooking: r.verifiedBooking,
    adminReply: r.adminReply,
    adminRepliedAt: r.adminRepliedAt ? r.adminRepliedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    hasVotedHelpful: currentUserId ? votedReviewIds.has(r.id) : false,
  }))

  const rawDist = (pkg.ratingDistribution as Record<string, number> | null) ?? {}
  const ratingDistribution: Record<string, number> = {
    '1': rawDist['1'] ?? 0,
    '2': rawDist['2'] ?? 0,
    '3': rawDist['3'] ?? 0,
    '4': rawDist['4'] ?? 0,
    '5': rawDist['5'] ?? 0,
  }

  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
    summary: {
      ratingAvg: String(pkg.ratingAvg || '0.00'),
      reviewsCount: pkg.reviewsCount || 0,
      ratingDistribution,
    },
  }
}

export interface CreateCustomerReviewInput {
  rating: number
  comment: string
  title?: string | null | undefined
  tripType?: ReviewTripType | null | undefined
  authorLocation?: string | null | undefined
}

export const createCustomerReview = async (
  slug: string,
  customerUserId: string,
  input: CreateCustomerReviewInput,
  auditCtx?: AuditContext,
) => {
  validateReviewRating(input.rating)
  validateReviewComment(input.comment)

  const [pkg] = await db
    .select()
    .from(tourPackages)
    .where(and(eq(tourPackages.slug, slug), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  const [existing] = await db
    .select({ id: reviews.id })
    .from(reviews)
    .where(
      and(
        eq(reviews.packageId, pkg.id),
        eq(reviews.customerUserId, customerUserId),
        isNull(reviews.deletedAt),
      ),
    )
    .limit(1)

  canCustomerReviewPackage(Boolean(existing))

  const [[profile], [account]] = await Promise.all([
    db
      .select({ fullName: customerProfiles.fullName, location: customerProfiles.location })
      .from(customerProfiles)
      .where(and(eq(customerProfiles.userId, customerUserId), isNull(customerProfiles.deletedAt)))
      .limit(1),
    db.select({ name: authUsers.name }).from(authUsers).where(eq(authUsers.id, customerUserId)).limit(1),
  ])

  const authorName = profile?.fullName?.trim() || account?.name?.trim() || 'Valued Traveller'
  const authorLocation = input.authorLocation?.trim() || profile?.location || null

  const [verifiedEnquiry] = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.customerUserId, customerUserId),
        eq(enquiries.packageId, pkg.id),
        inArray(enquiries.status, ['confirmed', 'completed']),
        isNull(enquiries.deletedAt),
      ),
    )
    .limit(1)

  const isVerifiedBooking = Boolean(verifiedEnquiry)

  const [settings] = await db.select().from(systemSettings).where(eq(systemSettings.id, 1)).limit(1)
  const autoApproveVerified = Boolean(settings?.reviewConfig?.autoApproveVerified)

  const statusPlan = determineInitialReviewStatus(autoApproveVerified, isVerifiedBooking)

  const [created] = await db
    .insert(reviews)
    .values({
      packageId: pkg.id,
      customerUserId,
      enquiryId: verifiedEnquiry?.id || null,
      authorName,
      authorLocation,
      authorAvatarUrl: null,
      tripType: input.tripType || null,
      title: input.title?.trim() || null,
      comment: input.comment.trim(),
      rating: input.rating,
      status: statusPlan.status,
      showOnPackage: statusPlan.showOnPackage,
      showOnHome: statusPlan.showOnHome,
      verifiedBooking: isVerifiedBooking,
      createdBy: 'customer',
    })
    .returning()

  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create review')
  }

  if (statusPlan.status === 'approved') {
    await recomputePackageRatingAggregates(pkg.id)
  }

  await notify(db, {
    type: 'review',
    title: 'New Review Submitted',
    body: `${authorName} rated ${pkg.title} ${input.rating} stars`,
    entityType: 'review',
    entityId: created.id,
    targetTab: 'reviews',
  })

  await auditLog(db, {
    actorUserId: customerUserId,
    actorType: 'customer',
    action: 'review.create',
    entityType: 'review',
    entityId: created.id,
    changes: {
      packageId: pkg.id,
      rating: input.rating,
      status: statusPlan.status,
    },
    ip: auditCtx?.ip ?? null,
    userAgent: auditCtx?.userAgent ?? null,
    requestId: auditCtx?.requestId ?? null,
  })

  const message =
    statusPlan.status === 'approved'
      ? 'Your review has been verified and published!'
      : 'Thank you! Your review has been submitted and will appear after moderation.'

  return {
    data: {
      id: created.id,
      packageId: created.packageId,
      authorName: created.authorName,
      authorLocation: created.authorLocation,
      authorAvatarUrl: created.authorAvatarUrl,
      tripType: created.tripType,
      title: created.title,
      comment: created.comment,
      rating: created.rating,
      helpfulCount: created.helpfulCount,
      verifiedBooking: created.verifiedBooking,
      adminReply: created.adminReply,
      adminRepliedAt: created.adminRepliedAt ? created.adminRepliedAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
    },
    status: created.status,
    message,
  }
}

export const toggleReviewHelpful = async (reviewId: string, voterUserId: string) => {
  return db.transaction(async (tx) => {
    const [review] = await tx
      .select({ id: reviews.id })
      .from(reviews)
      .where(
        and(
          eq(reviews.id, reviewId),
          eq(reviews.status, 'approved'),
          eq(reviews.showOnPackage, true),
          isNull(reviews.deletedAt),
        ),
      )
      .limit(1)
      .for('update')

    if (!review) {
      throw new AppError('NOT_FOUND', 'Review not found')
    }

    const removed = await tx
      .delete(reviewHelpfulVotes)
      .where(and(eq(reviewHelpfulVotes.reviewId, reviewId), eq(reviewHelpfulVotes.voterUserId, voterUserId)))
      .returning({ reviewId: reviewHelpfulVotes.reviewId })

    if (removed.length === 0) {
      await tx.insert(reviewHelpfulVotes).values({ reviewId, voterUserId }).onConflictDoNothing()
    }

    const [counted] = await tx
      .select({ total: count() })
      .from(reviewHelpfulVotes)
      .where(eq(reviewHelpfulVotes.reviewId, reviewId))
    const helpfulCount = Number(counted?.total ?? 0)

    await tx.update(reviews).set({ helpfulCount }).where(eq(reviews.id, reviewId))

    return { helpful: removed.length === 0, helpfulCount }
  })
}

export const getTestimonials = async (limitCount = 10) => {
  const limit = Math.min(50, Math.max(1, limitCount))

  const rows = await db
    .select({
      review: reviews,
      packageTitle: tourPackages.title,
      packageSlug: tourPackages.slug,
      destinationName: destinations.name,
    })
    .from(reviews)
    .innerJoin(tourPackages, eq(reviews.packageId, tourPackages.id))
    .leftJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .where(
      and(
        eq(reviews.status, 'approved'),
        eq(reviews.showOnHome, true),
        isNull(reviews.deletedAt),
        isNull(tourPackages.deletedAt),
        eq(tourPackages.status, 'published'),
      ),
    )
    .orderBy(desc(reviews.rating), desc(reviews.createdAt))
    .limit(limit)

  return rows.map((r) => ({
    id: r.review.id,
    packageId: r.review.packageId,
    packageTitle: r.packageTitle,
    packageSlug: r.packageSlug,
    destinationName: r.destinationName,
    authorName: r.review.authorName,
    authorLocation: r.review.authorLocation,
    authorAvatarUrl: r.review.authorAvatarUrl,
    rating: r.review.rating,
    comment: r.review.comment,
    title: r.review.title,
    tripType: r.review.tripType,
    verifiedBooking: r.review.verifiedBooking,
    createdAt: r.review.createdAt.toISOString(),
  }))
}

export interface ListAdminReviewsOptions {
  q?: string | undefined
  destinationId?: string | undefined
  packageId?: string | undefined
  rating?: number | undefined
  status?: ReviewStatus | undefined
  page?: number | undefined
  limit?: number | undefined
}

export const listAdminReviews = async (options: ListAdminReviewsOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [isNull(reviews.deletedAt)]

  if (options.destinationId) {
    conditions.push(eq(tourPackages.destinationId, options.destinationId))
  }

  if (options.packageId) {
    conditions.push(eq(reviews.packageId, options.packageId))
  }

  if (options.rating && options.rating >= 1 && options.rating <= 5) {
    conditions.push(eq(reviews.rating, options.rating))
  }

  if (options.status) {
    conditions.push(eq(reviews.status, options.status))
  }

  if (options.q && options.q.trim()) {
    const search = `%${options.q.trim()}%`
    const searchFilter = or(
      ilike(reviews.authorName, search),
      ilike(reviews.comment, search),
      ilike(reviews.title, search),
      ilike(tourPackages.title, search),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db
    .select({ total: count() })
    .from(reviews)
    .innerJoin(tourPackages, eq(reviews.packageId, tourPackages.id))
    .where(whereClause)

  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const facetRows = await db
    .select({
      status: reviews.status,
      count: count(),
    })
    .from(reviews)
    .innerJoin(tourPackages, eq(reviews.packageId, tourPackages.id))
    .where(
      and(
        isNull(reviews.deletedAt),
        options.packageId ? eq(reviews.packageId, options.packageId) : undefined,
        options.destinationId ? eq(tourPackages.destinationId, options.destinationId) : undefined,
      ),
    )
    .groupBy(reviews.status)

  const byStatus: Record<string, number> = {
    pending: 0,
    approved: 0,
    hidden: 0,
  }

  for (const r of facetRows) {
    byStatus[r.status] = Number(r.count)
  }

  const rows = await db
    .select({
      review: reviews,
      packageTitle: tourPackages.title,
      packageSlug: tourPackages.slug,
      destinationName: destinations.name,
    })
    .from(reviews)
    .innerJoin(tourPackages, eq(reviews.packageId, tourPackages.id))
    .leftJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .where(whereClause)
    .orderBy(desc(reviews.createdAt))
    .limit(limit)
    .offset(offset)

  const data = rows.map((r) => {
    const rev = r.review
    return {
      id: rev.id,
      packageId: rev.packageId,
      packageTitle: r.packageTitle,
      packageSlug: r.packageSlug,
      destinationName: r.destinationName,
      customerUserId: rev.customerUserId,
      enquiryId: rev.enquiryId,
      authorName: rev.authorName,
      authorLocation: rev.authorLocation,
      authorAvatarUrl: rev.authorAvatarUrl,
      tripType: rev.tripType,
      title: rev.title,
      comment: rev.comment,
      rating: rev.rating,
      status: rev.status,
      showOnPackage: rev.showOnPackage,
      showOnHome: rev.showOnHome,
      verifiedBooking: rev.verifiedBooking,
      adminReply: rev.adminReply,
      adminRepliedAt: rev.adminRepliedAt ? rev.adminRepliedAt.toISOString() : null,
      helpfulCount: rev.helpfulCount,
      createdBy: rev.createdBy,
      allowedTransitions: getAllowedReviewTransitions(rev.status),
      createdAt: rev.createdAt.toISOString(),
      updatedAt: rev.updatedAt.toISOString(),
    }
  })

  return {
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
    facets: {
      byStatus,
      total,
    },
  }
}

export const getAdminReviewById = async (id: string) => {
  const [row] = await db
    .select({
      review: reviews,
      packageTitle: tourPackages.title,
      packageSlug: tourPackages.slug,
      destinationName: destinations.name,
    })
    .from(reviews)
    .innerJoin(tourPackages, eq(reviews.packageId, tourPackages.id))
    .leftJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .where(and(eq(reviews.id, id), isNull(reviews.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Review not found')
  }

  const rev = row.review
  return {
    id: rev.id,
    packageId: rev.packageId,
    packageTitle: row.packageTitle,
    packageSlug: row.packageSlug,
    destinationName: row.destinationName,
    customerUserId: rev.customerUserId,
    enquiryId: rev.enquiryId,
    authorName: rev.authorName,
    authorLocation: rev.authorLocation,
    authorAvatarUrl: rev.authorAvatarUrl,
    tripType: rev.tripType,
    title: rev.title,
    comment: rev.comment,
    rating: rev.rating,
    status: rev.status,
    showOnPackage: rev.showOnPackage,
    showOnHome: rev.showOnHome,
    verifiedBooking: rev.verifiedBooking,
    adminReply: rev.adminReply,
    adminRepliedAt: rev.adminRepliedAt ? rev.adminRepliedAt.toISOString() : null,
    helpfulCount: rev.helpfulCount,
    createdBy: rev.createdBy,
    allowedTransitions: getAllowedReviewTransitions(rev.status),
    createdAt: rev.createdAt.toISOString(),
    updatedAt: rev.updatedAt.toISOString(),
  }
}

export interface AdminCreateReviewInput {
  packageId: string
  authorName: string
  authorLocation?: string | null | undefined
  rating: number
  comment: string
  title?: string | null | undefined
  tripType?: ReviewTripType | null | undefined
  status?: ReviewStatus | undefined
  showOnPackage?: boolean | undefined
  showOnHome?: boolean | undefined
  verifiedBooking?: boolean | undefined
}

export const createAdminReview = async (
  input: AdminCreateReviewInput,
  auditCtx?: AuditContext,
) => {
  validateReviewRating(input.rating)
  validateReviewComment(input.comment)

  const status = input.status || 'approved'
  const showOnPackage = input.showOnPackage ?? (status === 'approved')
  const showOnHome = input.showOnHome ?? false

  assertVisibilityRules(status, showOnPackage, showOnHome)

  const [pkg] = await db
    .select({ id: tourPackages.id })
    .from(tourPackages)
    .where(and(eq(tourPackages.id, input.packageId), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  const [created] = await db
    .insert(reviews)
    .values({
      packageId: input.packageId,
      authorName: input.authorName.trim(),
      authorLocation: input.authorLocation?.trim() || null,
      rating: input.rating,
      comment: input.comment.trim(),
      title: input.title?.trim() || null,
      tripType: input.tripType || null,
      status,
      showOnPackage,
      showOnHome,
      verifiedBooking: Boolean(input.verifiedBooking),
      createdBy: 'admin',
    })
    .returning()

  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create review')
  }

  if (status === 'approved') {
    await recomputePackageRatingAggregates(input.packageId)
  }

  await auditLog(db, {
    actorUserId: auditCtx?.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'review.admin_create',
    entityType: 'review',
    entityId: created.id,
    changes: {
      packageId: input.packageId,
      rating: input.rating,
      status,
    },
    ip: auditCtx?.ip ?? null,
    userAgent: auditCtx?.userAgent ?? null,
    requestId: auditCtx?.requestId ?? null,
  })

  return getAdminReviewById(created.id)
}

export interface UpdateAdminReviewStatusInput {
  status: ReviewStatus
  showOnPackage?: boolean | undefined
  showOnHome?: boolean | undefined
}

export const updateAdminReviewStatus = async (
  id: string,
  input: UpdateAdminReviewStatusInput,
  auditCtx?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(reviews)
    .where(and(eq(reviews.id, id), isNull(reviews.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Review not found')
  }

  const newStatus = input.status
  const isNewlyApproved = newStatus === 'approved' && existing.status !== 'approved'
  let showOnPackage = input.showOnPackage ?? (isNewlyApproved || existing.showOnPackage)
  let showOnHome = input.showOnHome !== undefined ? input.showOnHome : existing.showOnHome

  if (newStatus !== 'approved') {
    showOnPackage = false
    showOnHome = false
  }

  assertVisibilityRules(newStatus, showOnPackage, showOnHome)

  await db
    .update(reviews)
    .set({
      status: newStatus,
      showOnPackage,
      showOnHome,
      updatedAt: new Date(),
    })
    .where(eq(reviews.id, id))

  if (existing.status === 'approved' || newStatus === 'approved') {
    await recomputePackageRatingAggregates(existing.packageId)
  }

  await auditLog(db, {
    actorUserId: auditCtx?.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'review.update_status',
    entityType: 'review',
    entityId: id,
    changes: {
      fromStatus: existing.status,
      toStatus: newStatus,
      showOnPackage,
      showOnHome,
    },
    ip: auditCtx?.ip ?? null,
    userAgent: auditCtx?.userAgent ?? null,
    requestId: auditCtx?.requestId ?? null,
  })

  return getAdminReviewById(id)
}

export const replyAdminReview = async (
  id: string,
  reply: string,
  auditCtx?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(reviews)
    .where(and(eq(reviews.id, id), isNull(reviews.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Review not found')
  }

  const trimmed = reply ? reply.trim() : null

  await db
    .update(reviews)
    .set({
      adminReply: trimmed,
      adminRepliedAt: trimmed ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(reviews.id, id))

  await auditLog(db, {
    actorUserId: auditCtx?.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'review.reply',
    entityType: 'review',
    entityId: id,
    changes: {
      hasReply: Boolean(trimmed),
    },
    ip: auditCtx?.ip ?? null,
    userAgent: auditCtx?.userAgent ?? null,
    requestId: auditCtx?.requestId ?? null,
  })

  return getAdminReviewById(id)
}

export const deleteAdminReview = async (id: string, auditCtx?: AuditContext) => {
  const [existing] = await db
    .select()
    .from(reviews)
    .where(and(eq(reviews.id, id), isNull(reviews.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Review not found')
  }

  await db
    .update(reviews)
    .set({
      deletedAt: new Date(),
      showOnPackage: false,
      showOnHome: false,
      updatedAt: new Date(),
    })
    .where(eq(reviews.id, id))

  if (existing.status === 'approved') {
    await recomputePackageRatingAggregates(existing.packageId)
  }

  await auditLog(db, {
    actorUserId: auditCtx?.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'review.delete',
    entityType: 'review',
    entityId: id,
    ip: auditCtx?.ip ?? null,
    userAgent: auditCtx?.userAgent ?? null,
    requestId: auditCtx?.requestId ?? null,
  })

  return { success: true }
}
