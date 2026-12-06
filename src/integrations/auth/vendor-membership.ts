import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { vendorMembers, vendors } from '@/db/schema'
import { AppError } from '@/shared/errors'
import {
  decideVendorMembership,
  type VendorMemberContext,
  type VendorMembershipDecision,
} from './vendor-membership.policy'

const loadMembershipCandidates = (userId: string) =>
  db
    .select({
      memberId: vendorMembers.id,
      vendorId: vendorMembers.vendorId,
      role: vendorMembers.portalRole,
      memberStatus: vendorMembers.status,
      vendorStatus: vendors.status,
      portalAccess: vendors.portalAccess,
      vendorDeletedAt: vendors.deletedAt,
    })
    .from(vendorMembers)
    .innerJoin(vendors, eq(vendors.id, vendorMembers.vendorId))
    .where(eq(vendorMembers.userId, userId))

export const decideVendorMembershipForUser = async (userId: string): Promise<VendorMembershipDecision> => {
  const rows = await loadMembershipCandidates(userId)
  return decideVendorMembership(
    rows.map(({ vendorDeletedAt, ...row }) => ({ ...row, vendorDeleted: vendorDeletedAt !== null })),
  )
}

export const resolveVendorMembership = async (userId: string): Promise<VendorMemberContext> => {
  const decision = await decideVendorMembershipForUser(userId)
  if (!decision.allowed) {
    throw new AppError('FORBIDDEN', decision.reason)
  }
  return decision.membership
}

export const recordVendorMemberVisit = async (memberId: string) => {
  await db.update(vendorMembers).set({ lastSeenAt: new Date() }).where(eq(vendorMembers.id, memberId))
}
