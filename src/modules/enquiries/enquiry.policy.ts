import { AppError } from '@/shared/errors'

export type EnquiryStatus =
  | 'new'
  | 'pending'
  | 'in_progress'
  | 'confirmed'
  | 'completed'
  | 'cancelled'

export type EnquirySource =
  | 'package_booking'
  | 'callback_request'
  | 'hero_search'
  | 'admin'
  | 'chatbot'

export type EnquiryActorType = 'customer' | 'super_admin' | 'system' | 'vendor'

export const ALLOWED_TRANSITIONS: Record<EnquiryStatus, readonly EnquiryStatus[]> = {
  new: ['pending', 'in_progress', 'cancelled'],
  pending: ['in_progress', 'confirmed', 'cancelled'],
  in_progress: ['pending', 'confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
} as const

export const canTransition = (from: EnquiryStatus, to: EnquiryStatus): boolean => {
  if (from === to) return false
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false
}

export const getAllowedTransitions = (status: EnquiryStatus): EnquiryStatus[] => {
  return [...(ALLOWED_TRANSITIONS[status] ?? [])]
}

export const assertValidTransition = (
  from: EnquiryStatus,
  to: EnquiryStatus,
  cancelReason?: string | null,
): void => {
  if (!canTransition(from, to)) {
    throw new AppError(
      'BAD_REQUEST',
      `Invalid enquiry status transition from '${from}' to '${to}'`,
    )
  }

  if (to === 'cancelled' && (!cancelReason || !cancelReason.trim())) {
    throw new AppError('BAD_REQUEST', 'Cancellation reason is required when cancelling an enquiry')
  }
}

export interface StatusSideEffects {
  shouldCommitCoupon: boolean
  shouldReleaseCoupon: boolean
  shouldCommitLoyalty: boolean
  shouldReleaseLoyalty: boolean
  shouldEarnLoyalty: boolean
  requiresCancelReason: boolean
  setsConfirmedAt: boolean
  setsCompletedAt: boolean
  setsCancelledAt: boolean
}

export const resolveStatusSideEffects = (
  _from: EnquiryStatus,
  to: EnquiryStatus,
): StatusSideEffects => {
  return {
    shouldCommitCoupon: to === 'confirmed',
    shouldReleaseCoupon: to === 'cancelled',
    shouldCommitLoyalty: to === 'confirmed',
    shouldReleaseLoyalty: to === 'cancelled',
    shouldEarnLoyalty: to === 'completed',
    requiresCancelReason: to === 'cancelled',
    setsConfirmedAt: to === 'confirmed',
    setsCompletedAt: to === 'completed',
    setsCancelledAt: to === 'cancelled',
  }
}

export interface CustomerEstimateInput {
  unitPricePaise: number
  travellers: number
  couponDiscountPaise?: number
  loyaltyPointsToRedeem?: number
  pointValuePaise?: number
  redeemMaxPercentOfOrder?: number
}

export interface CustomerEstimateResult {
  unitPricePaise: number
  travellers: number
  estimatePaise: number
  couponDiscountPaise: number
  loyaltyPointsReserved: number
  loyaltyDiscountPaise: number
  finalEstimatePaise: number
}

export const calculateCustomerEstimate = (
  input: CustomerEstimateInput,
): CustomerEstimateResult => {
  const travellers = Math.max(1, Math.min(50, input.travellers))
  const estimatePaise = Math.max(0, input.unitPricePaise * travellers)

  const couponDiscountPaise = Math.min(
    estimatePaise,
    Math.max(0, input.couponDiscountPaise ?? 0),
  )

  const remainingAfterCoupon = Math.max(0, estimatePaise - couponDiscountPaise)
  const pointValue = Math.max(1, input.pointValuePaise ?? 100)
  const maxPercent = Math.min(100, Math.max(1, input.redeemMaxPercentOfOrder ?? 100))
  const maxLoyaltyDiscountPaise = Math.round((remainingAfterCoupon * maxPercent) / 100)

  let loyaltyDiscountPaise = 0
  let loyaltyPointsReserved = 0

  if (input.loyaltyPointsToRedeem && input.loyaltyPointsToRedeem > 0) {
    const rawLoyaltyValuePaise = input.loyaltyPointsToRedeem * pointValue
    const cappedDiscount = Math.min(rawLoyaltyValuePaise, maxLoyaltyDiscountPaise)
    loyaltyPointsReserved = Math.floor(cappedDiscount / pointValue)
    loyaltyDiscountPaise = loyaltyPointsReserved * pointValue
  }

  const finalEstimatePaise = Math.max(
    0,
    estimatePaise - couponDiscountPaise - loyaltyDiscountPaise,
  )

  return {
    unitPricePaise: input.unitPricePaise,
    travellers,
    estimatePaise,
    couponDiscountPaise,
    loyaltyPointsReserved,
    loyaltyDiscountPaise,
    finalEstimatePaise,
  }
}

export interface AdminQuoteInput {
  baseCostPaise: number
  markupPercent: number
  taxPercent: number
  discountPaise?: number
}

export interface AdminQuoteResult {
  baseCostPaise: number
  markupPercent: number
  subtotalPaise: number
  taxPercent: number
  taxPaise: number
  discountPaise: number
  finalPricePaise: number
  vendorPayoutPaise: number
  agencyMarginPaise: number
}

export const calculateAdminQuote = (input: AdminQuoteInput): AdminQuoteResult => {
  const base = Math.max(0, Math.round(input.baseCostPaise))
  const markupPct = Math.max(0, input.markupPercent)
  const subtotal = Math.round(base * (1 + markupPct / 100))
  const taxPct = Math.max(0, input.taxPercent)
  const tax = Math.round(subtotal * (taxPct / 100))
  const discount = Math.max(0, Math.round(input.discountPaise ?? 0))
  const finalPrice = Math.max(0, subtotal + tax - discount)
  const margin = finalPrice - base - tax
  const vendorPayout = base

  return {
    baseCostPaise: base,
    markupPercent: markupPct,
    subtotalPaise: subtotal,
    taxPercent: taxPct,
    taxPaise: tax,
    discountPaise: discount,
    finalPricePaise: finalPrice,
    vendorPayoutPaise: vendorPayout,
    agencyMarginPaise: margin,
  }
}

export type EnquiryPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'refunded'

export const isClosedEnquiryStatus = (status: EnquiryStatus): boolean =>
  status === 'completed' || status === 'cancelled'

const formatRupees = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN')}`

export const assertPricingAllowed = (
  status: EnquiryStatus,
  discountPaise: number,
  customerSavingsPaise: number,
): void => {
  if (isClosedEnquiryStatus(status)) {
    throw new AppError('BAD_REQUEST', `Pricing cannot be changed on a ${status} enquiry`)
  }
  if (discountPaise < customerSavingsPaise) {
    throw new AppError(
      'BAD_REQUEST',
      `Discount must include the customer's coupon and loyalty savings of ${formatRupees(customerSavingsPaise)}`,
    )
  }
}

export const assertValidPayment = (input: {
  enquiryStatus: EnquiryStatus
  paymentStatus: EnquiryPaymentStatus
  amountPaidPaise: number
  finalPricePaise: number | null
}): void => {
  const { enquiryStatus, paymentStatus, amountPaidPaise, finalPricePaise } = input

  if (enquiryStatus === 'cancelled' && (paymentStatus === 'paid' || paymentStatus === 'partially_paid')) {
    throw new AppError('BAD_REQUEST', 'A cancelled enquiry can only be unpaid or refunded')
  }
  if (paymentStatus === 'unpaid') {
    if (amountPaidPaise !== 0) {
      throw new AppError('BAD_REQUEST', 'An unpaid enquiry must have no amount paid')
    }
    return
  }
  if (finalPricePaise === null || finalPricePaise <= 0) {
    throw new AppError('BAD_REQUEST', 'Set the final price before recording a payment')
  }
  if (amountPaidPaise > finalPricePaise) {
    throw new AppError('BAD_REQUEST', `Amount paid cannot exceed the final price of ${formatRupees(finalPricePaise)}`)
  }
  if (paymentStatus === 'paid' && amountPaidPaise !== finalPricePaise) {
    throw new AppError('BAD_REQUEST', `A fully paid enquiry must have ${formatRupees(finalPricePaise)} paid`)
  }
  if (paymentStatus === 'partially_paid' && (amountPaidPaise <= 0 || amountPaidPaise >= finalPricePaise)) {
    throw new AppError('BAD_REQUEST', 'A partial payment must be more than zero and less than the final price')
  }
}

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/

export const isValidIsoDate = (value: string): boolean => {
  if (!isoDatePattern.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export const isTodayOrLater = (value: string, now: Date): boolean =>
  value >= now.toISOString().slice(0, 10)

export interface EstimateSnapshot {
  unitPricePaise: number | null
  baseCostPaise: number | null
  couponDiscountPaise: number
  loyaltyDiscountPaise: number
}

export const recalculateEstimateForTravellers = (
  snapshot: EstimateSnapshot,
  travellers: number,
): { travellers: number; estimatePaise?: number; finalPricePaise?: number } => {
  if (snapshot.baseCostPaise !== null || snapshot.unitPricePaise === null) {
    return { travellers }
  }
  const estimatePaise = snapshot.unitPricePaise * travellers
  return {
    travellers,
    estimatePaise,
    finalPricePaise: Math.max(0, estimatePaise - snapshot.couponDiscountPaise - snapshot.loyaltyDiscountPaise),
  }
}

export const assertValidTravellerSplit = (input: {
  travellers: number
  adults: number | null
  children: number | null
}): void => {
  if (input.adults === null || input.children === null) return
  if (input.adults + input.children !== input.travellers) {
    throw new AppError('BAD_REQUEST', 'Adults and children must add up to the number of travellers')
  }
}

export const assertReturnNotBeforeTravel = (travelDate: string | null, returnDate: string | null): void => {
  if (travelDate && returnDate && returnDate < travelDate) {
    throw new AppError('BAD_REQUEST', 'The return date cannot be before the travel date')
  }
}
