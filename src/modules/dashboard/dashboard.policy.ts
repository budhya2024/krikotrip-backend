export type DashboardPeriod = 'all' | 'year' | 'month' | 'week' | 'today'

export interface PeriodDateRanges {
  currentStart: Date | null
  currentEnd: Date
  previousStart: Date | null
  previousEnd: Date | null
}

const KOLKATA_OFFSET_MILLIS = 5.5 * 60 * 60 * 1000

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export const getKolkataWallClock = (d: Date = new Date()) => {
  const local = new Date(d.getTime() + KOLKATA_OFFSET_MILLIS)
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth(),
    date: local.getUTCDate(),
    day: local.getUTCDay(),
    hours: local.getUTCHours(),
    minutes: local.getUTCMinutes(),
    seconds: local.getUTCSeconds(),
  }
}

export const getPeriodDateRanges = (
  period: DashboardPeriod,
  now: Date = new Date(),
): PeriodDateRanges => {
  if (period === 'all') {
    return {
      currentStart: null,
      currentEnd: now,
      previousStart: null,
      previousEnd: null,
    }
  }

  const { year, month, date, day } = getKolkataWallClock(now)

  if (period === 'today') {
    const currentStart = new Date(
      Date.UTC(year, month, date, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
    )
    const previousStart = new Date(
      Date.UTC(year, month, date - 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
    )
    const previousEnd = new Date(
      Date.UTC(year, month, date - 1, 23, 59, 59, 999) - KOLKATA_OFFSET_MILLIS,
    )
    return {
      currentStart,
      currentEnd: now,
      previousStart,
      previousEnd,
    }
  }

  if (period === 'week') {
    const diffToMonday = day === 0 ? 6 : day - 1
    const currentStart = new Date(
      Date.UTC(year, month, date - diffToMonday, 0, 0, 0, 0) -
        KOLKATA_OFFSET_MILLIS,
    )
    const previousStart = new Date(
      Date.UTC(year, month, date - diffToMonday - 7, 0, 0, 0, 0) -
        KOLKATA_OFFSET_MILLIS,
    )
    const previousEnd = new Date(
      Date.UTC(year, month, date - diffToMonday - 1, 23, 59, 59, 999) -
        KOLKATA_OFFSET_MILLIS,
    )
    return {
      currentStart,
      currentEnd: now,
      previousStart,
      previousEnd,
    }
  }

  if (period === 'month') {
    const currentStart = new Date(
      Date.UTC(year, month, 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
    )
    const previousStart = new Date(
      Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
    )
    const previousEnd = new Date(
      Date.UTC(year, month, 0, 23, 59, 59, 999) - KOLKATA_OFFSET_MILLIS,
    )
    return {
      currentStart,
      currentEnd: now,
      previousStart,
      previousEnd,
    }
  }

  const currentStart = new Date(
    Date.UTC(year, 0, 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
  )
  const previousStart = new Date(
    Date.UTC(year - 1, 0, 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
  )
  const previousEnd = new Date(
    Date.UTC(year - 1, 11, 31, 23, 59, 59, 999) - KOLKATA_OFFSET_MILLIS,
  )
  return {
    currentStart,
    currentEnd: now,
    previousStart,
    previousEnd,
  }
}

export const calculatePercentageChange = (
  current: number,
  previous: number,
): number => {
  if (previous === 0) {
    return current > 0 ? 100 : 0
  }
  return Math.round(((current - previous) / previous) * 1000) / 10
}

export const toMonthKey = (year: number, monthIndex: number): string =>
  `${year}-${String(monthIndex + 1).padStart(2, '0')}`

export interface MonthBucket {
  key: string
  month: string
  year: number
  monthIndex: number
  start: Date
  end: Date
}

export const getMonthlyBuckets = (
  monthsCount: number,
  now: Date = new Date(),
): MonthBucket[] => {
  const safeCount = Math.max(1, Math.min(24, monthsCount))
  const { year, month } = getKolkataWallClock(now)

  const buckets: MonthBucket[] = []
  for (let i = safeCount - 1; i >= 0; i--) {
    const targetMonthDate = new Date(Date.UTC(year, month - i, 1))
    const bYear = targetMonthDate.getUTCFullYear()
    const bMonth = targetMonthDate.getUTCMonth()

    const start = new Date(
      Date.UTC(bYear, bMonth, 1, 0, 0, 0, 0) - KOLKATA_OFFSET_MILLIS,
    )
    const end =
      i === 0
        ? now
        : new Date(
            Date.UTC(bYear, bMonth + 1, 0, 23, 59, 59, 999) -
              KOLKATA_OFFSET_MILLIS,
          )

    buckets.push({
      key: toMonthKey(bYear, bMonth),
      month: MONTH_NAMES[bMonth] ?? 'Jan',
      year: bYear,
      monthIndex: bMonth,
      start,
      end,
    })
  }

  return buckets
}

export const generateLeadRatioInsight = (params: {
  destinationName?: string | null
  totalLeads: number
  confirmedBookings: number
  cancelledLeads: number
}): string => {
  const { destinationName, totalLeads, confirmedBookings, cancelledLeads } =
    params

  if (totalLeads === 0) {
    return 'No inquiries have been recorded for this destination yet.'
  }

  const ratio = Math.round((confirmedBookings / totalLeads) * 1000) / 10

  if (!destinationName || destinationName.toLowerCase() === 'all') {
    return `Across all destination territories, ${ratio.toFixed(1)}% of incoming inquiries successfully convert into confirmed vendor bookings.`
  }

  if (cancelledLeads === 0 && confirmedBookings > 0) {
    return `${destinationName} tours achieve ${ratio.toFixed(1)}% booking ratio with zero cancellations.`
  }

  if (ratio >= 65) {
    return `${destinationName} leads have high conversion ratio (${ratio.toFixed(1)}%) with strong traveler demand.`
  }

  if (ratio >= 50) {
    return `${destinationName} territory shows steady conversion (${ratio.toFixed(1)}%) across bookings.`
  }

  return `${destinationName} leads convert at ${ratio.toFixed(1)}% with opportunity to optimize partner turnaround.`
}
