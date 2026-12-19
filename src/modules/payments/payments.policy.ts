import type { EnquiryPaymentStatus, EnquiryStatus } from '@/db/schema/enquiries'
import type {
  EnquiryPaymentEntryStatus,
  EnquiryPaymentKind,
  PaymentDueOn,
  PaymentParty,
} from '@/db/schema/payments'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'

export const PAYMENT_EDIT_WINDOW_MS = 10 * 60 * 1000
export const MAX_PLAN_ITEMS = 12

export type PlanItemStatus = 'paid' | 'partly_paid' | 'overdue' | 'due' | 'upcoming'

export interface LedgerEntryFacts {
  kind: EnquiryPaymentKind
  amountPaise: number
  status: EnquiryPaymentEntryStatus
}

export interface LedgerTotals {
  paymentsPaise: number
  refundsPaise: number
  receivedPaise: number
  pendingPaise: number
}

const sumAmounts = (entries: readonly LedgerEntryFacts[], predicate: (entry: LedgerEntryFacts) => boolean) =>
  entries.filter(predicate).reduce((total, entry) => total + entry.amountPaise, 0)

export const computeLedgerTotals = (entries: readonly LedgerEntryFacts[]): LedgerTotals => {
  const paymentsPaise = sumAmounts(entries, (entry) => entry.status === 'confirmed' && entry.kind === 'payment')
  const refundsPaise = sumAmounts(entries, (entry) => entry.status === 'confirmed' && entry.kind === 'refund')
  const pendingPaise = sumAmounts(entries, (entry) => entry.status === 'pending' && entry.kind === 'payment')
  return { paymentsPaise, refundsPaise, receivedPaise: paymentsPaise - refundsPaise, pendingPaise }
}

export const derivePaymentStatus = (totals: LedgerTotals, finalPricePaise: number | null): EnquiryPaymentStatus => {
  if (totals.receivedPaise <= 0) {
    return totals.refundsPaise > 0 ? 'refunded' : 'unpaid'
  }
  if (finalPricePaise !== null && finalPricePaise > 0 && totals.receivedPaise >= finalPricePaise) {
    return 'paid'
  }
  return 'partially_paid'
}

export const balanceDuePaise = (finalPricePaise: number | null, receivedPaise: number): number | null =>
  finalPricePaise === null ? null : finalPricePaise - receivedPaise

export const assertPaymentAllowed = (input: {
  enquiryStatus: EnquiryStatus
  finalPricePaise: number | null
  totals: LedgerTotals
  amountPaise: number
  replacedAmountPaise?: number
}): void => {
  if (input.enquiryStatus === 'cancelled') {
    throw new AppError('BAD_REQUEST', 'A cancelled booking can only take refunds')
  }
  if (input.finalPricePaise === null) return
  const committedPaise = input.totals.receivedPaise + input.totals.pendingPaise - (input.replacedAmountPaise ?? 0)
  const remainingPaise = Math.max(0, input.finalPricePaise - committedPaise)
  if (input.amountPaise > remainingPaise) {
    throw new AppError('BAD_REQUEST', `Amount is more than the balance of ${formatInr(remainingPaise)}`)
  }
}

export const assertRefundAllowed = (input: {
  totals: LedgerTotals
  amountPaise: number
  replacedAmountPaise?: number
}): void => {
  const refundablePaise = input.totals.receivedPaise + (input.replacedAmountPaise ?? 0)
  if (input.amountPaise > refundablePaise) {
    throw new AppError('BAD_REQUEST', `A refund cannot be more than the ${formatInr(Math.max(0, refundablePaise))} received`)
  }
}

export const assertVoidKeepsLedgerValid = (totals: LedgerTotals, entry: LedgerEntryFacts): void => {
  if (entry.kind === 'payment' && totals.receivedPaise - entry.amountPaise < 0) {
    throw new AppError('BAD_REQUEST', 'Void the refund first: refunds would be more than the payments left')
  }
}

export const assertFinalPriceCoversReceived = (finalPricePaise: number, receivedPaise: number): void => {
  if (finalPricePaise < receivedPaise) {
    throw new AppError(
      'BAD_REQUEST',
      `The final price cannot be below the ${formatInr(receivedPaise)} already received. Record a refund first`,
    )
  }
}

export const editableUntilFrom = (createdAt: Date): Date => new Date(createdAt.getTime() + PAYMENT_EDIT_WINDOW_MS)

export interface EditableEntryFacts {
  recordedByUserId: string | null
  editableUntil: Date
  status: EnquiryPaymentEntryStatus
  reviewedAt?: Date | null
}

export const isWithinEditWindow = (editableUntil: Date, now: Date): boolean => now.getTime() < editableUntil.getTime()

export const canEditEntry = (entry: EditableEntryFacts, userId: string, now: Date): boolean =>
  entry.recordedByUserId === userId &&
  (entry.status === 'confirmed' || entry.status === 'pending') &&
  !entry.reviewedAt &&
  isWithinEditWindow(entry.editableUntil, now)

export const assertEntryEditable = (entry: EditableEntryFacts, userId: string, now: Date): void => {
  if (entry.recordedByUserId !== userId) {
    throw new AppError('FORBIDDEN', 'Only the person who recorded this entry can change it')
  }
  if (entry.status !== 'confirmed' && entry.status !== 'pending') {
    throw new AppError('CONFLICT', `A ${entry.status} entry cannot be changed`, { reason: 'payment_locked' })
  }
  if (entry.reviewedAt) {
    throw new AppError('CONFLICT', 'This entry has been reviewed and is locked', { reason: 'payment_locked' })
  }
  if (!isWithinEditWindow(entry.editableUntil, now)) {
    throw new AppError('CONFLICT', 'Entries can only be changed within 10 minutes of recording them', {
      reason: 'payment_locked',
    })
  }
}

export interface PlanItemFacts {
  label: string
  amountPaise: number
  dueOn: PaymentDueOn
  dueDate: string | null
  collector: PaymentParty
}

export const planTotalPaise = (items: readonly PlanItemFacts[]): number =>
  items.reduce((total, item) => total + item.amountPaise, 0)

export const isPlanOutOfBalance = (items: readonly PlanItemFacts[], finalPricePaise: number | null): boolean =>
  items.length > 0 && finalPricePaise !== null && planTotalPaise(items) !== finalPricePaise

export const assertValidPlan = (input: {
  items: readonly PlanItemFacts[]
  finalPricePaise: number | null
  vendorCollectionAllowed: boolean
}): void => {
  if (input.items.length > MAX_PLAN_ITEMS) {
    throw new AppError('BAD_REQUEST', `A payment plan can have at most ${MAX_PLAN_ITEMS} parts`)
  }
  for (const item of input.items) {
    if ((item.dueOn === 'date') !== (item.dueDate !== null)) {
      throw new AppError('BAD_REQUEST', `"${item.label}" needs a due date only when it is due on a date`)
    }
    if (item.collector === 'vendor' && !input.vendorCollectionAllowed) {
      throw new AppError('BAD_REQUEST', 'Allow vendor collection on this booking before giving a part to the vendor')
    }
  }
  if (input.items.length > 0 && input.finalPricePaise === null) {
    throw new AppError('BAD_REQUEST', 'Set the final price before adding a payment plan')
  }
  if (isPlanOutOfBalance(input.items, input.finalPricePaise)) {
    throw new AppError(
      'BAD_REQUEST',
      `The plan adds up to ${formatInr(planTotalPaise(input.items))}, but the final price is ${formatInr(input.finalPricePaise ?? 0)}`,
    )
  }
}

export interface TripTimeline {
  today: string
  travelDate: string | null
  returnDate: string | null
  tripStarted: boolean
  tripCompleted: boolean
}

const compareDates = (date: string | null, today: string): 'past' | 'today' | 'future' | 'unknown' => {
  if (!date) return 'unknown'
  if (date < today) return 'past'
  return date === today ? 'today' : 'future'
}

const unpaidStatusFor = (item: PlanItemFacts, timeline: TripTimeline): PlanItemStatus => {
  switch (item.dueOn) {
    case 'date': {
      const position = compareDates(item.dueDate, timeline.today)
      return position === 'past' ? 'overdue' : position === 'today' ? 'due' : 'upcoming'
    }
    case 'trip_start': {
      const position = compareDates(timeline.travelDate, timeline.today)
      if (timeline.tripCompleted || position === 'past') return 'overdue'
      return timeline.tripStarted || position === 'today' ? 'due' : 'upcoming'
    }
    case 'trip_end': {
      const position = compareDates(timeline.returnDate, timeline.today)
      if (timeline.tripCompleted || position === 'past') return 'overdue'
      return timeline.tripStarted || position === 'today' ? 'due' : 'upcoming'
    }
  }
}

export interface AllocatedPlanItem<T extends PlanItemFacts> {
  item: T
  paidPaise: number
  status: PlanItemStatus
}

export const allocatePlan = <T extends PlanItemFacts>(
  items: readonly T[],
  receivedPaise: number,
  timeline: TripTimeline,
): AllocatedPlanItem<T>[] => {
  let remainingPaise = Math.max(0, receivedPaise)
  return items.map((item) => {
    const paidPaise = Math.min(item.amountPaise, remainingPaise)
    remainingPaise -= paidPaise
    if (paidPaise === item.amountPaise) return { item, paidPaise, status: 'paid' }
    const unpaidStatus = unpaidStatusFor(item, timeline)
    const status = paidPaise > 0 && unpaidStatus === 'upcoming' ? 'partly_paid' : unpaidStatus
    return { item, paidPaise, status }
  })
}

export const nextDueItem = <T extends PlanItemFacts>(allocated: readonly AllocatedPlanItem<T>[]) =>
  allocated.find((entry) => entry.status !== 'paid') ?? null

export interface VendorSettlementFacts {
  completedSharePaise: number
  payoutsPaidPaise: number
  collectedPaise: number
  refundedByVendorPaise: number
  handedOverPaise: number
}

export const computeVendorSettlement = (facts: VendorSettlementFacts) => {
  const cashHeldPaise = facts.collectedPaise - facts.refundedByVendorPaise - facts.handedOverPaise
  return {
    cashHeldPaise,
    owedToVendorPaise: facts.completedSharePaise - facts.payoutsPaidPaise - cashHeldPaise,
  }
}

export const suggestedPayoutPaise = (input: {
  sharePaise: number | null
  cashKeptPaise: number
  payoutsPaidPaise: number
}): number => Math.max(0, (input.sharePaise ?? 0) - input.cashKeptPaise - input.payoutsPaidPaise)

export const assertVendorCollectionAllowed = (input: {
  vendorCollectionAllowed: boolean
  enquiryStatus: EnquiryStatus
}): void => {
  if (!input.vendorCollectionAllowed) {
    throw new AppError('FORBIDDEN', 'KrikoTrip has not allowed you to collect payments on this booking')
  }
  if (input.enquiryStatus !== 'confirmed' && input.enquiryStatus !== 'completed') {
    throw new AppError('CONFLICT', `Payments cannot be collected on a ${input.enquiryStatus} booking`)
  }
}

export const assertReceivedAtNotInFuture = (receivedAt: Date, now: Date): void => {
  if (receivedAt.getTime() > now.getTime() + 60 * 1000) {
    throw new AppError('BAD_REQUEST', 'The payment date cannot be in the future')
  }
}
