import { describe, expect, it } from 'bun:test'
import {
  evaluateCouponDiscount,
  type CouponPolicyEntity,
} from './coupon.policy'

describe('Coupon Policy (M11-B1)', () => {
  const baseCoupon: CouponPolicyEntity = {
    id: 'c1',
    code: 'KRIKO10',
    discountType: 'percent',
    discountValue: '10',
    maxDiscountPaise: 500000,
    minOrderPaise: 1500000,
    validFrom: new Date('2026-01-01T00:00:00Z'),
    validUntil: new Date('2026-12-31T23:59:59Z'),
    usageLimit: 100,
    perUserLimit: 2,
    usedCount: 10,
    isActive: true,
    deletedAt: null,
    appliesTo: 'all',
  }

  const testNow = new Date('2026-06-15T12:00:00Z')

  it('calculates percentage discount capped at maxDiscountPaise', () => {
    const res = evaluateCouponDiscount(baseCoupon, {
      estimatePaise: 10000000,
      customerUserId: 'u1',
      userRedemptionsCount: 0,
      now: testNow,
    })

    expect(res.valid).toBe(true)
    expect(res.discountPaise).toBe(500000)
    expect(res.finalEstimatePaise).toBe(9500000)
  })

  it('calculates percentage discount below maxDiscountPaise', () => {
    const res = evaluateCouponDiscount(baseCoupon, {
      estimatePaise: 2000000,
      customerUserId: 'u1',
      userRedemptionsCount: 0,
      now: testNow,
    })

    expect(res.valid).toBe(true)
    expect(res.discountPaise).toBe(200000)
    expect(res.finalEstimatePaise).toBe(1800000)
  })

  it('calculates fixed discount capped at estimate', () => {
    const fixedCoupon: CouponPolicyEntity = {
      ...baseCoupon,
      code: 'EXPLORE2000',
      discountType: 'fixed',
      discountValue: '2000',
      maxDiscountPaise: null,
      minOrderPaise: 200000,
      perUserLimit: null,
    }

    const res = evaluateCouponDiscount(fixedCoupon, {
      estimatePaise: 500000,
      now: testNow,
    })

    expect(res.valid).toBe(true)
    expect(res.discountPaise).toBe(200000)
    expect(res.finalEstimatePaise).toBe(300000)
  })

  it('rejects inactive coupon', () => {
    expect(() =>
      evaluateCouponDiscount(
        { ...baseCoupon, isActive: false },
        { estimatePaise: 5000000, customerUserId: 'u1', now: testNow },
      ),
    ).toThrow('Invalid or expired coupon')
  })

  it('rejects expired coupon', () => {
    expect(() =>
      evaluateCouponDiscount(baseCoupon, {
        estimatePaise: 5000000,
        customerUserId: 'u1',
        now: new Date('2027-01-01T00:00:00Z'),
      }),
    ).toThrow('Invalid or expired coupon')
  })

  it('rejects coupon before validFrom', () => {
    expect(() =>
      evaluateCouponDiscount(baseCoupon, {
        estimatePaise: 5000000,
        customerUserId: 'u1',
        now: new Date('2025-12-31T00:00:00Z'),
      }),
    ).toThrow('Invalid or expired coupon')
  })

  it('rejects coupon exceeding usageLimit', () => {
    expect(() =>
      evaluateCouponDiscount(
        { ...baseCoupon, usageLimit: 10, usedCount: 10 },
        { estimatePaise: 5000000, customerUserId: 'u1', now: testNow },
      ),
    ).toThrow('Invalid or expired coupon')
  })

  it('rejects coupon exceeding perUserLimit', () => {
    expect(() =>
      evaluateCouponDiscount(baseCoupon, {
        estimatePaise: 5000000,
        customerUserId: 'u1',
        userRedemptionsCount: 2,
        now: testNow,
      }),
    ).toThrow('Invalid or expired coupon')
  })

  it('rejects coupon when below minOrderPaise', () => {
    expect(() =>
      evaluateCouponDiscount(baseCoupon, {
        estimatePaise: 1000000,
        customerUserId: 'u1',
        now: testNow,
      }),
    ).toThrow('Minimum order amount')
  })

  it('validates package restrictions when appliesTo is selected_packages', () => {
    const pkgCoupon: CouponPolicyEntity = {
      ...baseCoupon,
      appliesTo: 'selected_packages',
    }

    expect(() =>
      evaluateCouponDiscount(pkgCoupon, {
        estimatePaise: 5000000,
        packageId: 'pkg-2',
        allowedPackageIds: ['pkg-1'],
        customerUserId: 'u1',
        now: testNow,
      }),
    ).toThrow('not applicable to the selected package')

    const validRes = evaluateCouponDiscount(pkgCoupon, {
      estimatePaise: 5000000,
      packageId: 'pkg-1',
      allowedPackageIds: ['pkg-1'],
      customerUserId: 'u1',
      now: testNow,
    })
    expect(validRes.valid).toBe(true)
  })
})
