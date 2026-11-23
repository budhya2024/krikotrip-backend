import { describe, expect, it } from 'bun:test'
import { AppError } from '@/shared/errors'
import {
  ALLOWED_REVIEW_TRANSITIONS,
  assertVisibilityRules,
  calculatePackageRatingAggregates,
  canCustomerReviewPackage,
  canTransitionReview,
  determineInitialReviewStatus,
  getAllowedReviewTransitions,
  validateReviewComment,
  validateReviewRating,
} from './reviews.policy'

describe('Reviews Policy (M14-B1)', () => {
  it('defines valid review status transitions', () => {
    expect(ALLOWED_REVIEW_TRANSITIONS.pending).toEqual(['approved', 'hidden'])
    expect(ALLOWED_REVIEW_TRANSITIONS.approved).toEqual(['hidden', 'pending'])
    expect(ALLOWED_REVIEW_TRANSITIONS.hidden).toEqual(['approved', 'pending'])

    expect(canTransitionReview('pending', 'approved')).toBe(true)
    expect(canTransitionReview('pending', 'hidden')).toBe(true)
    expect(canTransitionReview('pending', 'pending')).toBe(false)
    expect(canTransitionReview('approved', 'hidden')).toBe(true)

    expect(getAllowedReviewTransitions('pending')).toEqual(['approved', 'hidden'])
  })

  it('validates review rating range and type', () => {
    expect(() => validateReviewRating(5)).not.toThrow()
    expect(() => validateReviewRating(1)).not.toThrow()
    expect(() => validateReviewRating(3)).not.toThrow()

    expect(() => validateReviewRating(0)).toThrow(AppError)
    expect(() => validateReviewRating(6)).toThrow(AppError)
    expect(() => validateReviewRating(4.5)).toThrow(AppError)
    expect(() => validateReviewRating(-1)).toThrow(AppError)
  })

  it('validates review comment length', () => {
    expect(() => validateReviewComment('Great experience touring Kashmir!')).not.toThrow()
    expect(() => validateReviewComment('Short')).not.toThrow()

    expect(() => validateReviewComment('')).toThrow(AppError)
    expect(() => validateReviewComment('    ')).toThrow(AppError)
    expect(() => validateReviewComment('abc')).toThrow(AppError)
    expect(() => validateReviewComment('a'.repeat(4001))).toThrow(AppError)
  })

  it('prevents customer from duplicate review submissions', () => {
    expect(() => canCustomerReviewPackage(false)).not.toThrow()
    expect(() => canCustomerReviewPackage(true)).toThrow(AppError)
  })

  it('determines initial review status based on verification and setting', () => {
    expect(determineInitialReviewStatus(false, false)).toEqual({
      status: 'pending',
      showOnPackage: false,
      showOnHome: false,
    })

    expect(determineInitialReviewStatus(true, false)).toEqual({
      status: 'pending',
      showOnPackage: false,
      showOnHome: false,
    })

    expect(determineInitialReviewStatus(false, true)).toEqual({
      status: 'pending',
      showOnPackage: false,
      showOnHome: false,
    })

    expect(determineInitialReviewStatus(true, true)).toEqual({
      status: 'approved',
      showOnPackage: true,
      showOnHome: false,
    })
  })

  it('enforces visibility rules requiring approved status', () => {
    expect(() => assertVisibilityRules('approved', true, true)).not.toThrow()
    expect(() => assertVisibilityRules('approved', true, false)).not.toThrow()
    expect(() => assertVisibilityRules('approved', false, false)).not.toThrow()
    expect(() => assertVisibilityRules('pending', false, false)).not.toThrow()
    expect(() => assertVisibilityRules('hidden', false, false)).not.toThrow()

    expect(() => assertVisibilityRules('pending', true, false)).toThrow(AppError)
    expect(() => assertVisibilityRules('pending', false, true)).toThrow(AppError)
    expect(() => assertVisibilityRules('hidden', true, false)).toThrow(AppError)
    expect(() => assertVisibilityRules('hidden', false, true)).toThrow(AppError)
  })

  it('calculates package rating aggregates correctly for empty and populated ratings', () => {
    const emptyAggs = calculatePackageRatingAggregates([])
    expect(emptyAggs).toEqual({
      ratingAvg: '0.00',
      reviewsCount: 0,
      ratingDistribution: {
        '1': 0,
        '2': 0,
        '3': 0,
        '4': 0,
        '5': 0,
      },
    })

    const populatedAggs = calculatePackageRatingAggregates([5, 4, 5, 3, 5])
    expect(populatedAggs.reviewsCount).toBe(5)
    expect(populatedAggs.ratingAvg).toBe('4.40')
    expect(populatedAggs.ratingDistribution).toEqual({
      '1': 0,
      '2': 0,
      '3': 1,
      '4': 1,
      '5': 3,
    })

    const singleAggs = calculatePackageRatingAggregates([4])
    expect(singleAggs.reviewsCount).toBe(1)
    expect(singleAggs.ratingAvg).toBe('4.00')
    expect(singleAggs.ratingDistribution['4']).toBe(1)
  })
})
