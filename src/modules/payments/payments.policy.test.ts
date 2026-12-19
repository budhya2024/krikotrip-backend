import { describe, expect, it } from 'bun:test'
import { formatReceiptNumber } from '@/shared/ids'
import {
  allocatePlan,
  assertEntryEditable,
  assertFinalPriceCoversReceived,
  assertPaymentAllowed,
  assertReceivedAtNotInFuture,
  assertRefundAllowed,
  assertValidPlan,
  assertVendorCollectionAllowed,
  assertVoidKeepsLedgerValid,
  balanceDuePaise,
  canEditEntry,
  computeLedgerTotals,
  computeVendorSettlement,
  derivePaymentStatus,
  editableUntilFrom,
  isPlanOutOfBalance,
  nextDueItem,
  suggestedPayoutPaise,
  type LedgerEntryFacts,
  type PlanItemFacts,
  type TripTimeline,
} from './payments.policy'

const payment = (amountPaise: number, status: LedgerEntryFacts['status'] = 'confirmed'): LedgerEntryFacts => ({
  kind: 'payment',
  amountPaise,
  status,
})
const refund = (amountPaise: number, status: LedgerEntryFacts['status'] = 'confirmed'): LedgerEntryFacts => ({
  kind: 'refund',
  amountPaise,
  status,
})

const emptyTotals = computeLedgerTotals([])

describe('payment ledger totals and status (M20-B2)', () => {
  it('counts only confirmed entries toward received and pending vendor entries separately', () => {
    const totals = computeLedgerTotals([
      payment(10_000),
      payment(5_000, 'pending'),
      payment(7_000, 'rejected'),
      payment(3_000, 'void'),
      refund(2_000),
      refund(1_000, 'void'),
    ])
    expect(totals).toEqual({ paymentsPaise: 10_000, refundsPaise: 2_000, receivedPaise: 8_000, pendingPaise: 5_000 })
  })

  it('derives unpaid, partially paid, paid and refunded', () => {
    expect(derivePaymentStatus(emptyTotals, 50_000)).toBe('unpaid')
    expect(derivePaymentStatus(computeLedgerTotals([payment(10_000)]), null)).toBe('partially_paid')
    expect(derivePaymentStatus(computeLedgerTotals([payment(10_000)]), 50_000)).toBe('partially_paid')
    expect(derivePaymentStatus(computeLedgerTotals([payment(50_000)]), 50_000)).toBe('paid')
    expect(derivePaymentStatus(computeLedgerTotals([payment(50_000), refund(50_000)]), 50_000)).toBe('refunded')
    expect(derivePaymentStatus(computeLedgerTotals([payment(5_000, 'pending')]), 50_000)).toBe('unpaid')
  })

  it('reports the balance only once a price is set', () => {
    expect(balanceDuePaise(null, 10_000)).toBeNull()
    expect(balanceDuePaise(50_000, 10_000)).toBe(40_000)
  })
})

describe('recording rules (M20-B2)', () => {
  it('allows an advance before the price is set', () => {
    expect(() =>
      assertPaymentAllowed({ enquiryStatus: 'pending', finalPricePaise: null, totals: emptyTotals, amountPaise: 999_999 }),
    ).not.toThrow()
  })

  it('refuses payments on a cancelled booking', () => {
    expect(() =>
      assertPaymentAllowed({ enquiryStatus: 'cancelled', finalPricePaise: 50_000, totals: emptyTotals, amountPaise: 1 }),
    ).toThrow('only take refunds')
  })

  it('refuses a payment above the balance, counting pending vendor entries', () => {
    const totals = computeLedgerTotals([payment(30_000), payment(10_000, 'pending')])
    expect(() =>
      assertPaymentAllowed({ enquiryStatus: 'confirmed', finalPricePaise: 50_000, totals, amountPaise: 10_000 }),
    ).not.toThrow()
    expect(() =>
      assertPaymentAllowed({ enquiryStatus: 'confirmed', finalPricePaise: 50_000, totals, amountPaise: 10_001 }),
    ).toThrow('more than the balance')
  })

  it('ignores the entry being edited when checking the balance', () => {
    const totals = computeLedgerTotals([payment(50_000)])
    expect(() =>
      assertPaymentAllowed({
        enquiryStatus: 'completed',
        finalPricePaise: 50_000,
        totals,
        amountPaise: 45_000,
        replacedAmountPaise: 50_000,
      }),
    ).not.toThrow()
  })

  it('refuses a refund above the amount received', () => {
    const totals = computeLedgerTotals([payment(20_000), refund(5_000)])
    expect(() => assertRefundAllowed({ totals, amountPaise: 15_000 })).not.toThrow()
    expect(() => assertRefundAllowed({ totals, amountPaise: 15_001 })).toThrow('cannot be more than')
  })

  it('refuses voiding a payment that the refunds depend on', () => {
    const totals = computeLedgerTotals([payment(20_000), payment(10_000), refund(15_000)])
    expect(() => assertVoidKeepsLedgerValid(totals, payment(10_000))).not.toThrow()
    expect(() => assertVoidKeepsLedgerValid(totals, payment(20_000))).toThrow('Void the refund first')
    expect(() => assertVoidKeepsLedgerValid(totals, refund(15_000))).not.toThrow()
  })

  it('refuses a final price below the money already received', () => {
    expect(() => assertFinalPriceCoversReceived(40_000, 40_000)).not.toThrow()
    expect(() => assertFinalPriceCoversReceived(39_999, 40_000)).toThrow('Record a refund first')
  })

  it('refuses payment dates in the future', () => {
    const now = new Date('2026-12-20T10:00:00Z')
    expect(() => assertReceivedAtNotInFuture(new Date('2026-12-20T09:00:00Z'), now)).not.toThrow()
    expect(() => assertReceivedAtNotInFuture(new Date('2026-12-21T09:00:00Z'), now)).toThrow('future')
  })

  it('formats receipt numbers by business month', () => {
    expect(formatReceiptNumber(new Date('2026-11-30T20:00:00Z'), 42)).toBe('RCP-2612-000042')
  })
})

describe('10-minute edit window (M20-B2)', () => {
  const recordedAt = new Date('2026-12-20T10:00:00.000Z')
  const entry = { recordedByUserId: 'user-a', editableUntil: editableUntilFrom(recordedAt), status: 'confirmed' as const }
  const at = (minutes: number, seconds = 0) => new Date(recordedAt.getTime() + (minutes * 60 + seconds) * 1000)

  it('allows the recorder to edit until 9:59 and locks at 10:00', () => {
    expect(canEditEntry(entry, 'user-a', at(9, 59))).toBe(true)
    expect(() => assertEntryEditable(entry, 'user-a', at(9, 59))).not.toThrow()
    expect(canEditEntry(entry, 'user-a', at(10))).toBe(false)
    expect(() => assertEntryEditable(entry, 'user-a', at(10))).toThrow('within 10 minutes')
  })

  it('never lets another user edit', () => {
    expect(canEditEntry(entry, 'user-b', at(1))).toBe(false)
    expect(() => assertEntryEditable(entry, 'user-b', at(1))).toThrow('Only the person who recorded')
  })

  it('locks reviewed, rejected and void entries', () => {
    expect(() => assertEntryEditable({ ...entry, reviewedAt: at(1) }, 'user-a', at(2))).toThrow('reviewed')
    expect(() => assertEntryEditable({ ...entry, status: 'void' }, 'user-a', at(2))).toThrow('void entry')
    expect(() => assertEntryEditable({ ...entry, status: 'rejected' }, 'user-a', at(2))).toThrow('rejected entry')
  })
})

describe('payment plans (M20-B2)', () => {
  const item = (amountPaise: number, overrides: Partial<PlanItemFacts> = {}): PlanItemFacts => ({
    label: 'Part',
    amountPaise,
    dueOn: 'date',
    dueDate: '2026-12-25',
    collector: 'agency',
    ...overrides,
  })

  it('accepts a plan that adds up to the final price', () => {
    expect(() =>
      assertValidPlan({ items: [item(20_000), item(30_000)], finalPricePaise: 50_000, vendorCollectionAllowed: false }),
    ).not.toThrow()
    expect(() => assertValidPlan({ items: [], finalPricePaise: null, vendorCollectionAllowed: false })).not.toThrow()
  })

  it('refuses plans that do not add up, lack a price, or misuse due dates and vendor parts', () => {
    expect(() =>
      assertValidPlan({ items: [item(20_000)], finalPricePaise: 50_000, vendorCollectionAllowed: false }),
    ).toThrow('adds up to')
    expect(() => assertValidPlan({ items: [item(20_000)], finalPricePaise: null, vendorCollectionAllowed: false })).toThrow(
      'Set the final price',
    )
    expect(() =>
      assertValidPlan({
        items: [item(50_000, { dueOn: 'trip_start', dueDate: '2026-12-25' })],
        finalPricePaise: 50_000,
        vendorCollectionAllowed: false,
      }),
    ).toThrow('due date')
    expect(() =>
      assertValidPlan({
        items: [item(50_000, { dueOn: 'trip_start', dueDate: null, collector: 'vendor' })],
        finalPricePaise: 50_000,
        vendorCollectionAllowed: false,
      }),
    ).toThrow('Allow vendor collection')
  })

  it('flags a plan that no longer matches a changed price', () => {
    expect(isPlanOutOfBalance([item(50_000)], 50_000)).toBe(false)
    expect(isPlanOutOfBalance([item(50_000)], 60_000)).toBe(true)
    expect(isPlanOutOfBalance([], 60_000)).toBe(false)
  })

  it('applies received money in order and dates each unpaid part', () => {
    const timeline: TripTimeline = {
      today: '2026-12-20',
      travelDate: '2026-12-28',
      returnDate: '2027-01-02',
      tripStarted: false,
      tripCompleted: false,
    }
    const plan = [
      item(15_000, { label: 'Advance', dueDate: '2026-12-18' }),
      item(20_000, { label: 'On arrival', dueOn: 'trip_start', dueDate: null }),
      item(10_000, { label: 'Final', dueOn: 'trip_end', dueDate: null }),
    ]
    const allocated = allocatePlan(plan, 20_000, timeline)
    expect(allocated.map(({ paidPaise, status }) => ({ paidPaise, status }))).toEqual([
      { paidPaise: 15_000, status: 'paid' },
      { paidPaise: 5_000, status: 'partly_paid' },
      { paidPaise: 0, status: 'upcoming' },
    ])
    expect(nextDueItem(allocated)?.item.label).toBe('On arrival')

    const unpaid = allocatePlan(plan, 0, timeline)
    expect(unpaid[0]?.status).toBe('overdue')

    const ongoing = allocatePlan(plan, 15_000, { ...timeline, today: '2026-12-29', tripStarted: true })
    expect(ongoing.map((entry) => entry.status)).toEqual(['paid', 'overdue', 'due'])

    const completed = allocatePlan(plan, 35_000, { ...timeline, today: '2027-01-03', tripCompleted: true })
    expect(completed.map((entry) => entry.status)).toEqual(['paid', 'paid', 'overdue'])
    expect(nextDueItem(allocatePlan(plan, 45_000, timeline))).toBeNull()
  })
})

describe('vendor collection and settlement (M20-B2)', () => {
  it('requires the switch and a confirmed or completed booking', () => {
    expect(() => assertVendorCollectionAllowed({ vendorCollectionAllowed: false, enquiryStatus: 'confirmed' })).toThrow(
      'not allowed you',
    )
    expect(() => assertVendorCollectionAllowed({ vendorCollectionAllowed: true, enquiryStatus: 'cancelled' })).toThrow(
      'cancelled booking',
    )
    expect(() => assertVendorCollectionAllowed({ vendorCollectionAllowed: true, enquiryStatus: 'completed' })).not.toThrow()
  })

  it('nets cash held against the vendor share', () => {
    expect(
      computeVendorSettlement({
        completedSharePaise: 30_000,
        payoutsPaidPaise: 0,
        collectedPaise: 30_000,
        refundedByVendorPaise: 0,
        handedOverPaise: 0,
      }),
    ).toEqual({ cashHeldPaise: 30_000, owedToVendorPaise: 0 })
    expect(
      computeVendorSettlement({
        completedSharePaise: 30_000,
        payoutsPaidPaise: 0,
        collectedPaise: 50_000,
        refundedByVendorPaise: 0,
        handedOverPaise: 10_000,
      }),
    ).toEqual({ cashHeldPaise: 40_000, owedToVendorPaise: -10_000 })
  })

  it('suggests a payout of the share minus cash kept and payouts already paid', () => {
    expect(suggestedPayoutPaise({ sharePaise: 30_000, cashKeptPaise: 20_000, payoutsPaidPaise: 0 })).toBe(10_000)
    expect(suggestedPayoutPaise({ sharePaise: 30_000, cashKeptPaise: 40_000, payoutsPaidPaise: 0 })).toBe(0)
    expect(suggestedPayoutPaise({ sharePaise: null, cashKeptPaise: 0, payoutsPaidPaise: 0 })).toBe(0)
  })
})
