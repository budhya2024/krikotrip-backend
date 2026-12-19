import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
  sum,
  type SQL,
} from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { db } from '@/db/client'
import { destinations, enquiries, enquiryPayments, tourPackages } from '@/db/schema'
import {
  calculatePercentageChange,
  generateLeadRatioInsight,
  getMonthlyBuckets,
  getPeriodDateRanges,
} from './dashboard.policy'
import type {
  DashboardDestinationBookingItem,
  DashboardLeadRatioResponseItem,
  DashboardPeriod,
  DashboardRevenueSeriesItem,
  DashboardSummaryItem,
} from './dashboard.schemas'

const BOOKED_STATUSES: ('confirmed' | 'completed')[] = ['confirmed', 'completed']
const DAY_MILLIS = 24 * 60 * 60 * 1000

const bookedEnquiryConditions = (): SQL[] => [
  isNull(enquiries.deletedAt),
  inArray(enquiries.status, BOOKED_STATUSES),
]

const toDateOnly = (date: Date): string => date.toISOString().slice(0, 10)

const kolkataMonthKey = (column: AnyPgColumn) =>
  sql<string>`to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM')`

const sumBookedRevenuePaise = async (
  start: Date | null,
  end: Date,
): Promise<number> => {
  const conditions = [
    ...bookedEnquiryConditions(),
    lte(enquiries.confirmedAt, end),
  ]
  if (start) conditions.push(gte(enquiries.confirmedAt, start))

  const [row] = await db
    .select({ total: sum(enquiries.finalPricePaise) })
    .from(enquiries)
    .where(and(...conditions))
  return Number(row?.total ?? 0)
}

const sumTravellers = async (
  start: Date,
  end: Date | null,
): Promise<number> => {
  const travelDateConditions = [
    sql`${enquiries.travelDate} >= ${toDateOnly(start)}`,
  ]
  const undatedConditions = [
    isNull(enquiries.travelDate),
    gte(enquiries.confirmedAt, start),
  ]
  if (end) {
    travelDateConditions.push(sql`${enquiries.travelDate} <= ${toDateOnly(end)}`)
    undatedConditions.push(lte(enquiries.confirmedAt, end))
  }

  const [row] = await db
    .select({ total: sum(enquiries.travellers) })
    .from(enquiries)
    .where(
      and(
        ...bookedEnquiryConditions(),
        or(and(...travelDateConditions), and(...undatedConditions)),
      ),
    )
  return Number(row?.total ?? 0)
}

const sumCollectedPaise = async (start: Date | null, end: Date): Promise<number> => {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(case when ${enquiryPayments.kind} = 'refund' then -${enquiryPayments.amountPaise} else ${enquiryPayments.amountPaise} end), 0)::bigint`,
    })
    .from(enquiryPayments)
    .innerJoin(enquiries, eq(enquiries.id, enquiryPayments.enquiryId))
    .where(
      and(
        isNull(enquiries.deletedAt),
        eq(enquiryPayments.status, 'confirmed'),
        lte(enquiryPayments.receivedAt, end),
        start ? gte(enquiryPayments.receivedAt, start) : undefined,
      ),
    )
  return Number(row?.total ?? 0)
}

const sumOutstandingPaise = async (): Promise<number> => {
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(greatest(${enquiries.finalPricePaise} - ${enquiries.amountPaidPaise}, 0)), 0)::bigint`,
    })
    .from(enquiries)
    .where(and(...bookedEnquiryConditions(), sql`${enquiries.finalPricePaise} is not null`))
  return Number(row?.total ?? 0)
}

const countActivePackages = async (): Promise<number> => {
  const [row] = await db
    .select({ count: count() })
    .from(tourPackages)
    .where(
      and(eq(tourPackages.status, 'published'), isNull(tourPackages.deletedAt)),
    )
  return Number(row?.count ?? 0)
}

const countOpenEnquiries = async (): Promise<{
  newEnquiries: number
  pendingQuotes: number
}> => {
  const [row] = await db
    .select({
      newEnquiries: sql<number>`count(*) filter (where ${enquiries.status} = 'new')::int`,
      pendingQuotes: sql<number>`count(*) filter (where ${enquiries.status} in ('new', 'pending') and ${enquiries.finalPricePaise} is null)::int`,
    })
    .from(enquiries)
    .where(isNull(enquiries.deletedAt))
  return {
    newEnquiries: Number(row?.newEnquiries ?? 0),
    pendingQuotes: Number(row?.pendingQuotes ?? 0),
  }
}

export const getDashboardSummary = async (
  period: DashboardPeriod = 'month',
): Promise<DashboardSummaryItem> => {
  const now = new Date()
  const { currentStart, currentEnd, previousStart, previousEnd } =
    getPeriodDateRanges(period, now)
  const twelveMonthsAgo = new Date(now.getTime() - 365 * DAY_MILLIS)
  const twentyFourMonthsAgo = new Date(now.getTime() - 730 * DAY_MILLIS)

  const [
    totalRevenuePaise,
    previousRevenuePaise,
    activePackages,
    openEnquiries,
    activeTravelers,
    previousActiveTravelers,
    collectedPaise,
    outstandingPaise,
  ] = await Promise.all([
    sumBookedRevenuePaise(currentStart, currentEnd),
    previousStart && previousEnd
      ? sumBookedRevenuePaise(previousStart, previousEnd)
      : Promise.resolve(0),
    countActivePackages(),
    countOpenEnquiries(),
    sumTravellers(twelveMonthsAgo, null),
    sumTravellers(twentyFourMonthsAgo, twelveMonthsAgo),
    sumCollectedPaise(currentStart, currentEnd),
    sumOutstandingPaise(),
  ])

  return {
    period,
    totalRevenuePaise,
    totalRevenue: Math.round(totalRevenuePaise / 100),
    previousRevenuePaise,
    revenueChangePercent: calculatePercentageChange(
      totalRevenuePaise,
      previousRevenuePaise,
    ),
    activePackages,
    newEnquiries: openEnquiries.newEnquiries,
    pendingQuotes: openEnquiries.pendingQuotes,
    activeTravelers,
    previousActiveTravelers,
    travelersChangePercent: calculatePercentageChange(
      activeTravelers,
      previousActiveTravelers,
    ),
    collectedPaise,
    outstandingPaise,
  }
}

export const getRevenueSeries = async (
  months: number = 6,
): Promise<DashboardRevenueSeriesItem[]> => {
  const now = new Date()
  const buckets = getMonthlyBuckets(months, now)
  const seriesStart = buckets[0]?.start ?? now

  const bookedMonthKey = kolkataMonthKey(enquiries.confirmedAt)
  const createdMonthKey = kolkataMonthKey(enquiries.createdAt)

  const [bookedRows, enquiryRows] = await Promise.all([
    db
      .select({
        monthKey: bookedMonthKey,
        revenuePaise: sum(enquiries.finalPricePaise),
        bookings: count(),
      })
      .from(enquiries)
      .where(
        and(
          ...bookedEnquiryConditions(),
          gte(enquiries.confirmedAt, seriesStart),
          lte(enquiries.confirmedAt, now),
        ),
      )
      .groupBy(bookedMonthKey),
    db
      .select({ monthKey: createdMonthKey, enquiries: count() })
      .from(enquiries)
      .where(
        and(
          isNull(enquiries.deletedAt),
          gte(enquiries.createdAt, seriesStart),
          lte(enquiries.createdAt, now),
        ),
      )
      .groupBy(createdMonthKey),
  ])

  const bookedByMonth = new Map(bookedRows.map((row) => [row.monthKey, row]))
  const enquiriesByMonth = new Map(
    enquiryRows.map((row) => [row.monthKey, Number(row.enquiries)]),
  )

  return buckets.map((bucket) => {
    const booked = bookedByMonth.get(bucket.key)
    const revenuePaise = Number(booked?.revenuePaise ?? 0)
    return {
      month: bucket.month,
      revenuePaise,
      revenue: Math.round(revenuePaise / 100),
      bookings: Number(booked?.bookings ?? 0),
      enquiries: enquiriesByMonth.get(bucket.key) ?? 0,
    }
  })
}

export const getDestinationBookings = async (): Promise<
  DashboardDestinationBookingItem[]
> => {
  const rows = await db
    .select({
      destinationId: destinations.id,
      destinationName: destinations.name,
      bookings: count(enquiries.id),
      totalBookings: sql<number>`sum(count(${enquiries.id})) over ()`,
    })
    .from(destinations)
    .innerJoin(
      enquiries,
      and(
        eq(enquiries.destinationId, destinations.id),
        ...bookedEnquiryConditions(),
      ),
    )
    .where(isNull(destinations.deletedAt))
    .groupBy(destinations.id, destinations.name)
    .orderBy(desc(count(enquiries.id)), destinations.name)
    .limit(10)

  return rows.map((row) => {
    const bookings = Number(row.bookings)
    const totalBookings = Number(row.totalBookings ?? 0)
    return {
      destinationId: row.destinationId,
      destinationName: row.destinationName,
      name: row.destinationName,
      bookings,
      share:
        totalBookings > 0 ? Math.round((bookings / totalBookings) * 100) : 0,
    }
  })
}

const findDestinationName = async (
  destinationId: string,
): Promise<string | null> => {
  const [destination] = await db
    .select({ name: destinations.name })
    .from(destinations)
    .where(eq(destinations.id, destinationId))
    .limit(1)
  return destination?.name ?? null
}

export const getLeadRatio = async (
  destinationId?: string,
): Promise<DashboardLeadRatioResponseItem> => {
  const conditions = [isNull(enquiries.deletedAt)]
  if (destinationId) {
    conditions.push(eq(enquiries.destinationId, destinationId))
  }

  const [destinationName, [statsRow]] = await Promise.all([
    destinationId ? findDestinationName(destinationId) : Promise.resolve(null),
    db
      .select({
        totalLeads: count(),
        confirmedBookings: sql<number>`count(*) filter (where ${enquiries.status} in ('confirmed', 'completed'))::int`,
        inProgressLeads: sql<number>`count(*) filter (where ${enquiries.status} = 'in_progress')::int`,
        pendingLeads: sql<number>`count(*) filter (where ${enquiries.status} = 'pending')::int`,
        newLeads: sql<number>`count(*) filter (where ${enquiries.status} = 'new')::int`,
        cancelledLeads: sql<number>`count(*) filter (where ${enquiries.status} = 'cancelled')::int`,
        revenuePaise: sql<number>`coalesce(sum(${enquiries.finalPricePaise}) filter (where ${enquiries.status} in ('confirmed', 'completed')), 0)`,
      })
      .from(enquiries)
      .where(and(...conditions)),
  ])

  const totalLeads = Number(statsRow?.totalLeads ?? 0)
  const confirmedBookings = Number(statsRow?.confirmedBookings ?? 0)
  const cancelledLeads = Number(statsRow?.cancelledLeads ?? 0)
  const revenuePaise = Number(statsRow?.revenuePaise ?? 0)
  const scopedName = destinationId
    ? (destinationName ?? 'Unknown Destination')
    : null

  return {
    destinationId: destinationId ?? null,
    destinationName: scopedName ?? 'All Destinations Combined',
    label: scopedName ? `${scopedName} Territory` : 'All Destinations Combined',
    totalLeads,
    confirmedBookings,
    inProgressLeads: Number(statsRow?.inProgressLeads ?? 0),
    pendingLeads: Number(statsRow?.pendingLeads ?? 0),
    newLeads: Number(statsRow?.newLeads ?? 0),
    cancelledLeads,
    revenuePaise,
    revenue: Math.round(revenuePaise / 100),
    bookingRatioPercent:
      totalLeads > 0
        ? Math.round((confirmedBookings / totalLeads) * 1000) / 10
        : 0,
    insight: generateLeadRatioInsight({
      destinationName: scopedName ?? 'All',
      totalLeads,
      confirmedBookings,
      cancelledLeads,
    }),
  }
}
