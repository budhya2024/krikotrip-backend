import { describe, expect, it } from 'bun:test'
import {
  applyLedgerEffect,
  calculateEarnPoints,
  calculatePointsDiscount,
  calculateTier,
  defaultLoyaltyConfig,
  resolveLoyaltyConfig,
} from './loyalty.policy'

describe('Loyalty Policy (M12-B1)', () => {
  it('resolves default loyalty config when input is empty or invalid', () => {
    const resolved = resolveLoyaltyConfig(undefined)
    expect(resolved.pointValuePaise).toBe(100)
    expect(resolved.earnPercent).toBe(1)
    expect(resolved.redeemMaxPercentOfOrder).toBe(100)
    expect(resolved.tiers.length).toBe(3)
  })

  it('calculates tier based on lifetime points correctly', () => {
    expect(calculateTier(0)).toBe('silver_explorer')
    expect(calculateTier(500)).toBe('silver_explorer')
    expect(calculateTier(999)).toBe('silver_explorer')
    expect(calculateTier(1000)).toBe('gold_explorer')
    expect(calculateTier(3500)).toBe('gold_explorer')
    expect(calculateTier(4999)).toBe('gold_explorer')
    expect(calculateTier(5000)).toBe('platinum_elite')
    expect(calculateTier(15000)).toBe('platinum_elite')
  })

  it('calculates earn points as 1% of final order value converted to points', () => {
    const points1 = calculateEarnPoints(100000)
    expect(points1).toBe(10)

    const points2 = calculateEarnPoints(2500000)
    expect(points2).toBe(250)

    const zeroPoints = calculateEarnPoints(0)
    expect(zeroPoints).toBe(0)
  })

  it('calculates points discount correctly with remaining estimate cap', () => {
    const availablePoints = 500
    const estimatePaise = 200000
    const couponDiscountPaise = 50000

    const result = calculatePointsDiscount(availablePoints, estimatePaise, couponDiscountPaise)
    expect(result.discountPaise).toBe(50000)
    expect(result.pointsUsed).toBe(500)
  })

  it('caps points discount at remaining estimate when points exceed remaining', () => {
    const availablePoints = 2000
    const estimatePaise = 100000
    const couponDiscountPaise = 50000

    const result = calculatePointsDiscount(availablePoints, estimatePaise, couponDiscountPaise)
    expect(result.discountPaise).toBe(50000)
    expect(result.pointsUsed).toBe(500)
  })

  it('applies reserve effect reducing balance, throwing when insufficient balance', () => {
    const res = applyLedgerEffect(1000, 2000, 'reserve', 300)
    expect(res.balanceAfter).toBe(700)
    expect(res.lifetimeAfter).toBe(2000)
    expect(res.tierAfter).toBe('gold_explorer')

    expect(() => applyLedgerEffect(200, 2000, 'reserve', 300)).toThrow(
      'Insufficient loyalty points balance',
    )
  })

  it('applies release effect adding points back to balance', () => {
    const res = applyLedgerEffect(700, 2000, 'release', 300)
    expect(res.balanceAfter).toBe(1000)
    expect(res.lifetimeAfter).toBe(2000)
  })

  it('applies commit effect keeping balance unchanged', () => {
    const res = applyLedgerEffect(700, 2000, 'commit', 0)
    expect(res.balanceAfter).toBe(700)
    expect(res.lifetimeAfter).toBe(2000)
  })

  it('applies earn effect increasing balance and lifetime points, upgrading tier', () => {
    const res = applyLedgerEffect(500, 4800, 'earn', 300)
    expect(res.balanceAfter).toBe(800)
    expect(res.lifetimeAfter).toBe(5100)
    expect(res.tierAfter).toBe('platinum_elite')
  })

  it('applies adjust effect for admin additions and deductions', () => {
    const added = applyLedgerEffect(200, 800, 'adjust', 500)
    expect(added.balanceAfter).toBe(700)
    expect(added.lifetimeAfter).toBe(1300)
    expect(added.tierAfter).toBe('gold_explorer')

    const deducted = applyLedgerEffect(700, 1300, 'adjust', -200)
    expect(deducted.balanceAfter).toBe(500)
    expect(deducted.lifetimeAfter).toBe(1300)

    expect(() => applyLedgerEffect(100, 500, 'adjust', -500)).toThrow(
      'Cannot reduce points below 0',
    )
  })
})
