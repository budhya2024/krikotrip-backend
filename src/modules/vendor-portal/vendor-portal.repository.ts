import { and, asc, count, eq, gte, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  destinations,
  enquiries,
  enquiryVendorOffers,
  itineraryDays,
  tourPackages,
  vendorMembers,
  vendorPayouts,
  vendors,
} from '@/db/schema'
import { vendorPaymentsRecordedSql } from '@/modules/enquiries/lead-offers.repository'
import { AppError } from '@/shared/errors'
import type { PortalLeadStatus } from './lead-offer.policy'
import type { PortalTourStatus } from './vendor-portal.policy'

export const liveLeadCondition: SQL = sql`${enquiries.deletedAt} is null`

export const offerOfVendor = (vendorId: string) =>
  and(eq(enquiryVendorOffers.enquiryId, enquiries.id), eq(enquiryVendorOffers.vendorId, vendorId))

export const convertedCondition: SQL = sql`(${enquiries.status} in ('confirmed', 'completed') or ${enquiries.confirmedAt} is not null)`

export const ownedLeadScope = (vendorId: string): SQL =>
  sql`${enquiries.assignedVendorId} = ${vendorId} and ${enquiries.vendorLeadStatus} = 'accepted' and ${liveLeadCondition}`

export const bookingScope = (vendorId: string): SQL => sql`${ownedLeadScope(vendorId)} and ${convertedCondition}`

const closedEnquiryCondition: SQL = sql`(${enquiries.status} in ('completed', 'cancelled'))`

const cancelledEnquiryCondition: SQL = sql`(${enquiries.status} = 'cancelled')`

const takenByAnotherVendorCondition: SQL = sql`(${enquiries.vendorLeadStatus} = 'accepted' and ${enquiries.assignedVendorId} is not null and ${enquiries.assignedVendorId} <> ${enquiryVendorOffers.vendorId})`

export const leadStatusCondition = (status: PortalLeadStatus): SQL => {
  switch (status) {
    case 'new':
      return sql`${enquiryVendorOffers.status} = 'open' and not ${closedEnquiryCondition}`
    case 'accepted':
      return sql`${enquiryVendorOffers.status} = 'accepted' and not ${convertedCondition} and not ${cancelledEnquiryCondition}`
    case 'converted':
      return sql`${enquiryVendorOffers.status} = 'accepted' and ${convertedCondition} and not ${cancelledEnquiryCondition}`
    case 'rejected':
      return sql`${enquiryVendorOffers.status} = 'declined'`
    case 'taken':
      return sql`${enquiryVendorOffers.status} = 'closed' and ${takenByAnotherVendorCondition}`
    case 'closed':
      return sql`((${enquiryVendorOffers.status} = 'closed' and not ${takenByAnotherVendorCondition}) or (${enquiryVendorOffers.status} = 'open' and ${closedEnquiryCondition}) or (${enquiryVendorOffers.status} = 'accepted' and ${cancelledEnquiryCondition}))`
    case 'cancelled':
      return sql`${enquiryVendorOffers.status} = 'cancelled'`
    case 'reassigned':
      return sql`${enquiryVendorOffers.status} = 'removed'`
  }
}

export const tourStatusCondition = (status: PortalTourStatus): SQL => {
  switch (status) {
    case 'upcoming':
      return sql`${enquiries.status} = 'confirmed' and ${enquiries.tripStartedAt} is null`
    case 'ongoing':
      return sql`${enquiries.status} = 'confirmed' and ${enquiries.tripStartedAt} is not null`
    case 'completed':
      return eq(enquiries.status, 'completed')
    case 'cancelled':
      return eq(enquiries.status, 'cancelled')
  }
}

export const leadSearchCondition = (q: string | undefined): SQL | undefined => {
  const term = q?.trim()
  if (!term) return undefined
  const pattern = `%${term}%`
  return or(
    ilike(enquiries.reference, pattern),
    ilike(enquiries.packageTitleSnapshot, pattern),
    ilike(tourPackages.title, pattern),
    ilike(destinations.name, pattern),
  )
}

export const leadDateSql = sql<Date>`${enquiryVendorOffers.sentAt}`

const enquirySelection = {
  enquiry: enquiries,
  destinationName: destinations.name,
  packageTitle: tourPackages.title,
  packageCategory: tourPackages.category,
  packageNights: tourPackages.nights,
  transportMode: sql<string | null>`${tourPackages.tripFacts}->>'transport'`,
}

export const selectLeadRows = (vendorId: string) =>
  db
    .select({
      ...enquirySelection,
      offer: enquiryVendorOffers,
      vendorPaymentsRecorded: vendorPaymentsRecordedSql(vendorId),
    })
    .from(enquiries)
    .innerJoin(enquiryVendorOffers, offerOfVendor(vendorId))
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export const countLeadRows = (vendorId: string) =>
  db
    .select({ total: sql<number>`count(*)::int` })
    .from(enquiries)
    .innerJoin(enquiryVendorOffers, offerOfVendor(vendorId))
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export const countBookingRows = () =>
  db
    .select({ total: sql<number>`count(*)::int` })
    .from(enquiries)
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export const countVendorLeads = async (vendorId: string) => {
  const [row] = await db
    .select({ total: count() })
    .from(enquiries)
    .innerJoin(enquiryVendorOffers, offerOfVendor(vendorId))
    .where(liveLeadCondition)
  return Number(row?.total ?? 0)
}

export type LeadRow = Awaited<ReturnType<typeof selectLeadRows>>[number]

export const payoutPaidSql = (vendorId: string) => sql<number>`coalesce((
  select sum(${vendorPayouts.amountPaise}) from ${vendorPayouts}
  where ${vendorPayouts.enquiryId} = ${enquiries.id}
    and ${vendorPayouts.vendorId} = ${vendorId}
    and ${vendorPayouts.status} = 'paid'
), 0)::int`

export const selectBookingRows = (vendorId: string) =>
  db
    .select({ ...enquirySelection, payoutPaidPaise: payoutPaidSql(vendorId) })
    .from(enquiries)
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export type BookingRow = Awaited<ReturnType<typeof selectBookingRows>>[number]

export const lockVendorLead = async (tx: DbTransaction, vendorId: string, enquiryId: string) => {
  const [lead] = await tx
    .select({ enquiry: enquiries, offer: enquiryVendorOffers })
    .from(enquiries)
    .innerJoin(enquiryVendorOffers, offerOfVendor(vendorId))
    .where(and(eq(enquiries.id, enquiryId), liveLeadCondition))
    .limit(1)
    .for('update')
  if (!lead) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  return lead
}

export const findPortalVendor = async (vendorId: string) => {
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  return vendor
}

export const findPortalMember = async (executor: typeof db | DbTransaction, memberId: string) => {
  const [member] = await executor.select().from(vendorMembers).where(eq(vendorMembers.id, memberId)).limit(1)
  if (!member) {
    throw new AppError('NOT_FOUND', 'Member not found')
  }
  return member
}

export const loadItineraryTitles = async (packageIds: ReadonlyArray<string | null>) => {
  const ids = [...new Set(packageIds.filter((id): id is string => id !== null))]
  const titles = new Map<string, string[]>()
  if (ids.length === 0) return titles
  const rows = await db
    .select({ packageId: itineraryDays.packageId, title: itineraryDays.title })
    .from(itineraryDays)
    .where(inArray(itineraryDays.packageId, ids))
    .orderBy(asc(itineraryDays.packageId), asc(itineraryDays.dayNumber))
  for (const row of rows) {
    titles.set(row.packageId, [...(titles.get(row.packageId) ?? []), row.title])
  }
  return titles
}

export const loadOfferResponseTimes = (vendorId: string, since: Date) =>
  db
    .select({ assignedAt: enquiryVendorOffers.sentAt, respondedAt: enquiryVendorOffers.respondedAt })
    .from(enquiryVendorOffers)
    .innerJoin(enquiries, eq(enquiries.id, enquiryVendorOffers.enquiryId))
    .where(
      and(
        eq(enquiryVendorOffers.vendorId, vendorId),
        inArray(enquiryVendorOffers.status, ['accepted', 'declined']),
        eq(enquiryVendorOffers.assignedByAdmin, false),
        isNotNull(enquiryVendorOffers.respondedAt),
        gte(enquiryVendorOffers.respondedAt, since),
        isNull(enquiries.deletedAt),
      ),
    )
