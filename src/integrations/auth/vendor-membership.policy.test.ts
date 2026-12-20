import { describe, expect, it } from 'bun:test'
import {
  decideVendorMembership,
  hasVendorRole,
  noVendorMembershipReason,
  type VendorMembershipCandidate,
  vendorAccessDenialReason,
} from './vendor-membership.policy'

const candidate = (overrides: Partial<VendorMembershipCandidate> = {}): VendorMembershipCandidate => ({
  vendorId: 'vendor-a',
  memberId: 'member-a',
  role: 'vendor_admin',
  memberStatus: 'active',
  vendorStatus: 'active',
  portalAccess: true,
  vendorDeleted: false,
  ...overrides,
})

describe('vendor membership policy', () => {
  it('allows an active member of an active vendor with portal access', () => {
    expect(vendorAccessDenialReason(candidate())).toBeNull()
  })

  it('explains each reason access is denied', () => {
    expect(vendorAccessDenialReason(candidate({ memberStatus: 'disabled' }))).toBe('Your access to this partner account is turned off. Please contact your account admin.')
    expect(vendorAccessDenialReason(candidate({ memberStatus: 'invited' }))).toBe('Your access to this partner account is turned off. Please contact your account admin.')
    expect(vendorAccessDenialReason(candidate({ vendorStatus: 'suspended' }))).toBe('Your partner account is not approved or is suspended. Please contact KrikoTrip.')
    expect(vendorAccessDenialReason(candidate({ vendorStatus: 'pending_approval' }))).toBe('Your partner account is not approved or is suspended. Please contact KrikoTrip.')
    expect(vendorAccessDenialReason(candidate({ vendorDeleted: true }))).toBe('Your partner account is not approved or is suspended. Please contact KrikoTrip.')
    expect(vendorAccessDenialReason(candidate({ portalAccess: false }))).toBe('Portal login is turned off for your business. Please contact KrikoTrip.')
  })

  it('picks the usable membership and reports the most relevant denial otherwise', () => {
    expect(decideVendorMembership([])).toEqual({ allowed: false, reason: noVendorMembershipReason })

    const usable = candidate({ vendorId: 'vendor-b', memberId: 'member-b', role: 'staff' })
    expect(decideVendorMembership([candidate({ memberStatus: 'disabled' }), usable])).toEqual({
      allowed: true,
      membership: { vendorId: 'vendor-b', memberId: 'member-b', role: 'staff' },
    })

    expect(
      decideVendorMembership([candidate({ memberStatus: 'disabled' }), candidate({ portalAccess: false })]),
    ).toEqual({ allowed: false, reason: 'Portal login is turned off for your business. Please contact KrikoTrip.' })
  })

  it('checks roles only when a role list is given', () => {
    expect(hasVendorRole('staff', undefined)).toBe(true)
    expect(hasVendorRole('staff', [])).toBe(true)
    expect(hasVendorRole('staff', ['vendor_admin'])).toBe(false)
    expect(hasVendorRole('vendor_admin', ['vendor_admin'])).toBe(true)
  })
})
