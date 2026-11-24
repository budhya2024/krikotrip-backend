import { describe, expect, it } from 'bun:test'
import {
  assertValidCommission,
  assertValidPayoutTransition,
  assertValidTourRating,
  assertValidVendorTransition,
  calculateVendorRatingAverage,
  canTransitionPayoutStatus,
  canTransitionVendorStatus,
  formatRegistrationId,
  formatVendorCode,
  getAllowedVendorTransitions,
  resolveVendorLeadAssignment,
  resolveVendorLeadResponse,
} from './vendors.policy'

describe('vendors.policy', () => {
  describe('vendor status transitions', () => {
    it('allows valid transitions from pending_approval', () => {
      expect(canTransitionVendorStatus('pending_approval', 'active')).toBe(true)
      expect(canTransitionVendorStatus('pending_approval', 'suspended')).toBe(true)
      expect(canTransitionVendorStatus('pending_approval', 'pending_approval')).toBe(false)
      expect(getAllowedVendorTransitions('pending_approval')).toEqual(['active', 'suspended'])
    })

    it('allows valid transitions from active', () => {
      expect(canTransitionVendorStatus('active', 'suspended')).toBe(true)
      expect(canTransitionVendorStatus('active', 'pending_approval')).toBe(false)
      expect(getAllowedVendorTransitions('active')).toEqual(['suspended'])
    })

    it('allows valid transitions from suspended', () => {
      expect(canTransitionVendorStatus('suspended', 'active')).toBe(true)
      expect(canTransitionVendorStatus('suspended', 'pending_approval')).toBe(false)
      expect(getAllowedVendorTransitions('suspended')).toEqual(['active'])
    })

    it('assertValidVendorTransition throws on invalid transition', () => {
      expect(() => assertValidVendorTransition('active', 'pending_approval')).toThrow(
        /Invalid vendor status transition/,
      )
      expect(() => assertValidVendorTransition('active', 'suspended')).not.toThrow()
    })
  })

  describe('payout status transitions', () => {
    it('handles pending transitions', () => {
      expect(canTransitionPayoutStatus('pending', 'processing')).toBe(true)
      expect(canTransitionPayoutStatus('pending', 'paid')).toBe(true)
      expect(canTransitionPayoutStatus('pending', 'cancelled')).toBe(true)
      expect(canTransitionPayoutStatus('pending', 'failed')).toBe(false)
    })

    it('handles processing transitions', () => {
      expect(canTransitionPayoutStatus('processing', 'paid')).toBe(true)
      expect(canTransitionPayoutStatus('processing', 'failed')).toBe(true)
      expect(canTransitionPayoutStatus('processing', 'cancelled')).toBe(true)
      expect(canTransitionPayoutStatus('processing', 'pending')).toBe(false)
    })

    it('handles terminal states', () => {
      expect(canTransitionPayoutStatus('paid', 'cancelled')).toBe(false)
      expect(canTransitionPayoutStatus('cancelled', 'pending')).toBe(false)
      expect(() => assertValidPayoutTransition('paid', 'pending')).toThrow(
        /Invalid payout status transition/,
      )
    })
  })

  describe('commission validation', () => {
    it('accepts valid commissions', () => {
      expect(() => assertValidCommission(0)).not.toThrow()
      expect(() => assertValidCommission(15.5)).not.toThrow()
      expect(() => assertValidCommission(100)).not.toThrow()
    })

    it('rejects invalid commissions', () => {
      expect(() => assertValidCommission(-1)).toThrow(/between 0 and 100/)
      expect(() => assertValidCommission(101)).toThrow(/between 0 and 100/)
      expect(() => assertValidCommission(NaN)).toThrow(/between 0 and 100/)
    })
  })

  describe('tour rating validation', () => {
    it('accepts valid ratings 1..5', () => {
      expect(() => assertValidTourRating(1)).not.toThrow()
      expect(() => assertValidTourRating(5)).not.toThrow()
    })

    it('rejects non-integers or out-of-range numbers', () => {
      expect(() => assertValidTourRating(0)).toThrow(/between 1 and 5/)
      expect(() => assertValidTourRating(6)).toThrow(/between 1 and 5/)
      expect(() => assertValidTourRating(4.5)).toThrow(/between 1 and 5/)
    })
  })

  describe('lead assignment and response', () => {
    it('resolves vendor lead assignment', () => {
      expect(resolveVendorLeadAssignment('v-123')).toEqual({
        vendorLeadStatus: 'sent_to_vendor',
        assignedVendorId: 'v-123',
      })
      expect(resolveVendorLeadAssignment(null)).toEqual({
        vendorLeadStatus: 'unassigned',
        assignedVendorId: null,
      })
    })

    it('handles accepted vendor response for new enquiry', () => {
      const result = resolveVendorLeadResponse({
        currentEnquiryStatus: 'new',
        currentVendorLeadStatus: 'sent_to_vendor',
        decision: 'accepted',
        assignedVendorId: 'v-123',
      })
      expect(result).toEqual({
        nextEnquiryStatus: 'in_progress',
        nextVendorLeadStatus: 'accepted',
        statusChanged: true,
      })
    })

    it('handles accepted vendor response for pending enquiry', () => {
      const result = resolveVendorLeadResponse({
        currentEnquiryStatus: 'pending',
        currentVendorLeadStatus: 'sent_to_vendor',
        decision: 'accepted',
        assignedVendorId: 'v-123',
      })
      expect(result).toEqual({
        nextEnquiryStatus: 'in_progress',
        nextVendorLeadStatus: 'accepted',
        statusChanged: true,
      })
    })

    it('handles accepted vendor response for already in_progress enquiry', () => {
      const result = resolveVendorLeadResponse({
        currentEnquiryStatus: 'in_progress',
        currentVendorLeadStatus: 'sent_to_vendor',
        decision: 'accepted',
        assignedVendorId: 'v-123',
      })
      expect(result).toEqual({
        nextEnquiryStatus: 'in_progress',
        nextVendorLeadStatus: 'accepted',
        statusChanged: false,
      })
    })

    it('handles declined vendor response', () => {
      const result = resolveVendorLeadResponse({
        currentEnquiryStatus: 'new',
        currentVendorLeadStatus: 'sent_to_vendor',
        decision: 'declined',
        assignedVendorId: 'v-123',
      })
      expect(result).toEqual({
        nextEnquiryStatus: 'new',
        nextVendorLeadStatus: 'declined',
        statusChanged: false,
      })
    })

    it('rejects response when not assigned or invalid current state', () => {
      expect(() =>
        resolveVendorLeadResponse({
          currentEnquiryStatus: 'new',
          currentVendorLeadStatus: 'sent_to_vendor',
          decision: 'accepted',
          assignedVendorId: null,
        }),
      ).toThrow(/unassigned enquiry/)

      expect(() =>
        resolveVendorLeadResponse({
          currentEnquiryStatus: 'new',
          currentVendorLeadStatus: 'unassigned',
          decision: 'accepted',
          assignedVendorId: 'v-123',
        }),
      ).toThrow(/Cannot respond to lead/)
    })
  })

  describe('code and registration formatting', () => {
    it('formats vendor codes for different categories', () => {
      expect(formatVendorCode('tour_operator', 1)).toBe('VND-TO-0001')
      expect(formatVendorCode('resort_hotel', 23)).toBe('VND-RH-0023')
      expect(formatVendorCode('transport_fleet', 104)).toBe('VND-TF-0104')
      expect(formatVendorCode('adventure_guide', 999)).toBe('VND-AG-0999')
    })

    it('formats registration ids', () => {
      expect(formatRegistrationId(2026, 1)).toBe('VR-2026-0001')
      expect(formatRegistrationId(2026, 42)).toBe('VR-2026-0042')
    })
  })

  describe('rating average calculation', () => {
    it('calculates average correctly', () => {
      expect(calculateVendorRatingAverage([])).toEqual({ count: 0, average: 0 })
      expect(calculateVendorRatingAverage([5, 5, 4])).toEqual({ count: 3, average: 4.67 })
      expect(calculateVendorRatingAverage([3, 4, 5, 2])).toEqual({ count: 4, average: 3.5 })
    })
  })
})
