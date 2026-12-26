import { describe, expect, it } from 'bun:test'
import {
  assertLeadBroadcastable,
  assertLeadOpenForVendorChanges,
  assertOfferOpenForResponse,
  assertVendorCanCancel,
  canAutoOfferLead,
  closesOpenLeadOffers,
  durationPreferenceLabel,
  lastVendorCancelDate,
  LEAD_TAKEN_MESSAGE,
  leadOwnerId,
  leadStatusForOpenOffers,
  redactLeadContact,
  resolvePortalLeadStatus,
  statusAfterVendorCancel,
  statusOnLeadOwnership,
  uniqueRecipientEmails,
  vendorCancelBlock,
  VENDOR_PAYMENTS_RECORDED_MESSAGE,
  type PortalLeadStatusInput,
  type VendorCancelInput,
} from './lead-offer.policy'

const vendorId = 'vendor-a'
const otherVendorId = 'vendor-b'

const offerState = (overrides: Partial<PortalLeadStatusInput> = {}): PortalLeadStatusInput => ({
  vendorId,
  offerStatus: 'open',
  enquiryStatus: 'new',
  confirmedAt: null,
  vendorLeadStatus: 'sent_to_vendor',
  assignedVendorId: null,
  ...overrides,
})

const cancelInput = (overrides: Partial<VendorCancelInput> = {}): VendorCancelInput => ({
  enquiryStatus: 'in_progress',
  tripStartedAt: null,
  hasVendorPayments: false,
  travelDate: '2027-01-02',
  cutoffDays: 3,
  today: '2026-12-29',
  ...overrides,
})

describe('lead offer policy', () => {
  describe('portal lead status', () => {
    it('shows an open offer on an open lead as new and on a closed lead as closed', () => {
      expect(resolvePortalLeadStatus(offerState())).toBe('new')
      expect(resolvePortalLeadStatus(offerState({ enquiryStatus: 'cancelled' }))).toBe('closed')
      expect(resolvePortalLeadStatus(offerState({ enquiryStatus: 'completed' }))).toBe('closed')
    })

    it('shows an accepted offer as accepted until the enquiry is converted, and closed once admin cancels it', () => {
      const owned = { offerStatus: 'accepted' as const, vendorLeadStatus: 'accepted' as const, assignedVendorId: vendorId }
      expect(resolvePortalLeadStatus(offerState({ ...owned, enquiryStatus: 'in_progress' }))).toBe('accepted')
      expect(resolvePortalLeadStatus(offerState({ ...owned, enquiryStatus: 'confirmed', confirmedAt: new Date() }))).toBe('converted')
      expect(resolvePortalLeadStatus(offerState({ ...owned, enquiryStatus: 'completed' }))).toBe('converted')
      expect(resolvePortalLeadStatus(offerState({ ...owned, enquiryStatus: 'cancelled', confirmedAt: null }))).toBe('closed')
      expect(resolvePortalLeadStatus(offerState({ ...owned, enquiryStatus: 'cancelled', confirmedAt: new Date() }))).toBe('closed')
    })

    it('tells a vendor whose offer closed whether another vendor took the lead', () => {
      expect(
        resolvePortalLeadStatus(
          offerState({ offerStatus: 'closed', vendorLeadStatus: 'accepted', assignedVendorId: otherVendorId }),
        ),
      ).toBe('taken')
      expect(resolvePortalLeadStatus(offerState({ offerStatus: 'closed', vendorLeadStatus: 'unassigned' }))).toBe('closed')
    })

    it('maps declined, cancelled and removed offers', () => {
      expect(resolvePortalLeadStatus(offerState({ offerStatus: 'declined' }))).toBe('rejected')
      expect(resolvePortalLeadStatus(offerState({ offerStatus: 'cancelled' }))).toBe('cancelled')
      expect(resolvePortalLeadStatus(offerState({ offerStatus: 'removed' }))).toBe('reassigned')
    })

    it('only treats an accepted lead status as owned', () => {
      expect(leadOwnerId({ vendorLeadStatus: 'accepted', assignedVendorId: vendorId })).toBe(vendorId)
      expect(leadOwnerId({ vendorLeadStatus: 'sent_to_vendor', assignedVendorId: vendorId })).toBeNull()
    })
  })

  describe('contact visibility', () => {
    const contact = {
      name: 'Asha Menon Rao',
      email: 'asha@example.com',
      phone: '9876543210',
      phoneCountryCode: '+91',
      message: 'Vegetarian meals please',
    }

    it('hides the whole guest contact, including the name, until the vendor owns the lead', () => {
      for (const status of ['new', 'rejected', 'taken', 'closed', 'cancelled', 'reassigned'] as const) {
        expect(redactLeadContact(contact, status)).toEqual({
          name: null,
          email: null,
          phone: null,
          phoneCountryCode: null,
          message: null,
        })
      }
    })

    it('shows the contact to the owning vendor', () => {
      expect(redactLeadContact(contact, 'accepted')).toEqual(contact)
      expect(redactLeadContact(contact, 'converted')).toEqual(contact)
    })
  })

  describe('vendor cancellation cut-off', () => {
    it('ends the cancellation window the day before travel date minus the cut-off days', () => {
      expect(lastVendorCancelDate('2027-01-02', 3)).toBe('2026-12-29')
      expect(lastVendorCancelDate('2027-01-02', 0)).toBe('2027-01-01')
      expect(lastVendorCancelDate('not-a-date', 3)).toBeNull()
    })

    it('allows cancelling up to and including the last day and refuses from the day after', () => {
      expect(vendorCancelBlock(cancelInput({ today: '2026-12-29' }))).toBeNull()
      expect(vendorCancelBlock(cancelInput({ today: '2026-12-30' }))).not.toBeNull()
      expect(vendorCancelBlock(cancelInput({ today: '2026-12-30' }))).toBe(
        'The cancellation window closed on 29 Dec 2026. Call KrikoTrip to cancel this trip.',
      )
    })

    it('always allows cancelling a lead without a travel date', () => {
      expect(vendorCancelBlock(cancelInput({ travelDate: null, today: '2030-01-01' }))).toBeNull()
    })

    it('refuses started, closed or vendor-paid trips', () => {
      expect(vendorCancelBlock(cancelInput({ tripStartedAt: new Date() }))).toMatch(/already started/)
      expect(vendorCancelBlock(cancelInput({ enquiryStatus: 'completed' }))).toMatch(/can no longer be cancelled/)
      expect(vendorCancelBlock(cancelInput({ enquiryStatus: 'cancelled' }))).toMatch(/can no longer be cancelled/)
      expect(vendorCancelBlock(cancelInput({ hasVendorPayments: true }))).toBe(VENDOR_PAYMENTS_RECORDED_MESSAGE)
      expect(() => assertVendorCanCancel(cancelInput({ hasVendorPayments: true }))).toThrow(VENDOR_PAYMENTS_RECORDED_MESSAGE)
      expect(() => assertVendorCanCancel(cancelInput())).not.toThrow()
    })

    it('moves a cancelled trip back to pending', () => {
      expect(statusAfterVendorCancel('confirmed')).toBe('pending')
      expect(statusAfterVendorCancel('in_progress')).toBe('pending')
      expect(statusAfterVendorCancel('pending')).toBe('pending')
      expect(statusAfterVendorCancel('new')).toBe('new')
    })
  })

  describe('responses and ownership', () => {
    const response = {
      vendorId,
      offerStatus: 'open' as const,
      enquiryStatus: 'new' as const,
      vendorLeadStatus: 'sent_to_vendor' as const,
      assignedVendorId: null,
    }

    it('accepts a response to an open offer on a lead sent to vendors', () => {
      expect(() => assertOfferOpenForResponse(response)).not.toThrow()
    })

    it('tells the losing vendor that another partner accepted the lead', () => {
      expect(() =>
        assertOfferOpenForResponse({ ...response, vendorLeadStatus: 'accepted', assignedVendorId: otherVendorId }),
      ).toThrow(LEAD_TAKEN_MESSAGE)
    })

    it('refuses responses to offers that are no longer open', () => {
      expect(() => assertOfferOpenForResponse({ ...response, offerStatus: 'declined' })).toThrow(/no longer open/)
      expect(() => assertOfferOpenForResponse({ ...response, enquiryStatus: 'cancelled' })).toThrow(/no longer open/)
      expect(() =>
        assertOfferOpenForResponse({
          ...response,
          offerStatus: 'accepted',
          vendorLeadStatus: 'accepted',
          assignedVendorId: vendorId,
        }),
      ).toThrow(/already accepted/)
    })

    it('moves new and pending leads to in progress when a vendor takes them', () => {
      expect(statusOnLeadOwnership('new')).toBe('in_progress')
      expect(statusOnLeadOwnership('pending')).toBe('in_progress')
      expect(statusOnLeadOwnership('in_progress')).toBe('in_progress')
      expect(statusOnLeadOwnership('confirmed')).toBe('confirmed')
    })

    it('closes open offers once a lead is confirmed, completed or cancelled', () => {
      expect(closesOpenLeadOffers('confirmed')).toBe(true)
      expect(closesOpenLeadOffers('completed')).toBe(true)
      expect(closesOpenLeadOffers('cancelled')).toBe(true)
      expect(closesOpenLeadOffers('new')).toBe(false)
      expect(closesOpenLeadOffers('pending')).toBe(false)
      expect(closesOpenLeadOffers('in_progress')).toBe(false)
    })

    it('keeps a lead with vendors only while an offer is open', () => {
      expect(leadStatusForOpenOffers(2)).toBe('sent_to_vendor')
      expect(leadStatusForOpenOffers(0)).toBe('unassigned')
    })

    it('refuses vendor changes on closed leads', () => {
      expect(() => assertLeadOpenForVendorChanges('cancelled')).toThrow(/not allowed/)
      expect(() => assertLeadOpenForVendorChanges('in_progress')).not.toThrow()
    })
  })

  describe('broadcast and automatic offer', () => {
    const lead = {
      status: 'new' as const,
      destinationId: 'destination-1',
      vendorLeadStatus: 'unassigned' as const,
      assignedVendorId: null,
    }

    it('broadcasts open leads that have a destination and no owner', () => {
      expect(() => assertLeadBroadcastable(lead)).not.toThrow()
      expect(() => assertLeadBroadcastable({ ...lead, vendorLeadStatus: 'sent_to_vendor' })).not.toThrow()
    })

    it('refuses closed or owned leads with a conflict and leads without a destination with a bad request', () => {
      expect(() => assertLeadBroadcastable({ ...lead, status: 'cancelled' })).toThrow(/cannot be sent/)
      expect(() =>
        assertLeadBroadcastable({ ...lead, vendorLeadStatus: 'accepted', assignedVendorId: vendorId }),
      ).toThrow(/already has a partner/)
      expect(() => assertLeadBroadcastable({ ...lead, destinationId: null })).toThrow(/Add a destination/)
    })

    it('offers a lead automatically only once, when it is open, unassigned and has a destination', () => {
      expect(canAutoOfferLead(lead, false)).toBe(true)
      expect(canAutoOfferLead(lead, true)).toBe(false)
      expect(canAutoOfferLead({ ...lead, destinationId: null }, false)).toBe(false)
      expect(canAutoOfferLead({ ...lead, status: 'cancelled' }, false)).toBe(false)
      expect(canAutoOfferLead({ ...lead, vendorLeadStatus: 'sent_to_vendor' }, false)).toBe(false)
    })
  })

  describe('emails', () => {
    it('deduplicates recipient emails case-insensitively and drops blanks', () => {
      expect(uniqueRecipientEmails(['Ops@Vendor.com', 'ops@vendor.com ', null, '', 'manager@vendor.com'])).toEqual([
        'ops@vendor.com',
        'manager@vendor.com',
      ])
    })

    it('labels trip durations', () => {
      expect(durationPreferenceLabel('5_6_days')).toBe('5-6 days')
      expect(durationPreferenceLabel(null)).toBeNull()
    })
  })
})
