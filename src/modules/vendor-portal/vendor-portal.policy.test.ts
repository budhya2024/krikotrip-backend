import { describe, expect, it } from 'bun:test'
import {
  addDaysToIsoDate,
  assertKeepsActiveAdmin,
  assertLeadConvertible,
  assertMemberInvitable,
  assertNotSelfRemoval,
  averageResponseMinutes,
  buildInviteUrl,
  businessDateOf,
  generateInviteToken,
  hashInviteToken,
  INVITE_TTL_MS,
  inviteExpiryFrom,
  isInvitePending,
  leadResponseNoteIssue,
  redactLeadContact,
  resolveDashboardRange,
  resolveInvitationState,
  resolveLeadSource,
  resolvePayoutProgress,
  resolvePortalLeadStatus,
  resolveResponseDeadline,
  resolveReturnDate,
  resolveTourStatus,
  resolveTourStatusChange,
  resolveVendorAvailability,
  type MemberRoleState,
} from './vendor-portal.policy'

describe('vendor portal policy', () => {
  describe('lead status', () => {
    it('maps vendor lead states to portal statuses', () => {
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'sent_to_vendor', enquiryStatus: 'new', confirmedAt: null })).toBe('new')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'declined', enquiryStatus: 'new', confirmedAt: null })).toBe('rejected')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'accepted', enquiryStatus: 'in_progress', confirmedAt: null })).toBe('accepted')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'unassigned', enquiryStatus: 'new', confirmedAt: null })).toBeNull()
    })

    it('treats confirmed, completed or previously confirmed enquiries as converted', () => {
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'accepted', enquiryStatus: 'confirmed', confirmedAt: new Date() })).toBe('converted')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'accepted', enquiryStatus: 'completed', confirmedAt: null })).toBe('converted')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'accepted', enquiryStatus: 'cancelled', confirmedAt: new Date() })).toBe('converted')
      expect(resolvePortalLeadStatus({ vendorLeadStatus: 'accepted', enquiryStatus: 'cancelled', confirmedAt: null })).toBe('accepted')
    })

    it('only converts accepted leads', () => {
      expect(() => assertLeadConvertible('accepted')).not.toThrow()
      expect(() => assertLeadConvertible('new')).toThrow(/Only accepted leads/)
      expect(() => assertLeadConvertible('converted')).toThrow(/already a booking/)
    })

    it('maps enquiry sources to lead sources', () => {
      expect(resolveLeadSource('package_booking')).toBe('website')
      expect(resolveLeadSource('hero_search')).toBe('website')
      expect(resolveLeadSource('callback_request')).toBe('callback')
      expect(resolveLeadSource('admin')).toBe('phone')
      expect(resolveLeadSource('chatbot')).toBe('other')
    })

    it('requires a reason of at least five characters to decline', () => {
      expect(leadResponseNoteIssue('accepted', null)).toBeNull()
      expect(leadResponseNoteIssue('declined', ' no ')).toMatch(/at least 5/)
      expect(leadResponseNoteIssue('declined', 'Fully booked')).toBeNull()
    })
  })

  describe('redaction', () => {
    const contact = {
      name: 'Asha  Menon Rao',
      email: 'asha@example.com',
      phone: '9876543210',
      phoneCountryCode: '+91',
      message: 'Vegetarian meals please',
    }

    it('shows only the first name until the lead is accepted', () => {
      for (const status of ['new', 'rejected'] as const) {
        expect(redactLeadContact(contact, status)).toEqual({
          name: 'Asha',
          email: null,
          phone: null,
          phoneCountryCode: null,
          message: null,
        })
      }
    })

    it('shows full contact details once accepted or converted', () => {
      expect(redactLeadContact(contact, 'accepted')).toEqual(contact)
      expect(redactLeadContact(contact, 'converted')).toEqual(contact)
    })
  })

  describe('dates', () => {
    it('computes the response deadline from the assignment time', () => {
      const assignedAt = new Date('2026-12-10T10:00:00.000Z')
      expect(resolveResponseDeadline(assignedAt, 24)?.toISOString()).toBe('2026-12-11T10:00:00.000Z')
      expect(resolveResponseDeadline(null, 24)).toBeNull()
    })

    it('prefers the stored return date, then travel date plus package nights', () => {
      expect(resolveReturnDate({ returnDate: '2027-01-09', travelDate: '2027-01-01', packageNights: 4 })).toBe('2027-01-09')
      expect(resolveReturnDate({ returnDate: null, travelDate: '2027-12-30', packageNights: 4 })).toBe('2028-01-03')
      expect(resolveReturnDate({ returnDate: null, travelDate: '2027-01-01', packageNights: null })).toBeNull()
      expect(resolveReturnDate({ returnDate: null, travelDate: null, packageNights: 3 })).toBeNull()
      expect(addDaysToIsoDate('not-a-date', 1)).toBeNull()
    })

    it('uses the India business date', () => {
      expect(businessDateOf(new Date('2026-12-13T19:00:00.000Z'))).toBe('2026-12-14')
    })
  })

  describe('tour status', () => {
    it('derives the tour status from the enquiry', () => {
      expect(resolveTourStatus('cancelled', new Date())).toBe('cancelled')
      expect(resolveTourStatus('completed', null)).toBe('completed')
      expect(resolveTourStatus('confirmed', new Date())).toBe('ongoing')
      expect(resolveTourStatus('confirmed', null)).toBe('upcoming')
    })

    it('allows starting and completing a tour from the travel date', () => {
      expect(resolveTourStatusChange({ current: 'upcoming', target: 'ongoing', travelDate: '2026-12-10', today: '2026-12-10' }))
        .toEqual({ startsTrip: true, completes: false })
      expect(resolveTourStatusChange({ current: 'ongoing', target: 'completed', travelDate: '2026-12-10', today: '2026-12-12' }))
        .toEqual({ startsTrip: false, completes: true })
      expect(resolveTourStatusChange({ current: 'upcoming', target: 'completed', travelDate: '2026-12-10', today: '2026-12-12' }))
        .toEqual({ startsTrip: false, completes: true })
    })

    it('refuses early, repeated and closed tour status changes', () => {
      expect(() => resolveTourStatusChange({ current: 'upcoming', target: 'ongoing', travelDate: '2026-12-20', today: '2026-12-13' }))
        .toThrow(/from the travel date/)
      expect(() => resolveTourStatusChange({ current: 'upcoming', target: 'ongoing', travelDate: null, today: '2026-12-13' }))
        .toThrow(/no travel date/)
      expect(() => resolveTourStatusChange({ current: 'ongoing', target: 'ongoing', travelDate: '2026-12-10', today: '2026-12-13' }))
        .toThrow(/already ongoing/)
      expect(() => resolveTourStatusChange({ current: 'completed', target: 'completed', travelDate: '2026-12-10', today: '2026-12-13' }))
        .toThrow(/already completed/)
      expect(() => resolveTourStatusChange({ current: 'cancelled', target: 'ongoing', travelDate: '2026-12-10', today: '2026-12-13' }))
        .toThrow(/already cancelled/)
    })
  })

  describe('availability and performance', () => {
    it('derives availability from the setting and capacity', () => {
      expect(resolveVendorAvailability({ setting: 'unavailable', activeBookings: 0, maxActiveBookings: 10 })).toBe('unavailable')
      expect(resolveVendorAvailability({ setting: 'available', activeBookings: 8, maxActiveBookings: 10 })).toBe('near_capacity')
      expect(resolveVendorAvailability({ setting: 'available', activeBookings: 7, maxActiveBookings: 10 })).toBe('available')
      expect(resolveVendorAvailability({ setting: 'available', activeBookings: 50, maxActiveBookings: null })).toBe('available')
    })

    it('averages response minutes and ignores impossible durations', () => {
      const assignedAt = new Date('2026-12-01T10:00:00.000Z')
      expect(averageResponseMinutes([])).toBeNull()
      expect(
        averageResponseMinutes([
          { assignedAt, respondedAt: new Date('2026-12-01T10:30:00.000Z') },
          { assignedAt, respondedAt: new Date('2026-12-01T11:30:00.000Z') },
          { assignedAt, respondedAt: new Date('2026-12-01T09:00:00.000Z') },
        ]),
      ).toBe(60)
    })

    it('derives payout progress from the vendor share', () => {
      expect(resolvePayoutProgress(100000, 0)).toBe('pending')
      expect(resolvePayoutProgress(100000, 40000)).toBe('partial')
      expect(resolvePayoutProgress(100000, 100000)).toBe('paid')
      expect(resolvePayoutProgress(null, 5000)).toBe('paid')
    })
  })

  describe('dashboard range', () => {
    const now = new Date('2026-12-13T06:00:00.000Z')

    it('resolves preset periods in India time', () => {
      expect(resolveDashboardRange({ period: 'all' }, now)).toEqual({ fromDate: null, toDate: null, start: null, endExclusive: null })
      const month = resolveDashboardRange({ period: 'month' }, now)
      expect(month.fromDate).toBe('2026-12-01')
      expect(month.toDate).toBe('2026-12-13')
      expect(month.start?.toISOString()).toBe('2026-11-30T18:30:00.000Z')
      expect(month.endExclusive?.toISOString()).toBe('2026-12-13T18:30:00.000Z')
      expect(resolveDashboardRange({ period: 'week' }, now).fromDate).toBe('2026-12-07')
      expect(resolveDashboardRange({ period: 'year' }, now).fromDate).toBe('2026-01-01')
      expect(resolveDashboardRange({ period: 'today' }, now).fromDate).toBe('2026-12-13')
    })

    it('lets explicit dates override the period and rejects reversed ranges', () => {
      const range = resolveDashboardRange({ period: 'today', from: '2026-01-01', to: '2026-03-31' }, now)
      expect(range.fromDate).toBe('2026-01-01')
      expect(range.toDate).toBe('2026-03-31')
      expect(resolveDashboardRange({ period: 'all', from: '2026-02-01' }, now).toDate).toBeNull()
      expect(() => resolveDashboardRange({ period: 'all', from: '2026-03-01', to: '2026-02-01' }, now)).toThrow()
    })
  })

  describe('invitation tokens', () => {
    it('generates distinct url-safe tokens and stores only a sha-256 hash', () => {
      const token = generateInviteToken()
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(generateInviteToken()).not.toBe(token)
      expect(hashInviteToken(token)).toMatch(/^[a-f0-9]{64}$/)
      expect(hashInviteToken(token)).toBe(hashInviteToken(token))
    })

    it('expires invites after 72 hours and builds the portal link', () => {
      const now = new Date('2026-12-13T00:00:00.000Z')
      expect(inviteExpiryFrom(now).getTime() - now.getTime()).toBe(INVITE_TTL_MS)
      expect(INVITE_TTL_MS).toBe(72 * 60 * 60 * 1000)
      expect(buildInviteUrl('http://localhost:5175/', 'a-b_c')).toBe('http://localhost:5175/accept-invite?token=a-b_c')
    })

    it('resolves the invitation state', () => {
      const now = new Date('2026-12-13T00:00:00.000Z')
      const future = new Date('2026-12-14T00:00:00.000Z')
      const past = new Date('2026-12-12T00:00:00.000Z')
      expect(resolveInvitationState({ status: 'invited', inviteTokenHash: 'h', inviteExpiresAt: future }, now)).toBe('valid')
      expect(resolveInvitationState({ status: 'invited', inviteTokenHash: 'h', inviteExpiresAt: past }, now)).toBe('expired')
      expect(resolveInvitationState({ status: 'active', inviteTokenHash: 'h', inviteExpiresAt: future }, now)).toBe('invalid')
      expect(resolveInvitationState({ status: 'invited', inviteTokenHash: null, inviteExpiresAt: null }, now)).toBe('invalid')
      expect(isInvitePending({ status: 'invited', inviteTokenHash: 'h', inviteExpiresAt: future }, now)).toBe(true)
    })

    it('only re-invites members who have not joined', () => {
      expect(() => assertMemberInvitable('invited')).not.toThrow()
      expect(() => assertMemberInvitable('active')).toThrow()
      expect(() => assertMemberInvitable('disabled')).toThrow()
    })
  })

  describe('member rules', () => {
    const members: MemberRoleState[] = [
      { id: 'admin-1', role: 'vendor_admin', status: 'active' },
      { id: 'manager-1', role: 'vendor_manager', status: 'active' },
      { id: 'admin-2', role: 'vendor_admin', status: 'disabled' },
    ]

    it('refuses removing, disabling or demoting the last active vendor admin', () => {
      expect(() => assertKeepsActiveAdmin(members, { memberId: 'admin-1', removed: true })).toThrow(/at least one active vendor admin/)
      expect(() => assertKeepsActiveAdmin(members, { memberId: 'admin-1', status: 'disabled' })).toThrow()
      expect(() => assertKeepsActiveAdmin(members, { memberId: 'admin-1', role: 'staff' })).toThrow()
    })

    it('allows changes that keep an active vendor admin', () => {
      expect(() => assertKeepsActiveAdmin(members, { memberId: 'manager-1', removed: true })).not.toThrow()
      expect(() => assertKeepsActiveAdmin(members, { memberId: 'admin-2', removed: true })).not.toThrow()
      const twoAdmins: MemberRoleState[] = [...members, { id: 'admin-3', role: 'vendor_admin', status: 'active' }]
      expect(() => assertKeepsActiveAdmin(twoAdmins, { memberId: 'admin-1', role: 'staff' })).not.toThrow()
    })

    it('stops members from removing or disabling themselves', () => {
      expect(() => assertNotSelfRemoval('admin-1', { memberId: 'admin-1', removed: true })).toThrow(/remove yourself/)
      expect(() => assertNotSelfRemoval('admin-1', { memberId: 'admin-1', status: 'disabled' })).toThrow(/disable yourself/)
      expect(() => assertNotSelfRemoval('admin-1', { memberId: 'admin-1', role: 'vendor_manager' })).not.toThrow()
      expect(() => assertNotSelfRemoval(null, { memberId: 'admin-1', removed: true })).not.toThrow()
    })
  })
})
