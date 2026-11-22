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
