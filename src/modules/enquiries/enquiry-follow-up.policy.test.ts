import { describe, expect, it } from 'bun:test'
import { AppError, type ErrorCode } from '@/shared/errors'
import {
  ENQUIRY_FOLLOW_UP_PURPOSE,
  assertFollowUpOpen,
  assertFollowUpTokenMatches,
  buildFollowUpUpdates,
  completesBookingForm,
  requireFollowUpEnquiryId,
  type FollowUpEnquirySnapshot,
} from './enquiry-follow-up.policy'

const errorCodeOf = (run: () => unknown): ErrorCode | null => {
  try {
    run()
    return null
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
}

const newLead: FollowUpEnquirySnapshot = {
  status: 'new',
  travellers: 2,
  unitPricePaise: 2000000,
  baseCostPaise: null,
  couponDiscountPaise: 0,
  loyaltyDiscountPaise: 0,
  adults: null,
  children: null,
  infants: null,
  seniors: null,
}

describe('enquiry follow-up policy', () => {
  it('reads the enquiry id only from follow-up claims', () => {
    expect(requireFollowUpEnquiryId({ enquiryId: 'enquiry-1', purpose: ENQUIRY_FOLLOW_UP_PURPOSE, exp: 1 })).toBe(
      'enquiry-1',
    )
    expect(errorCodeOf(() => requireFollowUpEnquiryId({ enquiryId: 'enquiry-1', purpose: 'email_verification' }))).toBe(
      'FORBIDDEN',
    )
    expect(errorCodeOf(() => requireFollowUpEnquiryId({ sub: 'user-1', aud: 'customer' }))).toBe('FORBIDDEN')
    expect(errorCodeOf(() => requireFollowUpEnquiryId(null))).toBe('FORBIDDEN')
  })

  it('rejects a token issued for another enquiry', () => {
    expect(errorCodeOf(() => assertFollowUpTokenMatches('enquiry-1', 'enquiry-1'))).toBeNull()
    expect(errorCodeOf(() => assertFollowUpTokenMatches('enquiry-1', 'enquiry-2'))).toBe('FORBIDDEN')
  })

  it('allows follow-up only while the enquiry is still open', () => {
    expect(errorCodeOf(() => assertFollowUpOpen('new'))).toBeNull()
    expect(errorCodeOf(() => assertFollowUpOpen('pending'))).toBeNull()
    expect(errorCodeOf(() => assertFollowUpOpen('in_progress'))).toBeNull()
    expect(errorCodeOf(() => assertFollowUpOpen('confirmed'))).toBe('CONFLICT')
    expect(errorCodeOf(() => assertFollowUpOpen('completed'))).toBe('CONFLICT')
    expect(errorCodeOf(() => assertFollowUpOpen('cancelled'))).toBe('CONFLICT')
  })

  it('updates only the provided fields and clears blank optional values', () => {
    expect(buildFollowUpUpdates(newLead, {})).toEqual({})
    expect(buildFollowUpUpdates(newLead, { customerName: 'Asha Rao', message: '' })).toEqual({
      customerName: 'Asha Rao',
      message: null,
    })
    expect(buildFollowUpUpdates(newLead, { customerEmail: '', travelDate: '', phone: '9876543210' })).toEqual({
      customerEmail: null,
      travelDate: null,
      phone: '9876543210',
    })
  })

  it('reprices a new lead when the traveller count changes', () => {
    expect(buildFollowUpUpdates(newLead, { travellers: 3 })).toEqual({
      travellers: 3,
      estimatePaise: 6000000,
      finalPricePaise: 6000000,
    })
    expect(buildFollowUpUpdates(newLead, { travellers: 2 })).toEqual({})
  })

  it('leaves prices alone once the enquiry has moved on or been quoted', () => {
    expect(buildFollowUpUpdates({ ...newLead, status: 'pending' }, { travellers: 4 })).toEqual({ travellers: 4 })
    expect(buildFollowUpUpdates({ ...newLead, status: 'in_progress' }, { travellers: 4 })).toEqual({ travellers: 4 })
    expect(buildFollowUpUpdates({ ...newLead, baseCostPaise: 1500000 }, { travellers: 4 })).toEqual({ travellers: 4 })
  })

  it('saves the trip preferences and traveller groups from the later steps', () => {
    expect(
      buildFollowUpUpdates(newLead, {
        travellers: 4,
        adults: 2,
        children: 1,
        infants: 1,
        seniors: 0,
        durationPreference: '5_6_days',
        travelMode: 'train',
        itineraryStyle: 'balanced',
      }),
    ).toEqual({
      travellers: 4,
      estimatePaise: 8000000,
      finalPricePaise: 8000000,
      adults: 2,
      children: 1,
      infants: 1,
      seniors: 0,
      durationPreference: '5_6_days',
      travelMode: 'train',
      itineraryStyle: 'balanced',
    })
  })

  it('rejects traveller groups that do not add up to the travellers', () => {
    expect(
      errorCodeOf(() => buildFollowUpUpdates(newLead, { travellers: 3, adults: 2, children: 0, infants: 0, seniors: 0 })),
    ).toBe('BAD_REQUEST')
  })

  it('treats a follow-up with all three trip preferences as the finished booking form', () => {
    expect(completesBookingForm({ durationPreference: '5_6_days', travelMode: 'train', itineraryStyle: 'easy' })).toBe(true)
    expect(completesBookingForm({ durationPreference: '5_6_days', travelMode: 'train' })).toBe(false)
    expect(completesBookingForm({ customerName: 'Asha', phone: '9876543210' })).toBe(false)
  })
})
