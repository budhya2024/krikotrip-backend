import { AppError } from '@/shared/errors'

export type LoyaltyTier = 'silver_explorer' | 'gold_explorer' | 'platinum_elite'
export type LoyaltyEntryType = 'reserve' | 'release' | 'commit' | 'earn' | 'adjust' | 'expire'

export interface LoyaltyTierConfig {
  tier: LoyaltyTier
  minLifetimePoints: number
}

export interface LoyaltyConfig {
  pointValuePaise: number
  earnPercent: number
  redeemMaxPercentOfOrder: number
  tiers: LoyaltyTierConfig[]
  signupBonusPoints: number
}

export const defaultLoyaltyConfig: LoyaltyConfig = {
  pointValuePaise: 100,
  earnPercent: 1,
  redeemMaxPercentOfOrder: 100,
  tiers: [
    { tier: 'silver_explorer', minLifetimePoints: 0 },
    { tier: 'gold_explorer', minLifetimePoints: 1000 },
    { tier: 'platinum_elite', minLifetimePoints: 5000 },
  ],
  signupBonusPoints: 0,
}

export const resolveLoyaltyConfig = (raw?: unknown): LoyaltyConfig => {
  if (!raw || typeof raw !== 'object') {
    return defaultLoyaltyConfig
  }

  const obj = raw as Record<string, unknown>
  const pointValuePaise =
    typeof obj.pointValuePaise === 'number' && obj.pointValuePaise > 0
      ? obj.pointValuePaise
      : defaultLoyaltyConfig.pointValuePaise

  const earnPercent =
    typeof obj.earnPercent === 'number' && obj.earnPercent >= 0
      ? obj.earnPercent
      : defaultLoyaltyConfig.earnPercent

  const redeemMaxPercentOfOrder =
    typeof obj.redeemMaxPercentOfOrder === 'number' && obj.redeemMaxPercentOfOrder > 0
      ? obj.redeemMaxPercentOfOrder
      : defaultLoyaltyConfig.redeemMaxPercentOfOrder

  const signupBonusPoints =
    typeof obj.signupBonusPoints === 'number' && obj.signupBonusPoints >= 0
      ? obj.signupBonusPoints
      : defaultLoyaltyConfig.signupBonusPoints

  let tiers = defaultLoyaltyConfig.tiers
  if (Array.isArray(obj.tiers) && obj.tiers.length > 0) {
    const validTiers = obj.tiers
      .filter(
        (t): t is LoyaltyTierConfig =>
          typeof t === 'object' &&
          t !== null &&
          ['silver_explorer', 'gold_explorer', 'platinum_elite'].includes(
            (t as { tier: string }).tier,
          ) &&
          typeof (t as { minLifetimePoints: unknown }).minLifetimePoints === 'number',
      )
      .map((t) => ({
        tier: t.tier,
        minLifetimePoints: Math.max(0, Number(t.minLifetimePoints)),
      }))

    if (validTiers.length > 0) {
      tiers = validTiers
    }
  }

  return {
    pointValuePaise,
    earnPercent,
    redeemMaxPercentOfOrder,
    tiers,
    signupBonusPoints,
  }
}

export const calculateTier = (
  lifetimePoints: number,
  config: LoyaltyConfig = defaultLoyaltyConfig,
): LoyaltyTier => {
  const sorted = [...config.tiers].sort((a, b) => b.minLifetimePoints - a.minLifetimePoints)
  for (const tierConfig of sorted) {
    if (lifetimePoints >= tierConfig.minLifetimePoints) {
      return tierConfig.tier
    }
  }
  return 'silver_explorer'
}

export const calculateEarnPoints = (
  finalAmountPaise: number,
  config: LoyaltyConfig = defaultLoyaltyConfig,
): number => {
  if (finalAmountPaise <= 0 || config.earnPercent <= 0) {
    return 0
  }
  const rawPoints = Math.floor(
    (finalAmountPaise * config.earnPercent) / 100 / config.pointValuePaise,
  )
  return Math.max(0, rawPoints)
}

export const calculatePointsDiscount = (
  availablePoints: number,
  estimatePaise: number,
  couponDiscountPaise: number = 0,
  config: LoyaltyConfig = defaultLoyaltyConfig,
): { discountPaise: number; pointsUsed: number } => {
  if (availablePoints <= 0 || estimatePaise <= 0) {
    return { discountPaise: 0, pointsUsed: 0 }
  }

  const remainingEstimate = Math.max(0, estimatePaise - couponDiscountPaise)
  if (remainingEstimate <= 0) {
    return { discountPaise: 0, pointsUsed: 0 }
  }

  const maxAllowedDiscount = Math.floor(
    (estimatePaise * config.redeemMaxPercentOfOrder) / 100,
  )
  const discountCapPaise = Math.min(remainingEstimate, maxAllowedDiscount)
  const pointsValueTotalPaise = availablePoints * config.pointValuePaise

  const actualDiscountPaise = Math.min(pointsValueTotalPaise, discountCapPaise)
  const pointsUsed = Math.ceil(actualDiscountPaise / config.pointValuePaise)

  return {
    discountPaise: actualDiscountPaise,
    pointsUsed,
  }
}

export const applyLedgerEffect = (
  currentBalance: number,
  currentLifetime: number,
  entryType: LoyaltyEntryType,
  points: number,
  config: LoyaltyConfig = defaultLoyaltyConfig,
): { balanceAfter: number; lifetimeAfter: number; tierAfter: LoyaltyTier } => {
  let balanceAfter = currentBalance
  let lifetimeAfter = currentLifetime

  switch (entryType) {
    case 'reserve': {
      const deduction = Math.abs(points)
      if (currentBalance < deduction) {
        throw new AppError('BAD_REQUEST', 'Insufficient loyalty points balance')
      }
      balanceAfter = currentBalance - deduction
      break
    }
    case 'release': {
      const addition = Math.abs(points)
      balanceAfter = currentBalance + addition
      break
    }
    case 'commit': {
      balanceAfter = currentBalance
      break
    }
    case 'earn': {
      const addition = Math.max(0, points)
      balanceAfter = currentBalance + addition
      lifetimeAfter = currentLifetime + addition
      break
    }
    case 'adjust': {
      const newBal = currentBalance + points
      if (newBal < 0) {
        throw new AppError(
          'BAD_REQUEST',
          `Cannot reduce points below 0. Current balance is ${currentBalance}`,
        )
      }
      balanceAfter = newBal
      if (points > 0) {
        lifetimeAfter = currentLifetime + points
      }
      break
    }
    case 'expire': {
      const deduction = Math.abs(points)
      balanceAfter = Math.max(0, currentBalance - deduction)
      break
    }
  }

  const tierAfter = calculateTier(lifetimeAfter, config)

  return {
    balanceAfter,
    lifetimeAfter,
    tierAfter,
  }
}
