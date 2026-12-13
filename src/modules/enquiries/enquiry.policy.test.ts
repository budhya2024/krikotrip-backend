import { describe, expect, it } from 'bun:test'
import {
  assertValidTransition,
  calculateAdminQuote,
  calculateCustomerEstimate,
  canTransition,
  getAllowedTransitions,
  resolveStatusSideEffects,
  assertPricingAllowed,
  assertValidPayment,
  isTodayOrLater,
  isValidIsoDate,
  recalculateEstimateForTravellers,
  assertReturnNotBeforeTravel,
  assertValidTravellerSplit,
} from './enquiry.policy'

describe('Enquiry State Machine & Pricing Policy (M13-B1)', () => {
  it('defines correct transitions from new status', () => {
    expect(getAllowedTransitions('new')).toEqual(['pending', 'in_progress', 'cancelled'])
    expect(canTransition('new', 'pending')).toBe(true)
    expect(canTransition('new', 'in_progress')).toBe(true)
    expect(canTransition('new', 'cancelled')).toBe(true)
    expect(canTransition('new', 'confirmed')).toBe(false)
    expect(canTransition('new', 'completed')).toBe(false)
    expect(canTransition('new', 'new')).toBe(false)
  })

  it('defines correct transitions from pending status', () => {
    expect(getAllowedTransitions('pending')).toEqual(['in_progress', 'confirmed', 'cancelled'])
    expect(canTransition('pending', 'in_progress')).toBe(true)
    expect(canTransition('pending', 'confirmed')).toBe(true)
    expect(canTransition('pending', 'cancelled')).toBe(true)
    expect(canTransition('pending', 'new')).toBe(false)
    expect(canTransition('pending', 'completed')).toBe(false)
  })

  it('defines correct transitions from in_progress status', () => {
    expect(getAllowedTransitions('in_progress')).toEqual(['pending', 'confirmed', 'cancelled'])
    expect(canTransition('in_progress', 'pending')).toBe(true)
    expect(canTransition('in_progress', 'confirmed')).toBe(true)
    expect(canTransition('in_progress', 'cancelled')).toBe(true)
    expect(canTransition('in_progress', 'new')).toBe(false)
  })

  it('defines correct transitions from confirmed status', () => {
    expect(getAllowedTransitions('confirmed')).toEqual(['completed', 'cancelled'])
    expect(canTransition('confirmed', 'completed')).toBe(true)
    expect(canTransition('confirmed', 'cancelled')).toBe(true)
    expect(canTransition('confirmed', 'pending')).toBe(false)
    expect(canTransition('confirmed', 'in_progress')).toBe(false)
  })

  it('treats completed and cancelled as terminal statuses', () => {
    expect(getAllowedTransitions('completed')).toEqual([])
    expect(getAllowedTransitions('cancelled')).toEqual([])
    expect(canTransition('completed', 'confirmed')).toBe(false)
    expect(canTransition('cancelled', 'new')).toBe(false)
  })

  it('assertValidTransition validates allowed transitions and rejects invalid', () => {
    expect(() => assertValidTransition('new', 'pending')).not.toThrow()
    expect(() => assertValidTransition('new', 'confirmed')).toThrow()
    expect(() => assertValidTransition('completed', 'pending')).toThrow()
  })

  it('assertValidTransition requires cancellation reason when transitioning to cancelled', () => {
    expect(() => assertValidTransition('pending', 'cancelled', 'Customer changed plans')).not.toThrow()
    expect(() => assertValidTransition('pending', 'cancelled', '')).toThrow()
    expect(() => assertValidTransition('pending', 'cancelled', undefined)).toThrow()
  })

  it('resolves side effects for confirmed status', () => {
    const effects = resolveStatusSideEffects('pending', 'confirmed')
    expect(effects.shouldCommitCoupon).toBe(true)
    expect(effects.shouldCommitLoyalty).toBe(true)
    expect(effects.setsConfirmedAt).toBe(true)
    expect(effects.shouldEarnLoyalty).toBe(false)
    expect(effects.shouldReleaseCoupon).toBe(false)
  })

  it('resolves side effects for completed status', () => {
    const effects = resolveStatusSideEffects('confirmed', 'completed')
    expect(effects.shouldEarnLoyalty).toBe(true)
    expect(effects.setsCompletedAt).toBe(true)
    expect(effects.shouldCommitCoupon).toBe(false)
    expect(effects.shouldReleaseLoyalty).toBe(false)
  })

  it('resolves side effects for cancelled status', () => {
    const effects = resolveStatusSideEffects('in_progress', 'cancelled')
    expect(effects.shouldReleaseCoupon).toBe(true)
    expect(effects.shouldReleaseLoyalty).toBe(true)
    expect(effects.requiresCancelReason).toBe(true)
    expect(effects.setsCancelledAt).toBe(true)
    expect(effects.shouldCommitCoupon).toBe(false)
  })

  it('calculates customer estimate with travellers count', () => {
    const result = calculateCustomerEstimate({
      unitPricePaise: 500000,
      travellers: 3,
    })

    expect(result.estimatePaise).toBe(1500000)
    expect(result.couponDiscountPaise).toBe(0)
    expect(result.loyaltyPointsReserved).toBe(0)
    expect(result.loyaltyDiscountPaise).toBe(0)
    expect(result.finalEstimatePaise).toBe(1500000)
  })

  it('calculates customer estimate with coupon discount', () => {
    const result = calculateCustomerEstimate({
      unitPricePaise: 500000,
      travellers: 2,
      couponDiscountPaise: 100000,
    })

    expect(result.estimatePaise).toBe(1000000)
    expect(result.couponDiscountPaise).toBe(100000)
    expect(result.finalEstimatePaise).toBe(900000)
  })

  it('calculates customer estimate with coupon and loyalty points redemption capped at remaining', () => {
    const result = calculateCustomerEstimate({
      unitPricePaise: 100000,
      travellers: 2,
      couponDiscountPaise: 150000,
      loyaltyPointsToRedeem: 1000,
      pointValuePaise: 100,
      redeemMaxPercentOfOrder: 100,
    })

    expect(result.estimatePaise).toBe(200000)
    expect(result.couponDiscountPaise).toBe(150000)
    expect(result.loyaltyDiscountPaise).toBe(50000)
    expect(result.loyaltyPointsReserved).toBe(500)
    expect(result.finalEstimatePaise).toBe(0)
  })

  it('calculates customer estimate respecting redeemMaxPercentOfOrder', () => {
    const result = calculateCustomerEstimate({
      unitPricePaise: 100000,
      travellers: 1,
      couponDiscountPaise: 0,
      loyaltyPointsToRedeem: 1000,
      pointValuePaise: 100,
      redeemMaxPercentOfOrder: 20,
    })

    expect(result.estimatePaise).toBe(100000)
    expect(result.loyaltyDiscountPaise).toBe(20000)
    expect(result.loyaltyPointsReserved).toBe(200)
    expect(result.finalEstimatePaise).toBe(80000)
  })

  it('calculates admin quote pricing formula correctly', () => {
    const result = calculateAdminQuote({
      baseCostPaise: 1000000,
      markupPercent: 20,
      taxPercent: 5,
      discountPaise: 50000,
    })

    expect(result.baseCostPaise).toBe(1000000)
    expect(result.subtotalPaise).toBe(1200000)
    expect(result.taxPaise).toBe(60000)
    expect(result.discountPaise).toBe(50000)
    expect(result.finalPricePaise).toBe(1210000)
    expect(result.vendorPayoutPaise).toBe(1000000)
    expect(result.agencyMarginPaise).toBe(150000)
  })

  it('calculates admin quote when discount exceeds subtotal plus tax', () => {
    const result = calculateAdminQuote({
      baseCostPaise: 100000,
      markupPercent: 10,
      taxPercent: 5,
      discountPaise: 500000,
    })

    expect(result.subtotalPaise).toBe(110000)
    expect(result.taxPaise).toBe(5500)
    expect(result.finalPricePaise).toBe(0)
    expect(result.vendorPayoutPaise).toBe(100000)
    expect(result.agencyMarginPaise).toBe(-105500)
  })
})

describe('enquiry payment, pricing and date rules', () => {
  const payment = (overrides: Partial<Parameters<typeof assertValidPayment>[0]>) => () =>
    assertValidPayment({
      enquiryStatus: 'confirmed',
      paymentStatus: 'paid',
      amountPaidPaise: 100000,
      finalPricePaise: 100000,
      ...overrides,
    })

  it('accepts consistent payments', () => {
    expect(payment({})).not.toThrow()
    expect(payment({ paymentStatus: 'partially_paid', amountPaidPaise: 40000 })).not.toThrow()
    expect(payment({ paymentStatus: 'unpaid', amountPaidPaise: 0, finalPricePaise: null })).not.toThrow()
    expect(payment({ enquiryStatus: 'cancelled', paymentStatus: 'refunded', amountPaidPaise: 40000 })).not.toThrow()
  })

  it('rejects inconsistent payments', () => {
    expect(payment({ paymentStatus: 'unpaid', amountPaidPaise: 1 })).toThrow('no amount paid')
    expect(payment({ amountPaidPaise: 99999 })).toThrow('fully paid')
    expect(payment({ amountPaidPaise: 100001 })).toThrow('cannot exceed')
    expect(payment({ paymentStatus: 'partially_paid', amountPaidPaise: 100000 })).toThrow('partial payment')
    expect(payment({ finalPricePaise: null })).toThrow('final price')
    expect(payment({ enquiryStatus: 'cancelled' })).toThrow('cancelled')
  })

  it('guards repricing', () => {
    expect(() => assertPricingAllowed('completed', 0, 0)).toThrow('completed')
    expect(() => assertPricingAllowed('pending', 4999, 5000)).toThrow('coupon and loyalty savings')
    expect(() => assertPricingAllowed('pending', 5000, 5000)).not.toThrow()
  })

  it('validates calendar dates', () => {
    expect(isValidIsoDate('2027-02-28')).toBe(true)
    expect(isValidIsoDate('2027-02-30')).toBe(false)
    expect(isValidIsoDate('next week')).toBe(false)
    const now = new Date('2026-11-28T10:00:00.000Z')
    expect(isTodayOrLater('2026-11-28', now)).toBe(true)
    expect(isTodayOrLater('2026-11-27', now)).toBe(false)
  })

  it('recalculates the estimate for new traveller counts only before an admin quote', () => {
    const snapshot = { unitPricePaise: 100000, baseCostPaise: null, couponDiscountPaise: 10000, loyaltyDiscountPaise: 5000 }
    expect(recalculateEstimateForTravellers(snapshot, 3)).toEqual({ travellers: 3, estimatePaise: 300000, finalPricePaise: 285000 })
    expect(recalculateEstimateForTravellers({ ...snapshot, baseCostPaise: 200000 }, 3)).toEqual({ travellers: 3 })
  })

  describe('trip detail rules', () => {
    it('requires adults and children to add up to the travellers when both are set', () => {
      expect(() => assertValidTravellerSplit({ travellers: 4, adults: 2, children: 2 })).not.toThrow()
      expect(() => assertValidTravellerSplit({ travellers: 4, adults: 2, children: null })).not.toThrow()
      expect(() => assertValidTravellerSplit({ travellers: 4, adults: 3, children: 2 })).toThrow(/add up/)
    })

    it('refuses a return date before the travel date', () => {
      expect(() => assertReturnNotBeforeTravel('2027-01-05', '2027-01-04')).toThrow(/return date/)
      expect(() => assertReturnNotBeforeTravel('2027-01-05', '2027-01-05')).not.toThrow()
      expect(() => assertReturnNotBeforeTravel(null, '2027-01-04')).not.toThrow()
    })
  })
})
