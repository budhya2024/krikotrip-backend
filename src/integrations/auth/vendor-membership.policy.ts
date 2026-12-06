import type { VendorMemberStatus, VendorPortalRole, VendorStatus } from '@/db/schema/vendors'

export interface VendorMemberContext {
  vendorId: string
  memberId: string
  role: VendorPortalRole
}

export interface VendorMembershipCandidate extends VendorMemberContext {
  memberStatus: VendorMemberStatus
  vendorStatus: VendorStatus
  portalAccess: boolean
  vendorDeleted: boolean
}

export type VendorMembershipDecision =
  | { allowed: true; membership: VendorMemberContext }
  | { allowed: false; reason: string }

export const noVendorMembershipReason = 'This account is not a member of any vendor'

export const vendorAccessDenialReason = (candidate: VendorMembershipCandidate): string | null => {
  if (candidate.memberStatus !== 'active') return 'Your vendor membership is not active'
  if (candidate.vendorDeleted || candidate.vendorStatus !== 'active') return 'Your vendor account is not active'
  if (!candidate.portalAccess) return 'Portal access is not enabled for your vendor'
  return null
}

const memberStatusPriority: Record<VendorMemberStatus, number> = { active: 0, invited: 1, disabled: 2 }

export const decideVendorMembership = (
  candidates: readonly VendorMembershipCandidate[],
): VendorMembershipDecision => {
  const ordered = [...candidates].sort(
    (left, right) => memberStatusPriority[left.memberStatus] - memberStatusPriority[right.memberStatus],
  )
  const [first] = ordered
  if (!first) return { allowed: false, reason: noVendorMembershipReason }
  for (const candidate of ordered) {
    if (vendorAccessDenialReason(candidate) === null) {
      return {
        allowed: true,
        membership: { vendorId: candidate.vendorId, memberId: candidate.memberId, role: candidate.role },
      }
    }
  }
  return { allowed: false, reason: vendorAccessDenialReason(first) ?? noVendorMembershipReason }
}

export const hasVendorRole = (role: VendorPortalRole, allowedRoles: readonly VendorPortalRole[] | undefined): boolean =>
  !allowedRoles || allowedRoles.length === 0 || allowedRoles.includes(role)
