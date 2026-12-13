import { and, asc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  destinations,
  enquiries,
  itineraryDays,
  systemSettings,
  tourPackages,
  vendorMembers,
  vendorPayouts,
  vendors,
} from '@/db/schema'
import { AppError } from '@/shared/errors'
import type { PortalLeadStatus, PortalTourStatus } from './vendor-portal.policy'

export const leadScope = (vendorId: string): SQL =>
  sql`${enquiries.assignedVendorId} = ${vendorId} and ${enquiries.vendorLeadStatus} <> 'unassigned' and ${enquiries.deletedAt} is null`

export const convertedCondition: SQL = sql`(${enquiries.status} in ('confirmed', 'completed') or ${enquiries.confirmedAt} is not null)`

export const bookingScope = (vendorId: string): SQL =>
  sql`${leadScope(vendorId)} and ${enquiries.vendorLeadStatus} = 'accepted' and ${convertedCondition}`

export const leadStatusCondition = (status: PortalLeadStatus): SQL => {
  switch (status) {
    case 'new':
      return eq(enquiries.vendorLeadStatus, 'sent_to_vendor')
    case 'rejected':
      return eq(enquiries.vendorLeadStatus, 'declined')
    case 'accepted':
      return sql`${enquiries.vendorLeadStatus} = 'accepted' and not ${convertedCondition}`
    case 'converted':
      return sql`${enquiries.vendorLeadStatus} = 'accepted' and ${convertedCondition}`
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

export const leadDateSql = sql<Date>`coalesce(${enquiries.vendorAssignedAt}, ${enquiries.createdAt})`

const leadSelection = {
  enquiry: enquiries,
  destinationName: destinations.name,
  packageTitle: tourPackages.title,
  packageCategory: tourPackages.category,
  packageNights: tourPackages.nights,
  transportMode: sql<string | null>`${tourPackages.tripFacts}->>'transport'`,
}

export const selectLeadRows = (executor: typeof db | DbTransaction = db) =>
  executor
    .select(leadSelection)
    .from(enquiries)
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export const countLeadRows = () =>
  db
    .select({ total: sql<number>`count(*)::int` })
    .from(enquiries)
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export type LeadRow = Awaited<ReturnType<typeof selectLeadRows>>[number]

export const payoutPaidSql = (vendorId: string) => sql<number>`coalesce((
  select sum(${vendorPayouts.amountPaise}) from ${vendorPayouts}
  where ${vendorPayouts.enquiryId} = ${enquiries.id}
    and ${vendorPayouts.vendorId} = ${vendorId}
    and ${vendorPayouts.status} = 'paid'
), 0)::int`

export const selectBookingRows = (vendorId: string) =>
  db
    .select({ ...leadSelection, payoutPaidPaise: payoutPaidSql(vendorId) })
    .from(enquiries)
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .$dynamic()

export type BookingRow = Awaited<ReturnType<typeof selectBookingRows>>[number]

export const lockVendorLead = async (tx: DbTransaction, vendorId: string, enquiryId: string) => {
  const [enquiry] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), leadScope(vendorId)))
    .limit(1)
    .for('update')
  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  return enquiry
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

export const loadVendorResponseHours = async (): Promise<number> => {
  const [settings] = await db
    .select({ vendorResponseHours: systemSettings.vendorResponseHours })
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)
  return settings?.vendorResponseHours ?? 24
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

export const responseTimeWindowCondition = (vendorId: string, since: Date): SQL | undefined =>
  and(
    eq(enquiries.assignedVendorId, vendorId),
    isNull(enquiries.deletedAt),
    isNotNull(enquiries.vendorAssignedAt),
    isNotNull(enquiries.vendorRespondedAt),
    gte(enquiries.vendorRespondedAt, since),
    ne(enquiries.vendorLeadStatus, 'unassigned'),
  )
