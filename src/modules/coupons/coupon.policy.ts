import { AppError } from '@/shared/errors'

export interface CouponPolicyEntity {
  id: string
  code: string
  discountType: 'percent' | 'fixed'
  discountValue: string | number
  maxDiscountPaise?: number | null
  minOrderPaise?: number | null
  validFrom?: Date | null
  validUntil?: Date | null
  usageLimit?: number | null
  perUserLimit?: number | null
  usedCount: number
  isActive: boolean
  deletedAt?: Date | null
  appliesTo: 'all' | 'selected_packages'
}

export interface CouponValidationContext {
  estimatePaise: number
  packageId?: string | null | undefined
  allowedPackageIds?: string[] | undefined
  customerUserId?: string | null | undefined
  userRedemptionsCount?: number | undefined
  now?: Date | undefined
}

export interface CouponCalculationResult {
  valid: boolean
  code: string
  discountType: 'percent' | 'fixed'
  discountValue: number
  discountPaise: number
  originalEstimatePaise: number
  finalEstimatePaise: number
  maxDiscountPaise: number | null
  minOrderPaise: number | null
}

export const evaluateCouponDiscount = (
  coupon: CouponPolicyEntity,
  context: CouponValidationContext,
): CouponCalculationResult => {
  const now = context.now ?? new Date()

  if (!coupon.isActive || coupon.deletedAt) {
    throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
  }

  if (coupon.validFrom && now < coupon.validFrom) {
    throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
  }

  if (coupon.validUntil && now > coupon.validUntil) {
    throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
  }

  if (coupon.usageLimit !== null && coupon.usageLimit !== undefined) {
    if (coupon.usedCount >= coupon.usageLimit) {
      throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
    }
  }

  if (coupon.perUserLimit !== null && coupon.perUserLimit !== undefined) {
    if (!context.customerUserId) {
      throw new AppError('BAD_REQUEST', 'This coupon requires signing in with an account')
    }
    const redemptionsCount = context.userRedemptionsCount ?? 0
    if (redemptionsCount >= coupon.perUserLimit) {
      throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
    }
  }

  if (coupon.minOrderPaise !== null && coupon.minOrderPaise !== undefined) {
    if (context.estimatePaise < coupon.minOrderPaise) {
      throw new AppError(
        'BAD_REQUEST',
        `Minimum order amount of ₹${Math.floor(coupon.minOrderPaise / 100).toLocaleString('en-IN')} required for this coupon`,
      )
    }
  }

  if (coupon.appliesTo === 'selected_packages') {
    if (!context.packageId) {
      throw new AppError('BAD_REQUEST', 'Invalid or expired coupon')
    }
    const allowed = context.allowedPackageIds ?? []
    if (!allowed.includes(context.packageId)) {
      throw new AppError('BAD_REQUEST', 'This coupon is not applicable to the selected package')
    }
  }

  const numericValue = Number(coupon.discountValue)
  let rawDiscountPaise: number

  if (coupon.discountType === 'percent') {
    rawDiscountPaise = Math.round((context.estimatePaise * numericValue) / 100)
    if (coupon.maxDiscountPaise !== null && coupon.maxDiscountPaise !== undefined) {
      rawDiscountPaise = Math.min(rawDiscountPaise, coupon.maxDiscountPaise)
    }
  } else {
    rawDiscountPaise = Math.round(numericValue * 100)
  }

  const discountPaise = Math.max(0, Math.min(rawDiscountPaise, context.estimatePaise))
  const finalEstimatePaise = Math.max(0, context.estimatePaise - discountPaise)

  return {
    valid: true,
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: numericValue,
    discountPaise,
    originalEstimatePaise: context.estimatePaise,
    finalEstimatePaise,
    maxDiscountPaise: coupon.maxDiscountPaise ?? null,
    minOrderPaise: coupon.minOrderPaise ?? null,
  }
}

export interface CouponRuleInput {
  discountType: 'percent' | 'fixed'
  discountValue: number
  validFrom: Date | null
  validUntil: Date | null
  appliesTo: 'all' | 'selected_packages'
  packageCount: number
}

export const assertValidCouponRules = (input: CouponRuleInput): void => {
  if (input.discountType === 'percent' && input.discountValue > 100) {
    throw new AppError('BAD_REQUEST', 'A percentage discount cannot exceed 100%')
  }
  if (input.validFrom && input.validUntil && input.validUntil <= input.validFrom) {
    throw new AppError('BAD_REQUEST', 'Valid until must be after valid from')
  }
  if (input.appliesTo === 'selected_packages' && input.packageCount === 0) {
    throw new AppError('BAD_REQUEST', 'Choose at least one package for a package-restricted coupon')
  }
}
