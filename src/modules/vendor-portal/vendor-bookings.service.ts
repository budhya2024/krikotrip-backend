import { and, desc, eq, sql } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { enquiries, enquiryStatusHistory, type Enquiry } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { applyEnquiryStatusTransition } from '@/modules/enquiries/enquiries.service'
import { notify } from '@/modules/notifications/notifications.service'
import { AppError } from '@/shared/errors'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'
import { toVendorBooking } from './vendor-portal.mappers'
import {
  businessDateOf,
  resolveTourStatus,
  resolveTourStatusChange,
  type PortalTourStatus,
  type TourStatusTarget,
} from './vendor-portal.policy'
import {
  bookingScope,
  countBookingRows,
  findPortalVendor,
  leadSearchCondition,
  loadItineraryTitles,
  selectBookingRows,
  tourStatusCondition,
  type BookingRow,
} from './vendor-portal.repository'
import type { PortalActor, PortalAuditContext } from './vendor-portal.types'

export interface ListVendorBookingsQuery extends PaginationQuery {
  status?: PortalTourStatus | undefined
  q?: string | undefined
}

export interface CoordinatorInput {
  name: string
  phone: string
}

export const mapVendorBookings = async (vendorId: string, rows: readonly BookingRow[]) => {
  const [vendor, itineraryTitles] = await Promise.all([
    findPortalVendor(vendorId),
    loadItineraryTitles(rows.map((row) => row.enquiry.packageId)),
  ])
  return rows.map((row) => toVendorBooking(row, { vendor, itineraryTitles }))
}

export const listVendorBookings = async (vendorId: string, query: ListVendorBookingsQuery) => {
  const where = and(
    bookingScope(vendorId),
    query.status ? tourStatusCondition(query.status) : undefined,
    leadSearchCondition(query.q),
  )
  const [[totalRow], rows] = await Promise.all([
    countBookingRows().where(where),
    selectBookingRows(vendorId)
      .where(where)
      .orderBy(sql`${enquiries.travelDate} desc nulls last`, desc(enquiries.confirmedAt))
      .limit(query.limit)
      .offset(toOffset(query)),
  ])
  return {
    data: await mapVendorBookings(vendorId, rows),
    meta: buildPageMeta(query, totalRow?.total ?? 0),
  }
}

export const getVendorBooking = async (vendorId: string, enquiryId: string) => {
  const rows = await selectBookingRows(vendorId)
    .where(and(eq(enquiries.id, enquiryId), bookingScope(vendorId)))
    .limit(1)
  const [booking] = await mapVendorBookings(vendorId, rows)
  if (!booking) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  return booking
}

const lockVendorBooking = async (tx: DbTransaction, vendorId: string, enquiryId: string): Promise<Enquiry> => {
  const [enquiry] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), bookingScope(vendorId)))
    .limit(1)
    .for('update')
  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  return enquiry
}

const auditFields = (auditContext: PortalAuditContext | undefined) => ({
  ip: auditContext?.ip ?? null,
  userAgent: auditContext?.userAgent ?? null,
  requestId: auditContext?.requestId ?? null,
})

const startTrip = async (tx: DbTransaction, enquiry: Enquiry, actor: PortalActor, auditContext?: PortalAuditContext) => {
  const startedAt = new Date()
  await tx.update(enquiries).set({ tripStartedAt: startedAt }).where(eq(enquiries.id, enquiry.id))
  await tx.insert(enquiryStatusHistory).values({
    enquiryId: enquiry.id,
    fromStatus: enquiry.status,
    toStatus: enquiry.status,
    actorType: 'vendor',
    actorUserId: actor.userId,
    note: 'Vendor marked the tour as ongoing',
  })
  await auditLog(tx, {
    actorUserId: actor.userId,
    actorType: 'vendor_member',
    action: 'enquiry.tour_started',
    entityType: 'enquiry',
    entityId: enquiry.id,
    changes: { tripStartedAt: startedAt.toISOString() },
    ...auditFields(auditContext),
  })
}

export const updateVendorTourStatus = async (
  actor: PortalActor,
  enquiryId: string,
  target: TourStatusTarget,
  auditContext?: PortalAuditContext,
) => {
  await db.transaction(async (tx) => {
    const enquiry = await lockVendorBooking(tx, actor.vendorId, enquiryId)
    const change = resolveTourStatusChange({
      current: resolveTourStatus(enquiry.status, enquiry.tripStartedAt),
      target,
      travelDate: enquiry.travelDate,
      today: businessDateOf(new Date()),
    })
    if (change.startsTrip) {
      await startTrip(tx, enquiry, actor, auditContext)
    }
    if (change.completes) {
      await applyEnquiryStatusTransition(
        tx,
        enquiry,
        { status: 'completed', note: 'Vendor marked the tour as completed' },
        { type: 'vendor_member', userId: actor.userId },
        { auditContext },
      )
    }
    await notify(tx, {
      type: 'booking',
      title: change.completes ? 'Vendor completed a tour' : 'Vendor started a tour',
      body: change.completes
        ? `Tour ${enquiry.reference} was marked completed by the vendor. The vendor payout is now due.`
        : `Tour ${enquiry.reference} was marked ongoing by the vendor.`,
      entityType: 'enquiry',
      entityId: enquiry.id,
      targetTab: 'booking-enquiries',
    })
  })
  return getVendorBooking(actor.vendorId, enquiryId)
}

export const updateVendorBookingCoordinator = async (
  actor: PortalActor,
  enquiryId: string,
  input: CoordinatorInput,
  auditContext?: PortalAuditContext,
) => {
  await db.transaction(async (tx) => {
    const enquiry = await lockVendorBooking(tx, actor.vendorId, enquiryId)
    const tourStatus = resolveTourStatus(enquiry.status, enquiry.tripStartedAt)
    if (tourStatus === 'completed' || tourStatus === 'cancelled') {
      throw new AppError('CONFLICT', `The coordinator cannot be changed on a ${tourStatus} tour`)
    }
    const name = input.name.trim()
    const phone = input.phone.trim()
    await tx
      .update(enquiries)
      .set({ vendorCoordinatorName: name, vendorCoordinatorPhone: phone })
      .where(eq(enquiries.id, enquiry.id))
    await auditLog(tx, {
      actorUserId: actor.userId,
      actorType: 'vendor_member',
      action: 'enquiry.coordinator_update',
      entityType: 'enquiry',
      entityId: enquiry.id,
      changes: { name, phone },
      ...auditFields(auditContext),
    })
  })
  return getVendorBooking(actor.vendorId, enquiryId)
}
