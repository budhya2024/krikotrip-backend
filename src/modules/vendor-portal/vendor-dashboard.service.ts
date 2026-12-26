import { and, desc, eq, gte, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm'
import { db } from '@/db/client'
import { enquiries, enquiryVendorOffers, vendorPayouts } from '@/db/schema'
import { mapVendorBookings } from './vendor-bookings.service'
import { loadLeadViewContext } from './vendor-leads.service'
import { toVendorLead, type LeadViewContext } from './vendor-portal.mappers'
import {
  resolveDashboardRange,
  type DashboardPeriod,
  type DashboardRange,
} from './vendor-portal.policy'
import {
  bookingScope,
  leadDateSql,
  leadStatusCondition,
  liveLeadCondition,
  offerOfVendor,
  selectBookingRows,
  selectLeadRows,
} from './vendor-portal.repository'
import { summarizeVendorPayouts } from './vendor-payouts.service'

export interface VendorDashboardQuery {
  period: DashboardPeriod
  from?: string | undefined
  to?: string | undefined
}

const recentLimit = 5

const instantWithin = (column: SQLWrapper, range: DashboardRange) =>
  and(
    range.start ? sql`${column} >= ${range.start}` : undefined,
    range.endExclusive ? sql`${column} < ${range.endExclusive}` : undefined,
  )

const travelDateWithin = (range: DashboardRange) =>
  and(
    range.fromDate ? gte(enquiries.travelDate, range.fromDate) : undefined,
    range.toDate ? sql`${enquiries.travelDate} <= ${range.toDate}` : undefined,
  )

const countWhere = (condition: SQL) => sql<number>`count(*) filter (where ${condition})::int`

const loadLeadCounts = async (vendorId: string, range: DashboardRange) => {
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      new: countWhere(leadStatusCondition('new')),
      accepted: countWhere(leadStatusCondition('accepted')),
      rejected: countWhere(leadStatusCondition('rejected')),
      converted: countWhere(leadStatusCondition('converted')),
    })
    .from(enquiries)
    .innerJoin(enquiryVendorOffers, offerOfVendor(vendorId))
    .where(and(liveLeadCondition, instantWithin(leadDateSql, range)))
  return {
    total: counts?.total ?? 0,
    new: counts?.new ?? 0,
    accepted: counts?.accepted ?? 0,
    rejected: counts?.rejected ?? 0,
    converted: counts?.converted ?? 0,
  }
}

const loadTourCounts = async (vendorId: string, range: DashboardRange) => {
  const [scheduled, [completed]] = await Promise.all([
    db
      .select({
        upcoming: countWhere(sql`${enquiries.status} = 'confirmed' and ${enquiries.tripStartedAt} is null`),
        ongoing: countWhere(sql`${enquiries.status} = 'confirmed' and ${enquiries.tripStartedAt} is not null`),
        cancelled: countWhere(sql`${enquiries.status} = 'cancelled'`),
      })
      .from(enquiries)
      .where(and(bookingScope(vendorId), travelDateWithin(range))),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(enquiries)
      .where(and(bookingScope(vendorId), eq(enquiries.status, 'completed'), instantWithin(enquiries.completedAt, range))),
  ])
  const [scheduledCounts] = scheduled
  return {
    upcoming: scheduledCounts?.upcoming ?? 0,
    ongoing: scheduledCounts?.ongoing ?? 0,
    completed: completed?.total ?? 0,
    cancelled: scheduledCounts?.cancelled ?? 0,
  }
}

const loadRecentLeads = async (
  vendorId: string,
  range: DashboardRange,
  context: LeadViewContext,
  filter: SQL | undefined,
) => {
  const rows = await selectLeadRows(vendorId)
    .where(and(liveLeadCondition, instantWithin(leadDateSql, range), filter))
    .orderBy(desc(leadDateSql))
    .limit(recentLimit)
  return rows.map((row) => toVendorLead(row, context))
}

const acceptedOrConverted = or(leadStatusCondition('accepted'), leadStatusCondition('converted'))

const loadRecentCompletedTours = async (vendorId: string, range: DashboardRange) => {
  const rows = await selectBookingRows(vendorId)
    .where(and(bookingScope(vendorId), eq(enquiries.status, 'completed'), instantWithin(enquiries.completedAt, range)))
    .orderBy(desc(enquiries.completedAt))
    .limit(recentLimit)
  return mapVendorBookings(vendorId, rows)
}

export const getVendorDashboard = async (vendorId: string, query: VendorDashboardQuery) => {
  const range = resolveDashboardRange(query, new Date())
  const context = await loadLeadViewContext()
  const [leads, tours, earnings, all, newLeads, accepted, rejected, recentCompletedTours] = await Promise.all([
    loadLeadCounts(vendorId, range),
    loadTourCounts(vendorId, range),
    summarizeVendorPayouts(vendorId, instantWithin(vendorPayouts.createdAt, range)),
    loadRecentLeads(vendorId, range, context, undefined),
    loadRecentLeads(vendorId, range, context, leadStatusCondition('new')),
    loadRecentLeads(vendorId, range, context, acceptedOrConverted),
    loadRecentLeads(vendorId, range, context, leadStatusCondition('rejected')),
    loadRecentCompletedTours(vendorId, range),
  ])
  return {
    range: { from: range.fromDate, to: range.toDate },
    leads,
    tours,
    earnings,
    recentLeads: { all, new: newLeads, accepted, rejected },
    recentCompletedTours,
  }
}
