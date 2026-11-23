import { AppError } from '@/shared/errors'

export type ReviewStatus = 'pending' | 'approved' | 'hidden'
export type ReviewTripType = 'couple' | 'family' | 'friends' | 'solo'
export type ReviewCreatedBy = 'customer' | 'admin'

export const ALLOWED_REVIEW_TRANSITIONS: Record<ReviewStatus, readonly ReviewStatus[]> = {
  pending: ['approved', 'hidden'],
  approved: ['hidden', 'pending'],
  hidden: ['approved', 'pending'],
} as const

export const canTransitionReview = (from: ReviewStatus, to: ReviewStatus): boolean => {
  if (from === to) return false
  return ALLOWED_REVIEW_TRANSITIONS[from]?.includes(to) ?? false
}

export const getAllowedReviewTransitions = (status: ReviewStatus): ReviewStatus[] => {
  return [...(ALLOWED_REVIEW_TRANSITIONS[status] ?? [])]
}

export const validateReviewRating = (rating: number): void => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new AppError('BAD_REQUEST', 'Rating must be an integer between 1 and 5')
  }
}

export const validateReviewComment = (comment: string): void => {
  const trimmed = comment ? comment.trim() : ''
  if (trimmed.length < 5 || trimmed.length > 4000) {
    throw new AppError('BAD_REQUEST', 'Review comment must be between 5 and 4000 characters')
  }
}

export const canCustomerReviewPackage = (hasExistingReview: boolean): void => {
  if (hasExistingReview) {
    throw new AppError('CONFLICT', 'You have already reviewed this package')
  }
}

export interface InitialReviewStatusResult {
  status: ReviewStatus
  showOnPackage: boolean
  showOnHome: boolean
}

export const determineInitialReviewStatus = (
  autoApproveVerified: boolean,
  isVerifiedBooking: boolean,
): InitialReviewStatusResult => {
  if (autoApproveVerified && isVerifiedBooking) {
    return {
      status: 'approved',
      showOnPackage: true,
      showOnHome: false,
    }
  }
  return {
    status: 'pending',
    showOnPackage: false,
    showOnHome: false,
  }
}

export const assertVisibilityRules = (
  status: ReviewStatus,
  showOnPackage: boolean,
  showOnHome: boolean,
): void => {
  if (status !== 'approved' && (showOnPackage || showOnHome)) {
    throw new AppError(
      'BAD_REQUEST',
      'Reviews must be approved before they can be shown on package or home pages',
    )
  }
}

export interface RatingAggregatesResult {
  ratingAvg: string
  reviewsCount: number
  ratingDistribution: {
    '1': number
    '2': number
    '3': number
    '4': number
    '5': number
  }
}

export const calculatePackageRatingAggregates = (
  ratings: number[],
): RatingAggregatesResult => {
  const distribution: { '1': number; '2': number; '3': number; '4': number; '5': number } = {
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5': 0,
  }

  if (ratings.length === 0) {
    return {
      ratingAvg: '0.00',
      reviewsCount: 0,
      ratingDistribution: distribution,
    }
  }

  let sum = 0
  for (const r of ratings) {
    const val = Math.round(r)
    if (val >= 1 && val <= 5) {
      distribution[String(val) as '1' | '2' | '3' | '4' | '5'] += 1
      sum += val
    }
  }

  const avg = (sum / ratings.length).toFixed(2)

  return {
    ratingAvg: avg,
    reviewsCount: ratings.length,
    ratingDistribution: distribution,
  }
}
