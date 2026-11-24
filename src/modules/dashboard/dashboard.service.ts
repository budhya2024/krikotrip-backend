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
} from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, enquiries, tourPackages } from '@/db/schema'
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

interface CacheEntry<T> {
  data: T
  expiresAt: number
}

const CACHE_TTL_MS = 60 * 1000
const cache = new Map<string, CacheEntry<unknown>>()

export const clearDashboardCache = () => {
  cache.clear()
}

const getFromCache = <T>(key: string): T | null => {
  const entry = cache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    cache.delete(key)
    return null
  }
  return entry.data as T
}

const setInCache = <T>(key: string, data: T): T => {
  cache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TTL_MS,
  })
  return data
}

export const getDashboardSummary = async (
  period: DashboardPeriod = 'month',
): Promise<DashboardSummaryItem> => {
  const cacheKey = `summary:${period}`
  const cached = getFromCache<DashboardSummaryItem>(cacheKey)
  if (cached) return cached

  const now = new Date()
  const { currentStart, currentEnd, previousStart, previousEnd } =
    getPeriodDateRanges(period, now)

  const currentRevenueConditions = [
    isNull(enquiries.deletedAt),
    inArray(enquiries.status, ['confirmed', 'completed']),
    lte(enquiries.confirmedAt, currentEnd),
  ]
  if (currentStart) {
    currentRevenueConditions.push(gte(enquiries.confirmedAt, currentStart))
  }

  const [currentRevenueRow] = await db
    .select({
      total: sum(enquiries.finalPricePaise),
    })
    .from(enquiries)
    .where(and(...currentRevenueConditions))

  const totalRevenuePaise = Number(currentRevenueRow?.total ?? 0)

  let previousRevenuePaise = 0
  if (previousStart && previousEnd) {
    const [prevRevenueRow] = await db
      .select({
        total: sum(enquiries.finalPricePaise),
      })
      .from(enquiries)
      .where(
        and(
          isNull(enquiries.deletedAt),
          inArray(enquiries.status, ['confirmed', 'completed']),
          gte(enquiries.confirmedAt, previousStart),
          lte(enquiries.confirmedAt, previousEnd),
        ),
      )
    previousRevenuePaise = Number(prevRevenueRow?.total ?? 0)
  }

  const revenueChangePercent = calculatePercentageChange(
    totalRevenuePaise,
    previousRevenuePaise,
  )

  const [activePackagesRow] = await db
    .select({ count: count() })
    .from(tourPackages)
    .where(
      and(
        eq(tourPackages.status, 'published'),
        isNull(tourPackages.deletedAt),
      ),
    )
  const activePackages = Number(activePackagesRow?.count ?? 0)

  const [newEnquiriesRow] = await db
    .select({ count: count() })
    .from(enquiries)
    .where(and(eq(enquiries.status, 'new'), isNull(enquiries.deletedAt)))
  const newEnquiries = Number(newEnquiriesRow?.count ?? 0)

  const [pendingQuotesRow] = await db
    .select({ count: count() })
    .from(enquiries)
    .where(
      and(
        inArray(enquiries.status, ['new', 'pending']),
        isNull(enquiries.finalPricePaise),
        isNull(enquiries.deletedAt),
      ),
    )
  const pendingQuotes = Number(pendingQuotesRow?.count ?? 0)

  const twelveMonthsAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000)
  const twelveMonthsAgoStr = twelveMonthsAgo.toISOString().split('T')[0]
  const twentyFourMonthsAgo = new Date(
    now.getTime() - 730 * 24 * 60 * 60 * 1000,
  )
  const twentyFourMonthsAgoStr = twentyFourMonthsAgo
    .toISOString()
    .split('T')[0]

  const [travelersRow] = await db
    .select({ count: sum(enquiries.travellers) })
    .from(enquiries)
    .where(
      and(
        isNull(enquiries.deletedAt),
        inArray(enquiries.status, ['confirmed', 'completed']),
        or(
          sql`${enquiries.travelDate} >= ${twelveMonthsAgoStr}`,
          and(
            isNull(enquiries.travelDate),
            gte(enquiries.confirmedAt, twelveMonthsAgo),
          ),
        ),
      ),
    )
  const activeTravelers = Number(travelersRow?.count ?? 0)

  const [prevTravelersRow] = await db
    .select({ count: sum(enquiries.travellers) })
    .from(enquiries)
    .where(
      and(
        isNull(enquiries.deletedAt),
        inArray(enquiries.status, ['confirmed', 'completed']),
        or(
          and(
            sql`${enquiries.travelDate} >= ${twentyFourMonthsAgoStr}`,
            sql`${enquiries.travelDate} <= ${twelveMonthsAgoStr}`,
          ),
          and(
            isNull(enquiries.travelDate),
            gte(enquiries.confirmedAt, twentyFourMonthsAgo),
            lte(enquiries.confirmedAt, twelveMonthsAgo),
          ),
        ),
      ),
    )
  const previousActiveTravelers = Number(prevTravelersRow?.count ?? 0)
  const travelersChangePercent = calculatePercentageChange(
    activeTravelers,
    previousActiveTravelers,
  )

  const result: DashboardSummaryItem = {
    period,
    totalRevenuePaise,
    totalRevenue: Math.round(totalRevenuePaise / 100),
    previousRevenuePaise,
    revenueChangePercent,
    activePackages,
    newEnquiries,
    pendingQuotes,
    activeTravelers,
    previousActiveTravelers,
    travelersChangePercent,
  }

  return setInCache(cacheKey, result)
}

export const getRevenueSeries = async (
  months: number = 6,
): Promise<DashboardRevenueSeriesItem[]> => {
  const safeMonths = Math.max(1, Math.min(24, months))
  const cacheKey = `revenue-series:${safeMonths}`
  const cached = getFromCache<DashboardRevenueSeriesItem[]>(cacheKey)
  if (cached) return cached

  const now = new Date()
  const buckets = getMonthlyBuckets(safeMonths, now)

  const items: DashboardRevenueSeriesItem[] = []

  for (const bucket of buckets) {
    const [revRow] = await db
      .select({
        revenuePaise: sum(enquiries.finalPricePaise),
        bookings: count(),
      })
      .from(enquiries)
      .where(
        and(
          isNull(enquiries.deletedAt),
          inArray(enquiries.status, ['confirmed', 'completed']),
          gte(enquiries.confirmedAt, bucket.start),
          lte(enquiries.confirmedAt, bucket.end),
        ),
      )

    const [enqRow] = await db
      .select({
        enquiriesCount: count(),
      })
      .from(enquiries)
      .where(
        and(
          isNull(enquiries.deletedAt),
          gte(enquiries.createdAt, bucket.start),
          lte(enquiries.createdAt, bucket.end),
        ),
      )

    const revenuePaise = Number(revRow?.revenuePaise ?? 0)
    const bookings = Number(revRow?.bookings ?? 0)
    const enquiriesCount = Number(enqRow?.enquiriesCount ?? 0)

    items.push({
      month: bucket.month,
      revenuePaise,
      revenue: Math.round(revenuePaise / 100),
      bookings,
      enquiries: enquiriesCount,
    })
  }

  return setInCache(cacheKey, items)
}

export const getDestinationBookings = async (): Promise<
  DashboardDestinationBookingItem[]
> => {
  const cacheKey = 'destination-bookings'
  const cached = getFromCache<DashboardDestinationBookingItem[]>(cacheKey)
  if (cached) return cached

  const rows = await db
    .select({
      destinationId: destinations.id,
      destinationName: destinations.name,
      bookings: count(enquiries.id),
    })
    .from(destinations)
    .innerJoin(
      enquiries,
      and(
        eq(enquiries.destinationId, destinations.id),
        isNull(enquiries.deletedAt),
        inArray(enquiries.status, ['confirmed', 'completed']),
      ),
    )
    .where(isNull(destinations.deletedAt))
    .groupBy(destinations.id, destinations.name)
    .orderBy(desc(count(enquiries.id)))
    .limit(10)

  const totalBookings = rows.reduce(
    (acc, row) => acc + Number(row.bookings ?? 0),
    0,
  )

  const items: DashboardDestinationBookingItem[] = rows.map((row) => {
    const bookingsCount = Number(row.bookings ?? 0)
    const share =
      totalBookings > 0
        ? Math.round((bookingsCount / totalBookings) * 100)
        : 0
    return {
      destinationId: row.destinationId,
      destinationName: row.destinationName,
      name: row.destinationName,
      bookings: bookingsCount,
      share,
    }
  })

  return setInCache(cacheKey, items)
}

export const getLeadRatio = async (
  destinationId?: string,
): Promise<DashboardLeadRatioResponseItem> => {
  const cacheKey = `lead-ratio:${destinationId ?? 'all'}`
  const cached = getFromCache<DashboardLeadRatioResponseItem>(cacheKey)
  if (cached) return cached

  let destinationName = 'All Destinations Combined'
  if (destinationId) {
    const [dest] = await db
      .select({ name: destinations.name })
      .from(destinations)
      .where(eq(destinations.id, destinationId))
      .limit(1)
    if (dest) {
      destinationName = dest.name
    }
  }

  const baseConditions = [isNull(enquiries.deletedAt)]
  if (destinationId) {
    baseConditions.push(eq(enquiries.destinationId, destinationId))
  }

  const [statsRow] = await db
    .select({
      totalLeads: count(),
      confirmedBookings: sql<number>`count(case when ${enquiries.status} in ('confirmed', 'completed') then 1 end)`,
      inProgressLeads: sql<number>`count(case when ${enquiries.status} = 'in_progress' then 1 end)`,
      newLeads: sql<number>`count(case when ${enquiries.status} = 'new' then 1 end)`,
      cancelledLeads: sql<number>`count(case when ${enquiries.status} = 'cancelled' then 1 end)`,
      revenuePaise: sql<number>`coalesce(sum(case when ${enquiries.status} in ('confirmed', 'completed') then ${enquiries.finalPricePaise} else 0 end), 0)`,
    })
    .from(enquiries)
    .where(and(...baseConditions))

  const totalLeads = Number(statsRow?.totalLeads ?? 0)
  const confirmedBookings = Number(statsRow?.confirmedBookings ?? 0)
  const inProgressLeads = Number(statsRow?.inProgressLeads ?? 0)
  const newLeads = Number(statsRow?.newLeads ?? 0)
  const cancelledLeads = Number(statsRow?.cancelledLeads ?? 0)
  const revenuePaise = Number(statsRow?.revenuePaise ?? 0)
  const revenue = Math.round(revenuePaise / 100)

  const bookingRatioPercent =
    totalLeads > 0
      ? Math.round((confirmedBookings / totalLeads) * 1000) / 10
      : 0

  const insight = generateLeadRatioInsight({
    destinationName: destinationId ? destinationName : 'All',
    totalLeads,
    confirmedBookings,
    cancelledLeads,
  })

  const result: DashboardLeadRatioResponseItem = {
    destinationId: destinationId ?? null,
    destinationName,
    label: destinationId
      ? `${destinationName} Territory`
      : 'All Destinations Combined',
    totalLeads,
    confirmedBookings,
    inProgressLeads,
    newLeads,
    cancelledLeads,
    revenuePaise,
    revenue,
    bookingRatioPercent,
    insight,
  }

  return setInCache(cacheKey, result)
}
