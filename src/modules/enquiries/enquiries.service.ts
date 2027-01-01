import {
  aliasedTable,
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  couponPackages,
  couponRedemptions,
  coupons,
  customerProfiles,
  destinations,
  enquiries,
  enquiryPayments,
  enquiryStatusHistory,
  loyaltyLedger,
  mediaAssets,
  systemSettings,
  tourPackages,
  vendors,
  type Enquiry,
  type EnquiryStatus,
  type InsertEnquiry,
  type PaymentMethod,
} from '@/db/schema'
import { resolveMediaUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { evaluateCouponDiscount } from '@/modules/coupons/coupon.policy'
import { resolveLoyaltyConfig } from '@/modules/loyalty/loyalty.policy'
import { recordLoyaltyTransaction } from '@/modules/loyalty/loyalty.service'
import { enqueueEmail } from '@/modules/notifications/email-outbox.service'
import { notify } from '@/modules/notifications/notifications.service'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import { requireRow } from '@/shared/rows'
import { getCustomerPayments } from '@/modules/payments/payments.service'
import { assertFinalPriceCoversReceived } from '@/modules/payments/payments.policy'
import { refreshPaymentCache } from '@/modules/payments/payments.repository'
import { customerOwnedBooking, lockEnquiryForUpdate } from './enquiries.repository'
import {
  closeLeadOffersOnStatusChange,
  offerCompletedLeadToVendors,
  releaseLeadOnEnquiryDelete,
} from './lead-offers.service'
import { listEnquiryVendorOffers, openOfferCountSql } from './lead-offers.repository'
import type { AdminEnquiriesFilter } from './enquiries.schemas'
import { signEnquiryFollowUpToken, verifyEnquiryFollowUpToken } from './enquiry-follow-up-token'
import {
  assertFollowUpOpen,
  assertFollowUpTokenMatches,
  buildFollowUpUpdates,
  completesBookingForm,
  type EnquiryFollowUpChanges,
} from './enquiry-follow-up.policy'
import { formatEnquiryReference } from '@/shared/ids'
import { findLiveOffer, type LiveOfferSnapshot } from '@/modules/content/offers/offers.service'
import {
  assertPricingAllowed,
  assertReturnNotBeforeTravel,
  assertValidTravellerSplit,
  type EnquiryDurationPreference,
  type EnquiryItineraryStyle,
  type EnquiryTravelMode,
  assertValidTransition,
  calculateAdminQuote,
  isClosedEnquiryStatus,
  recalculateEstimateForTravellers,
  calculateCustomerEstimate,
  customerBookingStatusLabel,
  getAllowedTransitions,
  resolveStatusSideEffects,
  type AdminQuoteInput,
} from './enquiry.policy'

export interface AuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
}

export interface CreateEnquiryInput {
  packageSlug: string
  travellers: number
  travelDate?: string | null | undefined
  customerName: string
  customerEmail?: string | null | undefined
  phoneCountryCode?: string | undefined
  phone: string
  message?: string | null | undefined
  pagePath?: string | null | undefined
  couponCode?: string | null | undefined
  offerId?: string | null | undefined
  redeemLoyaltyPoints?: boolean | undefined
  customerUserId?: string | null | undefined
  customerEmailVerified?: boolean | undefined
  ipHash?: string | null | undefined
}

const resolveLeadOffer = (tx: DbTransaction, offerId: string | null | undefined) =>
  offerId ? findLiveOffer(tx, offerId) : Promise.resolve(null)

const leadOfferColumns = (offer: LiveOfferSnapshot | null) => ({
  offerId: offer?.id ?? null,
  offerTitleSnapshot: offer?.title ?? null,
  offerBadgeSnapshot: offer?.badgeLabel ?? null,
})

const toLeadOffer = (enquiry: { offerId: string | null; offerTitleSnapshot: string | null; offerBadgeSnapshot: string | null }) =>
  enquiry.offerTitleSnapshot
    ? { id: enquiry.offerId, title: enquiry.offerTitleSnapshot, badgeLabel: enquiry.offerBadgeSnapshot }
    : null

export const createPublicEnquiry = async (
  input: CreateEnquiryInput,
  auditContext?: AuditContext,
) => {
  return await db.transaction(async (tx) => {
    const [pkg] = await tx
      .select()
      .from(tourPackages)
      .where(and(eq(tourPackages.slug, input.packageSlug), isNull(tourPackages.deletedAt)))
      .limit(1)

    if (!pkg || pkg.status !== 'published') {
      throw new AppError('NOT_FOUND', 'Tour package not found or currently unavailable')
    }

    const travellers = Math.max(1, Math.min(50, input.travellers))
    const unitPricePaise = Number(pkg.pricePaise)
    const estimatePaise = unitPricePaise * travellers

    let couponDiscountPaise = 0
    let validatedCouponId: string | null = null

    if (input.couponCode && input.couponCode.trim().length > 0) {
      const code = input.couponCode.trim().toUpperCase()
      const [coupon] = await tx
        .select()
        .from(coupons)
        .where(and(eq(coupons.code, code), isNull(coupons.deletedAt)))
        .limit(1)
        .for('update')

      if (!coupon) {
        throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
      }

      let allowedPackageIds: string[] = []
      if (coupon.appliesTo === 'selected_packages') {
        const links = await tx
          .select({ packageId: couponPackages.packageId })
          .from(couponPackages)
          .where(eq(couponPackages.couponId, coupon.id))
        allowedPackageIds = links.map((l) => l.packageId)
      }

      let userRedemptionsCount = 0
      if (coupon.perUserLimit !== null && input.customerUserId) {
        const [cRes] = await tx
          .select({ total: count() })
          .from(couponRedemptions)
          .where(
            and(
              eq(couponRedemptions.couponId, coupon.id),
              eq(couponRedemptions.customerUserId, input.customerUserId),
              ne(couponRedemptions.status, 'released'),
            ),
          )
        userRedemptionsCount = Number(cRes?.total ?? 0)
      }

      const couponEval = evaluateCouponDiscount(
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

      if (couponEval.valid) {
        couponDiscountPaise = couponEval.discountPaise
        validatedCouponId = coupon.id
      }
    }

    const [settingsRow] = await tx
      .select({
        loyaltyConfig: systemSettings.loyaltyConfig,
        contactEmail: systemSettings.contactEmail,
        emailNotifications: systemSettings.emailNotifications,
      })
      .from(systemSettings)
      .where(eq(systemSettings.id, 1))
      .limit(1)

    const loyaltyConfig = resolveLoyaltyConfig(settingsRow?.loyaltyConfig)

    if (input.redeemLoyaltyPoints && input.customerUserId && !input.customerEmailVerified) {
      throw new AppError('FORBIDDEN', 'Verify your email address to redeem loyalty points')
    }

    let loyaltyPointsToRedeem = 0

    if (input.customerUserId) {
      const [cProfile] = await tx
        .select()
        .from(customerProfiles)
        .where(
          and(
            eq(customerProfiles.userId, input.customerUserId),
            isNull(customerProfiles.deletedAt),
          ),
        )
        .limit(1)
        .for('update')

      if (input.redeemLoyaltyPoints && cProfile) {
        loyaltyPointsToRedeem = cProfile.loyaltyPointsBalance
      }
    }

    const estimateResult = calculateCustomerEstimate({
      unitPricePaise,
      travellers,
      couponDiscountPaise,
      loyaltyPointsToRedeem,
      pointValuePaise: loyaltyConfig.pointValuePaise,
      redeemMaxPercentOfOrder: loyaltyConfig.redeemMaxPercentOfOrder,
    })

    const offer = await resolveLeadOffer(tx, input.offerId)

    const seqResult = (await tx.execute(
      sql`SELECT nextval('enquiry_reference_seq') as seq`,
    )) as unknown as { rows: { seq: string }[] }
    const nextSeq = Number(seqResult.rows[0]?.seq ?? 1)
    const reference = formatEnquiryReference(new Date(), nextSeq)

    const [created] = await tx
      .insert(enquiries)
      .values({
        reference,
        source: 'package_booking',
        packageId: pkg.id,
        packageTitleSnapshot: pkg.title,
        destinationId: pkg.destinationId,
        customerUserId: input.customerUserId ?? null,
        customerName: input.customerName.trim(),
        customerEmail: input.customerEmail ? input.customerEmail.trim().toLowerCase() : null,
        phoneCountryCode: input.phoneCountryCode || '+91',
        phone: input.phone.trim(),
        travelDate: input.travelDate || null,
        travellers,
        message: input.message ? input.message.trim() : null,
        pagePath: input.pagePath || null,
        ...leadOfferColumns(offer),
        status: 'new',
        unitPricePaise,
        estimatePaise: estimateResult.estimatePaise,
        couponDiscountPaise: estimateResult.couponDiscountPaise,
        loyaltyPointsReserved: estimateResult.loyaltyPointsReserved,
        loyaltyDiscountPaise: estimateResult.loyaltyDiscountPaise,
        finalPricePaise: estimateResult.finalEstimatePaise,
        inclusionsSnapshot: pkg.inclusions || [],
        ipHash: input.ipHash || null,
      })
      .returning()

    if (!created) {
      throw new AppError('INTERNAL', 'Failed to create enquiry')
    }

    if (validatedCouponId && estimateResult.couponDiscountPaise > 0) {
      await tx.insert(couponRedemptions).values({
        couponId: validatedCouponId,
        enquiryId: created.id,
        customerUserId: input.customerUserId ?? null,
        discountPaise: estimateResult.couponDiscountPaise,
        status: 'reserved',
      })
      await tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1`, updatedAt: new Date() })
        .where(eq(coupons.id, validatedCouponId))
    }

    if (input.customerUserId && estimateResult.loyaltyPointsReserved > 0) {
      await recordLoyaltyTransaction(tx, {
        customerUserId: input.customerUserId,
        enquiryId: created.id,
        entryType: 'reserve',
        points: -estimateResult.loyaltyPointsReserved,
        note: `Points hold reserved for enquiry ${reference}`,
        createdByUserId: input.customerUserId,
      })
    }

    await tx.insert(enquiryStatusHistory).values({
      enquiryId: created.id,
      fromStatus: null,
      toStatus: 'new',
      actorType: input.customerUserId ? 'customer' : 'system',
      actorUserId: input.customerUserId ?? null,
      note: 'Initial booking enquiry submitted by customer',
    })

    await notify(tx, {
      type: 'booking',
      title: `New Booking Enquiry: ${reference}`,
      body: `${created.customerName} submitted an enquiry for ${pkg.title} (${travellers} travelers).`,
      entityType: 'enquiry',
      entityId: created.id,
      targetTab: 'booking-enquiries',
    })

    if (created.customerEmail) {
      await enqueueEmail(tx, {
        template: 'enquiry_received_customer',
        toEmail: created.customerEmail,
        payload: {
          enquiryReference: reference,
          customerName: created.customerName,
          packageName: pkg.title,
          travellers,
          travelDate: created.travelDate,
        },
      })
    }

    if (settingsRow?.emailNotifications && settingsRow.contactEmail) {
      await enqueueEmail(tx, {
        template: 'enquiry_received_admin',
        toEmail: settingsRow.contactEmail,
        payload: {
          enquiryReference: reference,
          customerName: created.customerName,
          customerEmail: created.customerEmail,
          customerPhone: `${created.phoneCountryCode} ${created.phone}`,
          packageName: pkg.title,
        },
      })
    }

    await auditLog(tx, {
      actorUserId: input.customerUserId ?? null,
      actorType: 'customer',
      action: 'enquiry.create',
      entityType: 'enquiry',
      entityId: created.id,
      changes: { reference, source: 'package_booking', packageId: pkg.id },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })

    return {
      id: created.id,
      reference: created.reference,
      status: created.status,
      unitPricePaise: created.unitPricePaise,
      estimatePaise: created.estimatePaise,
      couponDiscountPaise: created.couponDiscountPaise,
      loyaltyPointsReserved: created.loyaltyPointsReserved,
      loyaltyDiscountPaise: created.loyaltyDiscountPaise,
      finalPricePaise: created.finalPricePaise,
      message: `Enquiry ${created.reference} received. Our travel expert will call you shortly.`,
      followUpToken: await signEnquiryFollowUpToken(created.id),
    }
  })
}

export interface UpdatePublicEnquiryInput extends EnquiryFollowUpChanges {
  followUpToken: string
  customerUserId?: string | null | undefined
}

export const updatePublicEnquiry = async (
  reference: string,
  input: UpdatePublicEnquiryInput,
  auditContext?: AuditContext,
) => {
  const { followUpToken, customerUserId, ...changes } = input
  const tokenEnquiryId = await verifyEnquiryFollowUpToken(followUpToken)

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(enquiries)
      .where(and(eq(enquiries.reference, reference), isNull(enquiries.deletedAt)))
      .limit(1)
      .for('update')

    if (!existing) {
      throw new AppError('NOT_FOUND', 'Enquiry not found')
    }

    assertFollowUpTokenMatches(tokenEnquiryId, existing.id)
    assertFollowUpOpen(existing.status)

    const updates = buildFollowUpUpdates(existing, changes)
    const [updated] = await tx
      .update(enquiries)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(enquiries.id, existing.id))
      .returning()
    if (updates.finalPricePaise !== undefined) {
      await refreshPaymentCache(tx, existing.id, updates.finalPricePaise)
    }
    if (completesBookingForm(changes)) {
      await offerCompletedLeadToVendors(tx, requireRow(updated, 'Failed to update enquiry'))
    }

    await auditLog(tx, {
      actorUserId: customerUserId ?? null,
      actorType: customerUserId ? 'customer' : 'system',
      action: 'enquiry.follow_up_update',
      entityType: 'enquiry',
      entityId: existing.id,
      changes: { fields: Object.keys(updates) },
      ...auditContextFields(auditContext),
    })

    return { reference: existing.reference }
  })
}

export interface CreateCallbackRequestInput {
  customerName: string
  customerEmail?: string | null | undefined
  phoneCountryCode?: string | undefined
  phone: string
  pagePath?: string | null | undefined
  packageSlug?: string | null | undefined
  message?: string | null | undefined
  travelDate?: string | null | undefined
  travellers?: number | undefined
  adults?: number | null | undefined
  children?: number | null | undefined
  offerId?: string | null | undefined
  customerUserId?: string | null | undefined
  ipHash?: string | null | undefined
}

export const createCallbackRequest = async (
  input: CreateCallbackRequestInput,
  auditContext?: AuditContext,
) => {
  const callbackTravellers = input.travellers ?? 1
  assertValidTravellerSplit({
    travellers: callbackTravellers,
    adults: input.adults ?? null,
    children: input.children ?? null,
  })
  return await db.transaction(async (tx) => {
    let packageId: string | null = null
    let packageTitle: string | null = null
    let destinationId: string | null = null

    if (input.packageSlug && input.packageSlug.trim().length > 0) {
      const [pkg] = await tx
        .select({
          id: tourPackages.id,
          title: tourPackages.title,
          destinationId: tourPackages.destinationId,
        })
        .from(tourPackages)
        .where(and(eq(tourPackages.slug, input.packageSlug.trim()), isNull(tourPackages.deletedAt)))
        .limit(1)

      if (pkg) {
        packageId = pkg.id
        packageTitle = pkg.title
        destinationId = pkg.destinationId
      }
    }

    const offer = await resolveLeadOffer(tx, input.offerId)

    const seqResult = (await tx.execute(
      sql`SELECT nextval('enquiry_reference_seq') as seq`,
    )) as unknown as { rows: { seq: string }[] }
    const nextSeq = Number(seqResult.rows[0]?.seq ?? 1)
    const reference = formatEnquiryReference(new Date(), nextSeq)

    const [created] = await tx
      .insert(enquiries)
      .values({
        reference,
        source: 'callback_request',
        packageId,
        packageTitleSnapshot: packageTitle,
        destinationId,
        customerUserId: input.customerUserId ?? null,
        customerName: input.customerName.trim(),
        customerEmail: input.customerEmail ?? null,
        phoneCountryCode: input.phoneCountryCode || '+91',
        phone: input.phone.trim(),
        pagePath: input.pagePath || null,
        ...leadOfferColumns(offer),
        message: input.message ? input.message.trim() : null,
        travelDate: input.travelDate ?? null,
        travellers: callbackTravellers,
        adults: input.adults ?? null,
        children: input.children ?? null,
        status: 'new',
        ipHash: input.ipHash || null,
      })
      .returning()

    if (!created) {
      throw new AppError('INTERNAL', 'Failed to create callback request')
    }

    await tx.insert(enquiryStatusHistory).values({
      enquiryId: created.id,
      fromStatus: null,
      toStatus: 'new',
      actorType: input.customerUserId ? 'customer' : 'system',
      actorUserId: input.customerUserId ?? null,
      note: 'Instant callback requested by website visitor',
    })

    await notify(tx, {
      type: 'booking',
      title: `Callback Requested: ${reference}`,
      body: `${created.customerName} (${created.phoneCountryCode} ${created.phone}) requested a call back.`,
      entityType: 'enquiry',
      entityId: created.id,
      targetTab: 'booking-enquiries',
    })

    const [settingsRow] = await tx
      .select({
        contactEmail: systemSettings.contactEmail,
        emailNotifications: systemSettings.emailNotifications,
      })
      .from(systemSettings)
      .where(eq(systemSettings.id, 1))
      .limit(1)

    if (settingsRow?.emailNotifications && settingsRow.contactEmail) {
      await enqueueEmail(tx, {
        template: 'enquiry_received_admin',
        toEmail: settingsRow.contactEmail,
        payload: {
          enquiryReference: reference,
          customerName: created.customerName,
          customerEmail: created.customerEmail,
          customerPhone: `${created.phoneCountryCode} ${created.phone}`,
          packageName: packageTitle || 'General Callback',
        },
      })
    }

    await auditLog(tx, {
      actorUserId: input.customerUserId ?? null,
      actorType: 'customer',
      action: 'enquiry.callback_request',
      entityType: 'enquiry',
      entityId: created.id,
      changes: { reference, source: 'callback_request' },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })

    return {
      id: created.id,
      reference: created.reference,
      message: 'Callback request received. A travel advisor will call you shortly.',
    }
  })
}

const bookingCoverMedia = aliasedTable(mediaAssets, 'booking_cover_media')

const pointsEarnedSql = sql<number>`coalesce((
  select sum(${loyaltyLedger.points}) from ${loyaltyLedger}
  where ${loyaltyLedger.enquiryId} = ${enquiries.id} and ${loyaltyLedger.entryType} = 'earn'
), 0)::int`

const couponCodeSql = sql<string | null>`(
  select ${coupons.code} from ${couponRedemptions}
  inner join ${coupons} on ${coupons.id} = ${couponRedemptions.couponId}
  where ${couponRedemptions.enquiryId} = ${enquiries.id}
  limit 1
)`

const paymentMethodsSql = sql<PaymentMethod[]>`coalesce((
  select array_agg(distinct ${enquiryPayments.method}::text) from ${enquiryPayments}
  where ${enquiryPayments.enquiryId} = ${enquiries.id}
    and ${enquiryPayments.kind} = 'payment'
    and ${enquiryPayments.status} = 'confirmed'
), '{}'::text[])`

const customerBookingQuery = () =>
  db
    .select({
      enquiry: enquiries,
      destinationName: destinations.name,
      packageDays: tourPackages.days,
      packageNights: tourPackages.nights,
      coverObjectKey: bookingCoverMedia.objectKey,
      coverExternalUrl: bookingCoverMedia.externalUrl,
      pointsEarned: pointsEarnedSql,
      couponCode: couponCodeSql,
      paymentMethods: paymentMethodsSql,
    })
    .from(enquiries)
    .leftJoin(destinations, eq(enquiries.destinationId, destinations.id))
    .leftJoin(tourPackages, eq(enquiries.packageId, tourPackages.id))
    .leftJoin(bookingCoverMedia, eq(tourPackages.coverMediaId, bookingCoverMedia.id))

type CustomerBookingRow = Awaited<ReturnType<typeof customerBookingQuery>>[number]

const toCustomerBooking = (row: CustomerBookingRow) => {
  const e = row.enquiry
  return {
    id: e.id,
    bookingId: e.reference,
    reference: e.reference,
    packageTitle: e.packageTitleSnapshot || 'Custom Package',
    destination: row.destinationName || 'India Tour',
    duration: row.packageDays ? `${row.packageDays} Days` : 'Custom Days',
    dates: e.travelDate || 'Flexible Dates',
    travelDate: e.travelDate,
    packageDays: row.packageDays,
    packageNights: row.packageNights,
    travellerCount: e.travellers,
    adults: e.adults,
    children: e.children,
    infants: e.infants,
    seniors: e.seniors,
    status: customerBookingStatusLabel(e.status, e.vendorLeadStatus),
    rawStatus: e.status,
    amount: (e.finalPricePaise ?? e.estimatePaise ?? 0) / 100,
    finalPricePaise: e.finalPricePaise,
    estimatePaise: e.estimatePaise,
    pointsEarned: row.pointsEarned,
    image: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl) ?? '',
    travellers: `${e.travellers} Travelers`,
    hotelCategory: e.hotelCategory || undefined,
    mealPlan: e.mealPlan || undefined,
    pickupPoint: e.pickupPoint || undefined,
    inclusions: e.inclusionsSnapshot || undefined,
    paymentStatus: e.paymentStatus,
    paymentMethods: row.paymentMethods,
    appliedCoupon:
      e.couponDiscountPaise > 0 && row.couponCode
        ? { code: row.couponCode, discountAmount: e.couponDiscountPaise / 100 }
        : undefined,
    loyaltyRedeemed:
      e.loyaltyPointsReserved > 0
        ? { points: e.loyaltyPointsReserved, discountAmount: e.loyaltyDiscountPaise / 100 }
        : undefined,
    createdAt: e.createdAt.toISOString(),
  }
}

export const linkGuestEnquiries = async (customerUserId: string, verifiedEmail: string | null) => {
  if (!verifiedEmail) return
  await db
    .update(enquiries)
    .set({ customerUserId, updatedAt: new Date() })
    .where(
      and(
        isNull(enquiries.customerUserId),
        isNull(enquiries.deletedAt),
        sql`lower(${enquiries.customerEmail}) = ${verifiedEmail.trim().toLowerCase()}`,
      ),
    )
}

export const listCustomerBookings = async (
  customerUserId: string,
  verifiedEmail: string | null,
  options: { page: number; limit: number },
) => {
  await linkGuestEnquiries(customerUserId, verifiedEmail)

  const { page, limit } = options
  const whereClause = and(eq(enquiries.customerUserId, customerUserId), isNull(enquiries.deletedAt))

  const [totalRes] = await db.select({ total: count() }).from(enquiries).where(whereClause)
  const total = Number(totalRes?.total ?? 0)

  const rows = await customerBookingQuery()
    .where(whereClause)
    .orderBy(desc(enquiries.createdAt))
    .limit(limit)
    .offset((page - 1) * limit)

  return {
    data: rows.map(toCustomerBooking),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  }
}

export const getCustomerBookingDetail = async (
  reference: string,
  customerUserId: string,
  verifiedEmail: string | null,
) => {
  await linkGuestEnquiries(customerUserId, verifiedEmail)

  const [row] = await customerBookingQuery().where(customerOwnedBooking(reference, customerUserId)).limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }

  return { ...toCustomerBooking(row), payments: await getCustomerPayments(row.enquiry.id) }
}

export interface ListAdminEnquiriesOptions extends AdminEnquiriesFilter {
  page?: number | undefined
  limit?: number | undefined
}

export const listAdminEnquiries = async (options: ListAdminEnquiriesOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = [isNull(enquiries.deletedAt)]

  if (options.status && options.status !== 'all') {
    conditions.push(eq(enquiries.status, options.status))
  }

  if (options.source && options.source !== 'all') {
    conditions.push(eq(enquiries.source, options.source))
  }

  if (options.destinationId) {
    conditions.push(eq(enquiries.destinationId, options.destinationId))
  }

  if (options.vendorId) {
    conditions.push(eq(enquiries.assignedVendorId, options.vendorId))
  }

  if (options.from) {
    const fromDate = new Date(options.from)
    if (!isNaN(fromDate.getTime())) {
      conditions.push(gte(enquiries.createdAt, fromDate))
    }
  }

  if (options.to) {
    const toDate = new Date(options.to)
    if (!isNaN(toDate.getTime())) {
      conditions.push(lte(enquiries.createdAt, toDate))
    }
  }

  if (options.q && options.q.trim().length > 0) {
    const term = `%${options.q.trim()}%`
    const searchFilter = or(
      ilike(enquiries.reference, term),
      ilike(enquiries.customerName, term),
      ilike(enquiries.customerEmail, term),
      ilike(enquiries.phone, term),
      ilike(enquiries.packageTitleSnapshot, term),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalRes] = await db.select({ total: count() }).from(enquiries).where(whereClause)
  const total = Number(totalRes?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const rows = await db
    .select({
      enquiry: enquiries,
      destinationName: destinations.name,
      packageTitle: tourPackages.title,
      assignedVendorName: vendors.businessName,
      openOfferCount: openOfferCountSql,
    })
    .from(enquiries)
    .leftJoin(destinations, eq(enquiries.destinationId, destinations.id))
    .leftJoin(tourPackages, eq(enquiries.packageId, tourPackages.id))
    .leftJoin(vendors, eq(enquiries.assignedVendorId, vendors.id))
    .where(whereClause)
    .orderBy(desc(enquiries.createdAt))
    .limit(limit)
    .offset(offset)

  const facetsRes = await db
    .select({
      status: enquiries.status,
      count: count(),
    })
    .from(enquiries)
    .where(isNull(enquiries.deletedAt))
    .groupBy(enquiries.status)

  const byStatus: Record<string, number> = {
    new: 0,
    pending: 0,
    in_progress: 0,
    confirmed: 0,
    completed: 0,
    cancelled: 0,
  }

  let facetTotal = 0
  for (const f of facetsRes) {
    byStatus[f.status] = Number(f.count)
    facetTotal += Number(f.count)
  }

  const data = rows.map((r) => {
    const e = r.enquiry
    return {
      id: e.id,
      reference: e.reference,
      source: e.source,
      packageId: e.packageId,
      packageTitle: e.packageTitleSnapshot || r.packageTitle || null,
      destinationId: e.destinationId,
      destinationName: r.destinationName || null,
      customerUserId: e.customerUserId,
      customerName: e.customerName,
      customerEmail: e.customerEmail,
      phoneCountryCode: e.phoneCountryCode,
      phone: e.phone,
      travelDate: e.travelDate,
      travellers: e.travellers,
      status: e.status,
      paymentStatus: e.paymentStatus,
      unitPricePaise: e.unitPricePaise,
      estimatePaise: e.estimatePaise,
      couponDiscountPaise: e.couponDiscountPaise,
      loyaltyPointsReserved: e.loyaltyPointsReserved,
      loyaltyDiscountPaise: e.loyaltyDiscountPaise,
      baseCostPaise: e.baseCostPaise,
      markupPercent: e.markupPercent ? Number(e.markupPercent) : null,
      taxPercent: e.taxPercent ? Number(e.taxPercent) : null,
      discountPaise: e.discountPaise,
      finalPricePaise: e.finalPricePaise,
      vendorPayoutPaise: e.vendorPayoutPaise,
      agencyMarginPaise: e.agencyMarginPaise,
      amountPaidPaise: e.amountPaidPaise,
      hotelCategory: e.hotelCategory,
      mealPlan: e.mealPlan,
      pickupPoint: e.pickupPoint,
      assignedVendorId: e.assignedVendorId,
      assignedVendorName: r.assignedVendorName,
      vendorLeadStatus: e.vendorLeadStatus,
      openOfferCount: r.openOfferCount,
      offer: toLeadOffer(e),
      confirmedAt: e.confirmedAt ? e.confirmedAt.toISOString() : null,
      completedAt: e.completedAt ? e.completedAt.toISOString() : null,
      cancelledAt: e.cancelledAt ? e.cancelledAt.toISOString() : null,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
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
      total: facetTotal,
    },
  }
}

export const getAdminEnquiryById = async (id: string) => {
  const [row] = await db
    .select({
      enquiry: enquiries,
      destinationName: destinations.name,
      packageTitle: tourPackages.title,
      assignedVendorName: vendors.businessName,
    })
    .from(enquiries)
    .leftJoin(destinations, eq(enquiries.destinationId, destinations.id))
    .leftJoin(tourPackages, eq(enquiries.packageId, tourPackages.id))
    .leftJoin(vendors, eq(enquiries.assignedVendorId, vendors.id))
    .where(and(eq(enquiries.id, id), isNull(enquiries.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'Enquiry not found')
  }

  const e = row.enquiry
  const [history, vendorOffers] = await Promise.all([
    db
      .select()
      .from(enquiryStatusHistory)
      .where(eq(enquiryStatusHistory.enquiryId, id))
      .orderBy(desc(enquiryStatusHistory.createdAt)),
    listEnquiryVendorOffers(id),
  ])

  let couponRedemptionRow = null
  const [redemption] = await db
    .select({
      code: coupons.code,
      discountPaise: couponRedemptions.discountPaise,
      status: couponRedemptions.status,
    })
    .from(couponRedemptions)
    .innerJoin(coupons, eq(couponRedemptions.couponId, coupons.id))
    .where(eq(couponRedemptions.enquiryId, id))
    .limit(1)

  if (redemption) {
    couponRedemptionRow = redemption
  }

  return {
    id: e.id,
    reference: e.reference,
    source: e.source,
    packageId: e.packageId,
    packageTitle: e.packageTitleSnapshot || row.packageTitle || null,
    destinationId: e.destinationId,
    destinationName: row.destinationName || null,
    customerUserId: e.customerUserId,
    customerName: e.customerName,
    customerEmail: e.customerEmail,
    phoneCountryCode: e.phoneCountryCode,
    phone: e.phone,
    travelDate: e.travelDate,
    travellers: e.travellers,
    message: e.message,
    pagePath: e.pagePath,
    status: e.status,
    paymentStatus: e.paymentStatus,
    unitPricePaise: e.unitPricePaise,
    estimatePaise: e.estimatePaise,
    couponDiscountPaise: e.couponDiscountPaise,
    loyaltyPointsReserved: e.loyaltyPointsReserved,
    loyaltyDiscountPaise: e.loyaltyDiscountPaise,
    baseCostPaise: e.baseCostPaise,
    markupPercent: e.markupPercent ? Number(e.markupPercent) : null,
    taxPercent: e.taxPercent ? Number(e.taxPercent) : null,
    discountPaise: e.discountPaise,
    finalPricePaise: e.finalPricePaise,
    vendorPayoutPaise: e.vendorPayoutPaise,
    agencyMarginPaise: e.agencyMarginPaise,
    amountPaidPaise: e.amountPaidPaise,
    vendorCollectionAllowed: e.vendorCollectionAllowed,
    hotelCategory: e.hotelCategory,
    mealPlan: e.mealPlan,
    pickupPoint: e.pickupPoint,
    inclusionsSnapshot: e.inclusionsSnapshot,
    assignedVendorId: e.assignedVendorId,
    assignedVendorName: row.assignedVendorName,
    vendorLeadStatus: e.vendorLeadStatus,
    openOfferCount: vendorOffers.filter((offer) => offer.status === 'open').length,
    offer: toLeadOffer(e),
    vendorOffers,
    adults: e.adults,
    children: e.children,
    infants: e.infants,
    seniors: e.seniors,
    durationPreference: e.durationPreference,
    travelMode: e.travelMode,
    itineraryStyle: e.itineraryStyle,
    returnDate: e.returnDate,
    originCity: e.originCity,
    budgetPaise: e.budgetPaise,
    vendorAssignedAt: e.vendorAssignedAt ? e.vendorAssignedAt.toISOString() : null,
    vendorRespondedAt: e.vendorRespondedAt ? e.vendorRespondedAt.toISOString() : null,
    vendorResponseNote: e.vendorResponseNote,
    tripStartedAt: e.tripStartedAt ? e.tripStartedAt.toISOString() : null,
    vendorCoordinatorName: e.vendorCoordinatorName,
    vendorCoordinatorPhone: e.vendorCoordinatorPhone,
    adminNotes: e.adminNotes,
    cancelReason: e.cancelReason,
    confirmedAt: e.confirmedAt ? e.confirmedAt.toISOString() : null,
    completedAt: e.completedAt ? e.completedAt.toISOString() : null,
    cancelledAt: e.cancelledAt ? e.cancelledAt.toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    allowedTransitions: getAllowedTransitions(e.status),
    couponRedemption: couponRedemptionRow,
    statusHistory: history.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      actorType: h.actorType,
      actorUserId: h.actorUserId,
      note: h.note,
      createdAt: h.createdAt.toISOString(),
    })),
  }
}

const releaseCustomerHolds = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  actorUserId: string,
  note: string,
) => {
  const now = new Date()
  const releasedRedemptions = await tx
    .update(couponRedemptions)
    .set({ status: 'released', updatedAt: now })
    .where(and(eq(couponRedemptions.enquiryId, enquiry.id), ne(couponRedemptions.status, 'released')))
    .returning({ couponId: couponRedemptions.couponId })

  for (const redemption of releasedRedemptions) {
    await tx
      .update(coupons)
      .set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)`, updatedAt: now })
      .where(eq(coupons.id, redemption.couponId))
  }

  if (enquiry.customerUserId && enquiry.loyaltyPointsReserved > 0) {
    await recordLoyaltyTransaction(tx, {
      customerUserId: enquiry.customerUserId,
      enquiryId: enquiry.id,
      entryType: 'release',
      points: enquiry.loyaltyPointsReserved,
      note,
      createdByUserId: actorUserId,
    })
  }
}

export type EnquiryActor =
  | { type: 'super_admin'; userId: string }
  | { type: 'vendor_member'; userId: string }

export interface EnquiryStatusTransitionInput {
  status: EnquiryStatus
  note?: string | null | undefined
  cancelReason?: string | null | undefined
}

export interface EnquiryStatusTransitionOptions {
  auditContext?: AuditContext | undefined
  extraUpdates?: Partial<InsertEnquiry> | undefined
}

const historyActorTypeFor = (actor: EnquiryActor) => (actor.type === 'vendor_member' ? 'vendor' : 'super_admin')

const auditContextFields = (auditContext: AuditContext | undefined) => ({
  ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
  ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
  ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
})

const isVendorBooking = (enquiry: Enquiry): enquiry is Enquiry & { assignedVendorId: string } =>
  enquiry.assignedVendorId !== null && enquiry.vendorLeadStatus === 'accepted'

const notifyVendorOfBookingChange = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  change: { title: string; message: string },
) => {
  if (!isVendorBooking(enquiry)) return
  await notifyVendor(tx, {
    vendorId: enquiry.assignedVendorId,
    category: 'booking',
    title: change.title,
    message: change.message,
    entityType: 'enquiry',
    entityId: enquiry.id,
  })
}

export const applyEnquiryStatusTransition = async (
  tx: DbTransaction,
  existing: Enquiry,
  input: EnquiryStatusTransitionInput,
  actor: EnquiryActor,
  options: EnquiryStatusTransitionOptions = {},
) => {
  const id = existing.id
  assertValidTransition(existing.status, input.status, input.cancelReason)
  const effects = resolveStatusSideEffects(existing.status, input.status)
  const now = new Date()

  if (effects.shouldCommitCoupon) {
    await tx
      .update(couponRedemptions)
      .set({ status: 'committed', updatedAt: now })
      .where(eq(couponRedemptions.enquiryId, id))
  }

  if (effects.shouldReleaseCoupon || effects.shouldReleaseLoyalty) {
    await releaseCustomerHolds(tx, existing, actor.userId, `Released hold on booking cancellation ${existing.reference}`)
  }

  if (effects.shouldCommitLoyalty && existing.customerUserId && existing.loyaltyPointsReserved > 0) {
    await recordLoyaltyTransaction(tx, {
      customerUserId: existing.customerUserId,
      enquiryId: id,
      entryType: 'commit',
      points: 0,
      note: `Committed on booking confirmation ${existing.reference}`,
      createdByUserId: actor.userId,
    })
  }

  if (effects.setsConfirmedAt && existing.customerEmail) {
    const formattedPrice = existing.finalPricePaise
      ? `₹${(existing.finalPricePaise / 100).toLocaleString('en-IN')}`
      : null

    await enqueueEmail(tx, {
      template: 'booking_confirmed_customer',
      toEmail: existing.customerEmail,
      payload: {
        enquiryReference: existing.reference,
        customerName: existing.customerName,
        packageName: existing.packageTitleSnapshot || 'Tour Package',
        travelDate: existing.travelDate,
        finalPriceFormatted: formattedPrice,
      },
    })
  }

  const updateFields: Partial<InsertEnquiry> = {
    ...options.extraUpdates,
    status: input.status,
    updatedAt: now,
  }

  if (effects.setsConfirmedAt) updateFields.confirmedAt = now
  if (effects.setsCompletedAt) updateFields.completedAt = now
  if (effects.setsCancelledAt) {
    updateFields.cancelledAt = now
    updateFields.cancelReason = input.cancelReason?.trim() || null
  }

  const [updated] = await tx.update(enquiries).set(updateFields).where(eq(enquiries.id, id)).returning()

  await tx.insert(enquiryStatusHistory).values({
    enquiryId: id,
    fromStatus: existing.status,
    toStatus: input.status,
    actorType: historyActorTypeFor(actor),
    actorUserId: actor.userId,
    note: input.note ? input.note.trim() : input.cancelReason || null,
  })

  await auditLog(tx, {
    actorUserId: actor.userId,
    actorType: actor.type,
    action: 'enquiry.status_transition',
    entityType: 'enquiry',
    entityId: id,
    changes: {
      from: existing.status,
      to: input.status,
      cancelReason: input.cancelReason || null,
      note: input.note || null,
    },
    ...auditContextFields(options.auditContext),
  })

  return requireRow(updated, 'Failed to update enquiry status')
}

const bookingStatusChangeNotice = (enquiry: Enquiry, status: EnquiryStatus) =>
  status === 'cancelled'
    ? { title: 'Booking cancelled', message: `Booking ${enquiry.reference} has been cancelled by KrikoTrip operations.` }
    : { title: 'Booking updated', message: `Booking ${enquiry.reference} is now ${status.replace(/_/g, ' ')}.` }

export const updateAdminEnquiryStatus = async (
  id: string,
  input: EnquiryStatusTransitionInput,
  adminUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const existing = await lockEnquiryForUpdate(tx, id)
    await applyEnquiryStatusTransition(tx, existing, input, { type: 'super_admin', userId: adminUserId }, { auditContext })
    await closeLeadOffersOnStatusChange(tx, existing, input.status)
    await notifyVendorOfBookingChange(tx, existing, bookingStatusChangeNotice(existing, input.status))
  })

  return await getAdminEnquiryById(id)
}

export const updateAdminEnquiryPricing = async (
  id: string,
  input: AdminQuoteInput,
  adminUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(enquiries)
      .where(and(eq(enquiries.id, id), isNull(enquiries.deletedAt)))
      .limit(1)
      .for('update')

    if (!existing) {
      throw new AppError('NOT_FOUND', 'Enquiry not found')
    }

    assertPricingAllowed(
      existing.status,
      input.discountPaise ?? 0,
      existing.couponDiscountPaise + existing.loyaltyDiscountPaise,
    )
    const quote = calculateAdminQuote(input)
    assertFinalPriceCoversReceived(quote.finalPricePaise, existing.amountPaidPaise)
    const now = new Date()

    await tx
      .update(enquiries)
      .set({
        baseCostPaise: quote.baseCostPaise,
        markupPercent: String(quote.markupPercent),
        taxPercent: String(quote.taxPercent),
        discountPaise: quote.discountPaise,
        finalPricePaise: quote.finalPricePaise,
        vendorPayoutPaise: quote.vendorPayoutPaise,
        agencyMarginPaise: quote.agencyMarginPaise,
        updatedAt: now,
      })
      .where(eq(enquiries.id, id))
    await refreshPaymentCache(tx, id, quote.finalPricePaise)

    await auditLog(tx, {
      actorUserId: adminUserId,
      actorType: 'super_admin',
      action: 'enquiry.pricing_updated',
      entityType: 'enquiry',
      entityId: id,
      changes: { ...quote },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })

    if (existing.vendorPayoutPaise !== quote.vendorPayoutPaise) {
      await notifyVendorOfBookingChange(tx, existing, {
        title: 'Booking payout updated',
        message: `Your payout for booking ${existing.reference} is now ${formatInr(quote.vendorPayoutPaise)}.`,
      })
    }
  })

  return await getAdminEnquiryById(id)
}

export type AdminTripDetailsInput = {
  hotelCategory?: string | null | undefined
  mealPlan?: string | null | undefined
  pickupPoint?: string | null | undefined
  travelDate?: string | null | undefined
  travellers?: number | undefined
  adminNotes?: string | null | undefined
  adults?: number | null | undefined
  children?: number | null | undefined
  infants?: number | null | undefined
  seniors?: number | null | undefined
  durationPreference?: EnquiryDurationPreference | null | undefined
  travelMode?: EnquiryTravelMode | null | undefined
  itineraryStyle?: EnquiryItineraryStyle | null | undefined
  returnDate?: string | null | undefined
  originCity?: string | null | undefined
  budgetPaise?: number | null | undefined
}

const vendorVisibleTripFields = [
  'hotelCategory',
  'mealPlan',
  'pickupPoint',
  'travelDate',
  'travellers',
  'adults',
  'children',
  'infants',
  'seniors',
  'durationPreference',
  'travelMode',
  'itineraryStyle',
  'returnDate',
  'originCity',
  'budgetPaise',
] as const satisfies ReadonlyArray<keyof AdminTripDetailsInput>

const changesVendorVisibleTripFields = (input: AdminTripDetailsInput) =>
  vendorVisibleTripFields.some((field) => input[field] !== undefined)

export const updateAdminEnquiryTripDetails = async (
  id: string,
  input: AdminTripDetailsInput,
  adminUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(enquiries)
      .where(and(eq(enquiries.id, id), isNull(enquiries.deletedAt)))
      .limit(1)
      .for('update')

    if (!existing) {
      throw new AppError('NOT_FOUND', 'Enquiry not found')
    }

    const now = new Date()
    const updates: Partial<InsertEnquiry> = { updatedAt: now }

    if (input.hotelCategory !== undefined) updates.hotelCategory = input.hotelCategory
    if (input.mealPlan !== undefined) updates.mealPlan = input.mealPlan
    if (input.pickupPoint !== undefined) updates.pickupPoint = input.pickupPoint
    if (input.travelDate !== undefined) updates.travelDate = input.travelDate
    if (input.travellers !== undefined && input.travellers !== existing.travellers) {
      if (isClosedEnquiryStatus(existing.status)) {
        throw new AppError('BAD_REQUEST', `Travellers cannot be changed on a ${existing.status} enquiry`)
      }
      Object.assign(updates, recalculateEstimateForTravellers(existing, input.travellers))
    }
    if (input.adminNotes !== undefined) updates.adminNotes = input.adminNotes
    if (input.adults !== undefined) updates.adults = input.adults
    if (input.children !== undefined) updates.children = input.children
    if (input.infants !== undefined) updates.infants = input.infants
    if (input.seniors !== undefined) updates.seniors = input.seniors
    if (input.durationPreference !== undefined) updates.durationPreference = input.durationPreference
    if (input.travelMode !== undefined) updates.travelMode = input.travelMode
    if (input.itineraryStyle !== undefined) updates.itineraryStyle = input.itineraryStyle
    if (input.returnDate !== undefined) updates.returnDate = input.returnDate
    if (input.originCity !== undefined) updates.originCity = input.originCity?.trim() || null
    if (input.budgetPaise !== undefined) updates.budgetPaise = input.budgetPaise

    assertValidTravellerSplit({
      travellers: updates.travellers ?? existing.travellers,
      adults: updates.adults !== undefined ? updates.adults : existing.adults,
      children: updates.children !== undefined ? updates.children : existing.children,
      infants: updates.infants !== undefined ? updates.infants : existing.infants,
      seniors: updates.seniors !== undefined ? updates.seniors : existing.seniors,
    })
    assertReturnNotBeforeTravel(
      updates.travelDate !== undefined ? updates.travelDate : existing.travelDate,
      updates.returnDate !== undefined ? updates.returnDate : existing.returnDate,
    )

    if (updates.finalPricePaise !== undefined && updates.finalPricePaise !== null) {
      assertFinalPriceCoversReceived(updates.finalPricePaise, existing.amountPaidPaise)
    }
    await tx.update(enquiries).set(updates).where(eq(enquiries.id, id))
    if (updates.finalPricePaise !== undefined) {
      await refreshPaymentCache(tx, id, updates.finalPricePaise)
    }

    if (changesVendorVisibleTripFields(input)) {
      await notifyVendorOfBookingChange(tx, existing, {
        title: 'Booking details updated',
        message: `KrikoTrip operations updated the trip details of booking ${existing.reference}.`,
      })
    }

    await auditLog(tx, {
      actorUserId: adminUserId,
      actorType: 'super_admin',
      action: 'enquiry.trip_details_updated',
      entityType: 'enquiry',
      entityId: id,
      changes: input,
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })
  })

  return await getAdminEnquiryById(id)
}

export const deleteAdminEnquiry = async (
  id: string,
  adminUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(enquiries)
      .where(and(eq(enquiries.id, id), isNull(enquiries.deletedAt)))
      .limit(1)
      .for('update')

    if (!existing) {
      throw new AppError('NOT_FOUND', 'Enquiry not found')
    }

    if (!isClosedEnquiryStatus(existing.status)) {
      await releaseCustomerHolds(tx, existing, adminUserId, `Released hold on enquiry deletion ${existing.reference}`)
    }

    const removedVendorId = await releaseLeadOnEnquiryDelete(tx, existing)

    const now = new Date()
    await tx
      .update(enquiries)
      .set({
        deletedAt: now,
        updatedAt: now,
      })
      .where(eq(enquiries.id, id))

    await auditLog(tx, {
      actorUserId: adminUserId,
      actorType: 'super_admin',
      action: 'enquiry.delete',
      entityType: 'enquiry',
      entityId: id,
      changes: { deletedAt: now, removedVendorId },
      ...(auditContext?.ip ? { ip: auditContext.ip } : {}),
      ...(auditContext?.userAgent ? { userAgent: auditContext.userAgent } : {}),
      ...(auditContext?.requestId ? { requestId: auditContext.requestId } : {}),
    })
  })

  return { success: true }
}

export const exportAdminEnquiriesCsv = async (options: ListAdminEnquiriesOptions = {}) => {
  const result = await listAdminEnquiries({ ...options, limit: 1000, page: 1 })
  const headers = [
    'Reference',
    'Source',
    'Customer Name',
    'Email',
    'Phone',
    'Package',
    'Destination',
    'Travel Date',
    'Travelers',
    'Status',
    'Estimate (INR)',
    'Coupon Discount (INR)',
    'Loyalty Discount (INR)',
    'Final Price (INR)',
    'Payment Status',
    'Amount Paid (INR)',
    'Created At',
  ]

  const escapeCsv = (val: unknown): string => {
    if (val === null || val === undefined) return '""'
    const str = String(val).replace(/"/g, '""')
    return `"${str}"`
  }

  const rows = result.data.map((item) => [
    escapeCsv(item.reference),
    escapeCsv(item.source),
    escapeCsv(item.customerName),
    escapeCsv(item.customerEmail),
    escapeCsv(`${item.phoneCountryCode} ${item.phone}`),
    escapeCsv(item.packageTitle),
    escapeCsv(item.destinationName),
    escapeCsv(item.travelDate),
    escapeCsv(item.travellers),
    escapeCsv(item.status),
    escapeCsv(item.estimatePaise ? (item.estimatePaise / 100).toFixed(2) : '0.00'),
    escapeCsv(item.couponDiscountPaise ? (item.couponDiscountPaise / 100).toFixed(2) : '0.00'),
    escapeCsv(item.loyaltyDiscountPaise ? (item.loyaltyDiscountPaise / 100).toFixed(2) : '0.00'),
    escapeCsv(item.finalPricePaise ? (item.finalPricePaise / 100).toFixed(2) : '0.00'),
    escapeCsv(item.paymentStatus),
    escapeCsv(item.amountPaidPaise ? (item.amountPaidPaise / 100).toFixed(2) : '0.00'),
    escapeCsv(item.createdAt),
  ])

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
}
