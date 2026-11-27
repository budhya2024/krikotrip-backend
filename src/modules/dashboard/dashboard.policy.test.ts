import { describe, expect, it } from 'bun:test'
import {
  calculatePercentageChange,
  generateLeadRatioInsight,
  getMonthlyBuckets,
  getPeriodDateRanges,
} from './dashboard.policy'

const timeOf = (value: Date | null): number => {
  if (!value) {
    throw new Error('Expected a date')
  }
  return value.getTime()
}

describe('dashboard.policy', () => {
  const fixedNow = new Date('2026-11-24T12:00:00.000Z')

  it('calculates period date ranges for all', () => {
    const ranges = getPeriodDateRanges('all', fixedNow)
    expect(ranges.currentStart).toBeNull()
    expect(ranges.currentEnd).toEqual(fixedNow)
    expect(ranges.previousStart).toBeNull()
    expect(ranges.previousEnd).toBeNull()
  })

  it('calculates period date ranges for today', () => {
    const ranges = getPeriodDateRanges('today', fixedNow)
    expect(ranges.currentStart).toBeInstanceOf(Date)
    expect(ranges.currentEnd).toEqual(fixedNow)
    expect(ranges.previousStart).toBeInstanceOf(Date)
    expect(ranges.previousEnd).toBeInstanceOf(Date)
    expect(timeOf(ranges.previousStart)).toBeLessThan(timeOf(ranges.currentStart))
  })

  it('calculates period date ranges for week', () => {
    const ranges = getPeriodDateRanges('week', fixedNow)
    expect(ranges.currentStart).toBeInstanceOf(Date)
    expect(ranges.currentEnd).toEqual(fixedNow)
    expect(ranges.previousStart).toBeInstanceOf(Date)
    expect(ranges.previousEnd).toBeInstanceOf(Date)
    expect(timeOf(ranges.previousStart)).toBeLessThan(timeOf(ranges.currentStart))
  })

  it('calculates period date ranges for month', () => {
    const ranges = getPeriodDateRanges('month', fixedNow)
    expect(ranges.currentStart).toBeInstanceOf(Date)
    expect(ranges.currentEnd).toEqual(fixedNow)
    expect(ranges.previousStart).toBeInstanceOf(Date)
    expect(ranges.previousEnd).toBeInstanceOf(Date)
    expect(timeOf(ranges.previousEnd)).toBeLessThan(timeOf(ranges.currentStart))
  })

  it('calculates period date ranges for year', () => {
    const ranges = getPeriodDateRanges('year', fixedNow)
    expect(ranges.currentStart).toBeInstanceOf(Date)
    expect(ranges.currentEnd).toEqual(fixedNow)
    expect(ranges.previousStart).toBeInstanceOf(Date)
    expect(ranges.previousEnd).toBeInstanceOf(Date)
    expect(timeOf(ranges.previousEnd)).toBeLessThan(timeOf(ranges.currentStart))
  })

  it('computes percentage changes accurately', () => {
    expect(calculatePercentageChange(100, 50)).toBe(100)
    expect(calculatePercentageChange(50, 100)).toBe(-50)
    expect(calculatePercentageChange(1184, 1000)).toBe(18.4)
    expect(calculatePercentageChange(50, 0)).toBe(100)
    expect(calculatePercentageChange(0, 0)).toBe(0)
    expect(calculatePercentageChange(0, 50)).toBe(-100)
  })

  it('generates monthly buckets correctly for 6 months', () => {
    const buckets = getMonthlyBuckets(6, fixedNow)
    expect(buckets).toHaveLength(6)
    const novBucket = buckets[5]
    expect(novBucket).toBeDefined()
    expect(novBucket?.month).toBe('Nov')
    expect(novBucket?.year).toBe(2026)
    const junBucket = buckets[0]
    expect(junBucket).toBeDefined()
    expect(junBucket?.month).toBe('Jun')
    expect(junBucket?.year).toBe(2026)
    let previousStartTime = Number.NEGATIVE_INFINITY
    for (const bucket of buckets) {
      expect(bucket.start.getTime()).toBeGreaterThan(previousStartTime)
      previousStartTime = bucket.start.getTime()
    }
  })

  it('generates monthly buckets correctly for 12 months', () => {
    const buckets = getMonthlyBuckets(12, fixedNow)
    expect(buckets).toHaveLength(12)
    const b11 = buckets[11]
    const b0 = buckets[0]
    expect(b11).toBeDefined()
    expect(b11?.month).toBe('Nov')
    expect(b0).toBeDefined()
    expect(b0?.month).toBe('Dec')
    expect(b0?.year).toBe(2025)
  })

  it('generates proper insights for lead ratio', () => {
    expect(
      generateLeadRatioInsight({
        destinationName: null,
        totalLeads: 0,
        confirmedBookings: 0,
        cancelledLeads: 0,
      }),
    ).toBe('No inquiries have been recorded for this destination yet.')

    const allInsight = generateLeadRatioInsight({
      destinationName: 'All',
      totalLeads: 100,
      confirmedBookings: 64,
      cancelledLeads: 5,
    })
    expect(allInsight).toContain('64.0%')
    expect(allInsight).toContain('Across all destination territories')

    const zeroCancel = generateLeadRatioInsight({
      destinationName: 'Sundarban',
      totalLeads: 10,
      confirmedBookings: 8,
      cancelledLeads: 0,
    })
    expect(zeroCancel).toContain('Sundarban tours achieve 80.0% booking ratio')

    const highDemand = generateLeadRatioInsight({
      destinationName: 'Kashmir',
      totalLeads: 20,
      confirmedBookings: 14,
      cancelledLeads: 2,
    })
    expect(highDemand).toContain('high conversion ratio (70.0%)')

    const steadyDemand = generateLeadRatioInsight({
      destinationName: 'Kerala',
      totalLeads: 20,
      confirmedBookings: 11,
      cancelledLeads: 2,
    })
    expect(steadyDemand).toContain('shows steady conversion (55.0%)')

    const lowDemand = generateLeadRatioInsight({
      destinationName: 'Goa',
      totalLeads: 20,
      confirmedBookings: 6,
      cancelledLeads: 4,
    })
    expect(lowDemand).toContain('convert at 30.0%')
  })
})
