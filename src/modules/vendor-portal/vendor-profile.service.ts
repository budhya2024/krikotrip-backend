import { and, count, eq, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import { enquiries, vendors, type InsertVendor, type Vendor, type VendorAvailabilitySetting } from '@/db/schema'
import { recordVendorMemberVisit } from '@/integrations/auth/vendor-membership'
import { auditLog } from '@/modules/audit/audit.service'
import { normalizeEmail } from '@/modules/auth/auth.policy'
import { notify } from '@/modules/notifications/notifications.service'
import { buildVendorTerritoriesMap } from '@/modules/vendors/vendors.service'
import { AppError } from '@/shared/errors'
import {
  averageResponseMinutes,
  RESPONSE_TIME_WINDOW_DAYS,
  resolveVendorAvailability,
} from './vendor-portal.policy'
import {
  bookingScope,
  findPortalMember,
  findPortalVendor,
  leadScope,
  responseTimeWindowCondition,
  tourStatusCondition,
} from './vendor-portal.repository'
import type { PortalActor, PortalAuditContext } from './vendor-portal.types'

export interface UpdateVendorProfileInput {
  businessName?: string | undefined
  contactPerson?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  location?: string | undefined
  gstNumber?: string | null | undefined
  availability?: VendorAvailabilitySetting | undefined
  maxActiveBookings?: number | null | undefined
}

const countEnquiries = async (where: SQL | undefined) => {
  const [row] = await db.select({ total: count() }).from(enquiries).where(where)
  return Number(row?.total ?? 0)
}

const loadResponseMinutes = async (vendorId: string, now: Date) => {
  const since = new Date(now.getTime() - RESPONSE_TIME_WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const rows = await db
    .select({ assignedAt: enquiries.vendorAssignedAt, respondedAt: enquiries.vendorRespondedAt })
    .from(enquiries)
    .where(responseTimeWindowCondition(vendorId, since))
  return averageResponseMinutes(
    rows.flatMap((row) => (row.assignedAt && row.respondedAt ? [{ assignedAt: row.assignedAt, respondedAt: row.respondedAt }] : [])),
  )
}

const buildVendorProfile = async (vendor: Vendor) => {
  const [territoriesMap, assignedLeads, activeBookings, completedTours, averageResponse] = await Promise.all([
    buildVendorTerritoriesMap([vendor.id]),
    countEnquiries(leadScope(vendor.id)),
    countEnquiries(and(bookingScope(vendor.id), eq(enquiries.status, 'confirmed'))),
    countEnquiries(and(bookingScope(vendor.id), tourStatusCondition('completed'))),
    loadResponseMinutes(vendor.id, new Date()),
  ])
  return {
    id: vendor.id,
    code: vendor.code,
    businessName: vendor.businessName,
    contactPerson: vendor.contactPerson,
    email: vendor.email,
    phone: vendor.phone,
    location: vendor.location,
    territories: (territoriesMap.get(vendor.id) ?? []).map((territory) => ({
      id: territory.id,
      name: territory.name,
      slug: territory.slug,
    })),
    assignedLeads,
    activeBookings,
    maxActiveBookings: vendor.maxActiveBookings,
    completedTours,
    ratingAvg: Number(vendor.ratingAvg),
    averageResponseMinutes: averageResponse,
    status: vendor.status,
    availability: resolveVendorAvailability({
      setting: vendor.availability,
      activeBookings,
      maxActiveBookings: vendor.maxActiveBookings,
    }),
    availabilitySetting: vendor.availability,
    gstNumber: vendor.gstNumber,
    commissionPercent: Number(vendor.commissionPercent),
    joinedAt: vendor.createdAt.toISOString(),
  }
}

export const getVendorProfile = async (vendorId: string) => buildVendorProfile(await findPortalVendor(vendorId))

export const getVendorSession = async (actor: PortalActor) => {
  const [member, vendor] = await Promise.all([findPortalMember(db, actor.memberId), getVendorProfile(actor.vendorId)])
  await recordVendorMemberVisit(member.id)
  return {
    member: { id: member.id, name: member.name, email: member.email, role: member.portalRole, status: member.status },
    vendor,
  }
}

const profileUpdates = (input: UpdateVendorProfileInput): Partial<InsertVendor> => ({
  ...(input.businessName !== undefined ? { businessName: input.businessName.trim() } : {}),
  ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson.trim() } : {}),
  ...(input.email !== undefined ? { email: normalizeEmail(input.email) } : {}),
  ...(input.phone !== undefined ? { phone: input.phone.trim() } : {}),
  ...(input.location !== undefined ? { location: input.location.trim() } : {}),
  ...(input.gstNumber !== undefined ? { gstNumber: input.gstNumber?.trim() || null } : {}),
  ...(input.availability !== undefined ? { availability: input.availability } : {}),
  ...(input.maxActiveBookings !== undefined ? { maxActiveBookings: input.maxActiveBookings } : {}),
})

export const updateVendorProfile = async (
  actor: PortalActor,
  input: UpdateVendorProfileInput,
  auditContext?: PortalAuditContext,
) => {
  const updates = profileUpdates(input)
  if (Object.keys(updates).length === 0) {
    throw new AppError('BAD_REQUEST', 'Nothing to update')
  }
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(vendors)
      .set(updates)
      .where(eq(vendors.id, actor.vendorId))
      .returning()
    if (!row) {
      throw new AppError('NOT_FOUND', 'Vendor not found')
    }
    await auditLog(tx, {
      actorUserId: actor.userId,
      actorType: 'vendor_member',
      action: 'vendor.profile_update',
      entityType: 'vendor',
      entityId: actor.vendorId,
      changes: { ...input },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
    await notify(tx, {
      type: 'vendor',
      title: 'Vendor updated their profile',
      body: `${row.businessName} updated ${Object.keys(updates).join(', ')} from the partner portal.`,
      entityType: 'vendor',
      entityId: actor.vendorId,
      targetTab: 'vendors',
    })
    return row
  })
  return buildVendorProfile(updated)
}
