import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  destinations,
  enquiries,
  enquiryStatusHistory,
  vendorMembers,
  vendorPayouts,
  vendors,
  vendorTerritories,
  vendorTourFeedback,
  type Enquiry,
  type EnquiryVendorLeadStatus,
  type VendorCategory,
  type VendorPayoutStatus,
  type VendorPortalRole,
  type VendorStatus,
} from '@/db/schema'
import { notify } from '@/modules/notifications/notifications.service'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { inviteVendorOwner, listMembers } from '@/modules/vendor-portal/vendor-members.service'
import { auditLog } from '@/modules/audit/audit.service'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import {
  assertValidCommission,
  assertPayoutEditable,
  isActivePayoutStatus,
  resolvePayoutPaidAt,
  assertValidTourRating,
  assertValidVendorTransition,
  calculateVendorRatingAverage,
  formatRegistrationId,
  formatVendorCode,
  getAllowedVendorTransitions,
  resolveVendorLeadAssignment,
  resolveVendorLeadResponse,
} from './vendors.policy'

export interface AuditContext {
  ip?: string | null | undefined
  userAgent?: string | null | undefined
  requestId?: string | null | undefined
}

export interface ListAdminVendorsOptions {
  search?: string | undefined
  status?: VendorStatus | undefined
  category?: VendorCategory | undefined
  destinationId?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export interface CreateAdminVendorInput {
  businessName: string
  contactPerson: string
  email: string
  phone: string
  category: VendorCategory
  location: string
  commissionPercent?: number | undefined
  status?: VendorStatus | undefined
  portalAccess?: boolean | undefined
  portalRole?: VendorPortalRole | undefined
  destinationIds?: string[] | undefined
  notes?: string | null | undefined
  gstNumber?: string | null | undefined
  maxActiveBookings?: number | null | undefined
}

export interface UpdateAdminVendorInput {
  businessName?: string | undefined
  contactPerson?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  category?: VendorCategory | undefined
  location?: string | undefined
  commissionPercent?: number | undefined
  notes?: string | null | undefined
  gstNumber?: string | null | undefined
  maxActiveBookings?: number | null | undefined
}

export interface CreateVendorPayoutInput {
  enquiryId?: string | null | undefined
  amountPaise: number
  status?: VendorPayoutStatus | undefined
  reference?: string | null | undefined
  paidAt?: string | null | undefined
  notes?: string | null | undefined
}

export interface UpdateVendorPayoutInput {
  amountPaise?: number | undefined
  status?: VendorPayoutStatus | undefined
  reference?: string | null | undefined
  paidAt?: string | null | undefined
  notes?: string | null | undefined
}

export interface AssignVendorLeadInput {
  vendorId: string | null
  note?: string | null | undefined
}

export interface RecordVendorLeadResponseInput {
  decision: 'accepted' | 'declined'
  note?: string | null | undefined
}

export type VendorLeadResponseActor =
  | { type: 'super_admin'; userId: string }
  | { type: 'vendor_member'; userId: string; vendorId: string }

export interface RecordVendorTourFeedbackInput {
  rating: number
  feedback?: string | null | undefined
}

const resolveTerritoryIds = async (tx: DbTransaction, destinationIds: readonly string[]): Promise<string[]> => {
  const uniqueIds = [...new Set(destinationIds)]
  if (uniqueIds.length === 0) return []
  const found = await tx
    .select({ id: destinations.id })
    .from(destinations)
    .where(and(inArray(destinations.id, uniqueIds), isNull(destinations.deletedAt)))
  if (found.length !== uniqueIds.length) {
    throw new AppError('BAD_REQUEST', 'One or more selected destinations no longer exist')
  }
  return uniqueIds
}

export const buildVendorTerritoriesMap = async (vendorIds: string[]) => {
  if (!vendorIds.length) return new Map<string, Array<{ id: string; name: string; slug: string; region: string | null }>>()

  const territoryRows = await db
    .select({
      vendorId: vendorTerritories.vendorId,
      destinationId: destinations.id,
      name: destinations.name,
      slug: destinations.slug,
      region: destinations.region,
    })
    .from(vendorTerritories)
    .innerJoin(destinations, eq(vendorTerritories.destinationId, destinations.id))
    .where(and(inArray(vendorTerritories.vendorId, vendorIds), isNull(destinations.deletedAt)))

  const map = new Map<string, Array<{ id: string; name: string; slug: string; region: string | null }>>()
  for (const row of territoryRows) {
    const list = map.get(row.vendorId) || []
    list.push({
      id: row.destinationId,
      name: row.name,
      slug: row.slug,
      region: row.region,
    })
    map.set(row.vendorId, list)
  }
  return map
}

const buildVendorAggregatesMap = async (vendorIds: string[]) => {
  if (!vendorIds.length) {
    return new Map<string, { toursCompleted: number; totalPayoutDisbursed: number }>()
  }

  const completedRows = await db
    .select({
      vendorId: enquiries.assignedVendorId,
      completedCount: count(),
    })
    .from(enquiries)
    .where(
      and(
        inArray(enquiries.assignedVendorId, vendorIds),
        eq(enquiries.status, 'completed'),
        isNull(enquiries.deletedAt),
      ),
    )
    .groupBy(enquiries.assignedVendorId)

  const payoutRows = await db
    .select({
      vendorId: vendorPayouts.vendorId,
      payoutTotal: sql<number>`coalesce(sum(${vendorPayouts.amountPaise}), 0)::int`,
    })
    .from(vendorPayouts)
    .where(
      and(
        inArray(vendorPayouts.vendorId, vendorIds),
        eq(vendorPayouts.status, 'paid'),
      ),
    )
    .groupBy(vendorPayouts.vendorId)

  const map = new Map<string, { toursCompleted: number; totalPayoutDisbursed: number }>()
  for (const id of vendorIds) {
    map.set(id, { toursCompleted: 0, totalPayoutDisbursed: 0 })
  }

  for (const row of completedRows) {
    if (row.vendorId) {
      const current = map.get(row.vendorId) || { toursCompleted: 0, totalPayoutDisbursed: 0 }
      current.toursCompleted = Number(row.completedCount)
      map.set(row.vendorId, current)
    }
  }

  for (const row of payoutRows) {
    if (row.vendorId) {
      const current = map.get(row.vendorId) || { toursCompleted: 0, totalPayoutDisbursed: 0 }
      current.totalPayoutDisbursed = Number(row.payoutTotal)
      map.set(row.vendorId, current)
    }
  }

  return map
}

export const listAdminVendors = async (options: ListAdminVendorsOptions = {}) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions = [isNull(vendors.deletedAt)]

  if (options.status) {
    conditions.push(eq(vendors.status, options.status))
  }

  if (options.category) {
    conditions.push(eq(vendors.category, options.category))
  }

  if (options.destinationId) {
    const matchingVendorIds = db
      .select({ vendorId: vendorTerritories.vendorId })
      .from(vendorTerritories)
      .where(eq(vendorTerritories.destinationId, options.destinationId))
    conditions.push(inArray(vendors.id, matchingVendorIds))
  }

  if (options.search?.trim()) {
    const term = `%${options.search.trim()}%`
    const searchFilter = or(
      ilike(vendors.businessName, term),
      ilike(vendors.contactPerson, term),
      ilike(vendors.email, term),
      ilike(vendors.code, term),
      ilike(vendors.registrationId, term),
      ilike(vendors.location, term),
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  const whereClause = and(...conditions)

  const [totalRow] = await db
    .select({ total: count() })
    .from(vendors)
    .where(whereClause)

  const total = Number(totalRow?.total ?? 0)
  const totalPages = Math.max(1, Math.ceil(total / limit))

  const vendorRows = await db
    .select()
    .from(vendors)
    .where(whereClause)
    .orderBy(desc(vendors.createdAt))
    .limit(limit)
    .offset(offset)

  const vendorIds = vendorRows.map((v) => v.id)
  const [territoriesMap, aggregatesMap] = await Promise.all([
    buildVendorTerritoriesMap(vendorIds),
    buildVendorAggregatesMap(vendorIds),
  ])

  const allActiveVendors = await db
    .select({
      status: vendors.status,
      category: vendors.category,
      portalAccess: vendors.portalAccess,
    })
    .from(vendors)
    .where(isNull(vendors.deletedAt))

  const facets = {
    byStatus: {
      pending_approval: 0,
      active: 0,
      suspended: 0,
    } as Record<VendorStatus, number>,
    byCategory: {
      tour_operator: 0,
      resort_hotel: 0,
      transport_fleet: 0,
      adventure_guide: 0,
    } as Record<VendorCategory, number>,
  }

  let totalVendors = 0
  let activeCount = 0
  let pendingApprovalsCount = 0
  let portalAccessCount = 0

  for (const v of allActiveVendors) {
    totalVendors += 1
    if (v.status in facets.byStatus) {
      facets.byStatus[v.status] += 1
    }
    if (v.category in facets.byCategory) {
      facets.byCategory[v.category] += 1
    }
    if (v.status === 'active') activeCount += 1
    if (v.status === 'pending_approval') pendingApprovalsCount += 1
    if (v.portalAccess) portalAccessCount += 1
  }

  const items = vendorRows.map((v) => {
    const territories = territoriesMap.get(v.id) || []
    const aggs = aggregatesMap.get(v.id) || { toursCompleted: 0, totalPayoutDisbursed: 0 }
    return {
      id: v.id,
      code: v.code,
      registrationId: v.registrationId,
      businessName: v.businessName,
      contactPerson: v.contactPerson,
      email: v.email,
      phone: v.phone,
      category: v.category,
      location: v.location,
      commissionPercent: Number(v.commissionPercent),
      status: v.status,
      portalAccess: v.portalAccess,
      ratingAvg: Number(v.ratingAvg),
      notes: v.notes,
      gstNumber: v.gstNumber,
      maxActiveBookings: v.maxActiveBookings,
      availability: v.availability,
      territories,
      assignedDestinations: territories.map((t) => t.name),
      toursCompleted: aggs.toursCompleted,
      totalPayoutDisbursed: aggs.totalPayoutDisbursed,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    }
  })

  return {
    items,
    total,
    page,
    limit,
    totalPages,
    facets,
    stats: {
      totalVendors,
      activeCount,
      pendingApprovalsCount,
      portalAccessCount,
    },
  }
}

const generateUniqueVendorCode = async (category: VendorCategory): Promise<string> => {
  const [result] = await db
    .select({ count: count() })
    .from(vendors)
    .where(eq(vendors.category, category))
  let seq = Number(result?.count ?? 0) + 1
  while (true) {
    const candidate = formatVendorCode(category, seq)
    const [existing] = await db
      .select({ id: vendors.id })
      .from(vendors)
      .where(eq(vendors.code, candidate))
      .limit(1)
    if (!existing) return candidate
    seq += 1
  }
}

const generateUniqueRegistrationId = async (): Promise<string> => {
  const year = new Date().getFullYear()
  const [result] = await db.select({ count: count() }).from(vendors)
  let seq = Number(result?.count ?? 0) + 1
  while (true) {
    const candidate = formatRegistrationId(year, seq)
    const [existing] = await db
      .select({ id: vendors.id })
      .from(vendors)
      .where(eq(vendors.registrationId, candidate))
      .limit(1)
    if (!existing) return candidate
    seq += 1
  }
}

export const createAdminVendor = async (
  input: CreateAdminVendorInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  assertValidCommission(input.commissionPercent ?? 0)

  const code = await generateUniqueVendorCode(input.category)
  const registrationId = await generateUniqueRegistrationId()

  const result = await db.transaction(async (tx) => {
    const [createdVendor] = await tx
      .insert(vendors)
      .values({
        code,
        registrationId,
        businessName: input.businessName.trim(),
        contactPerson: input.contactPerson.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        category: input.category,
        location: input.location.trim(),
        commissionPercent: String(input.commissionPercent ?? 0),
        status: input.status || 'pending_approval',
        portalAccess: input.portalAccess ?? false,
        notes: input.notes?.trim() || null,
        gstNumber: input.gstNumber?.trim() || null,
        maxActiveBookings: input.maxActiveBookings ?? null,
      })
      .returning()

    if (!createdVendor) {
      throw new AppError('INTERNAL', 'Failed to create vendor')
    }

    const territoryIds = await resolveTerritoryIds(tx, input.destinationIds ?? [])
    if (territoryIds.length > 0) {
      await tx.insert(vendorTerritories).values(
        territoryIds.map((destinationId) => ({
          vendorId: createdVendor.id,
          destinationId,
        })),
      )
    }

    const [invitedMember] = await tx
      .insert(vendorMembers)
      .values({
        vendorId: createdVendor.id,
        name: input.contactPerson.trim(),
        email: input.email.trim().toLowerCase(),
        portalRole: input.portalRole || 'vendor_admin',
        status: 'invited',
      })
      .returning()

    if (!invitedMember) {
      throw new AppError('INTERNAL', 'Failed to create vendor member')
    }

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor.create',
      entityType: 'vendor',
      entityId: createdVendor.id,
      changes: {
        code: createdVendor.code,
        registrationId: createdVendor.registrationId,
        businessName: createdVendor.businessName,
        email: createdVendor.email,
        category: createdVendor.category,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return { createdVendor, invitedMember }
  })

  return getAdminVendorById(result.createdVendor.id)
}

export const getAdminVendorById = async (id: string) => {
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), isNull(vendors.deletedAt)))
    .limit(1)

  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }

  const [territoriesMap, aggregatesMap, members, recentPayouts, completedTours] =
    await Promise.all([
      buildVendorTerritoriesMap([vendor.id]),
      buildVendorAggregatesMap([vendor.id]),
      listMembers(vendor.id),
      listVendorPayouts(vendor.id),
      listVendorCompletedTours(vendor.id),
    ])

  const territories = territoriesMap.get(vendor.id) || []
  const aggs = aggregatesMap.get(vendor.id) || { toursCompleted: 0, totalPayoutDisbursed: 0 }

  return {
    id: vendor.id,
    code: vendor.code,
    registrationId: vendor.registrationId,
    businessName: vendor.businessName,
    contactPerson: vendor.contactPerson,
    email: vendor.email,
    phone: vendor.phone,
    category: vendor.category,
    location: vendor.location,
    commissionPercent: Number(vendor.commissionPercent),
    status: vendor.status,
    portalAccess: vendor.portalAccess,
    ratingAvg: Number(vendor.ratingAvg),
    notes: vendor.notes,
    gstNumber: vendor.gstNumber,
    maxActiveBookings: vendor.maxActiveBookings,
    availability: vendor.availability,
    territories,
    assignedDestinations: territories.map((t) => t.name),
    toursCompleted: aggs.toursCompleted,
    totalPayoutDisbursed: aggs.totalPayoutDisbursed,
    allowedTransitions: getAllowedVendorTransitions(vendor.status),
    members: members.map((member) => ({ ...member, portalRole: member.role })),
    recentPayouts: recentPayouts.slice(0, 10),
    completedTours,
    createdAt: vendor.createdAt.toISOString(),
    updatedAt: vendor.updatedAt.toISOString(),
  }
}

export const updateAdminVendor = async (
  id: string,
  input: UpdateAdminVendorInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), isNull(vendors.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }

  if (input.commissionPercent !== undefined) {
    assertValidCommission(input.commissionPercent)
  }

  const updates: Partial<typeof vendors.$inferInsert> = {}
  if (input.businessName !== undefined) updates.businessName = input.businessName.trim()
  if (input.contactPerson !== undefined) updates.contactPerson = input.contactPerson.trim()
  if (input.email !== undefined) updates.email = input.email.trim().toLowerCase()
  if (input.phone !== undefined) updates.phone = input.phone.trim()
  if (input.category !== undefined) updates.category = input.category
  if (input.location !== undefined) updates.location = input.location.trim()
  if (input.commissionPercent !== undefined) {
    updates.commissionPercent = String(input.commissionPercent)
  }
  if (input.notes !== undefined) updates.notes = input.notes?.trim() || null
  if (input.gstNumber !== undefined) updates.gstNumber = input.gstNumber?.trim() || null
  if (input.maxActiveBookings !== undefined) updates.maxActiveBookings = input.maxActiveBookings
  if (Object.keys(updates).length === 0) {
    throw new AppError('BAD_REQUEST', 'Nothing to update')
  }

  await db.transaction(async (tx) => {
    await tx.update(vendors).set(updates).where(eq(vendors.id, id))
    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor.update',
      entityType: 'vendor',
      entityId: id,
      changes: updates as Record<string, unknown>,
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  return getAdminVendorById(id)
}

type VendorRow = typeof vendors.$inferSelect

const findLiveVendor = async (executor: typeof db | DbTransaction, id: string, lock = false): Promise<VendorRow> => {
  const query = executor
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), isNull(vendors.deletedAt)))
    .limit(1)
  const [existing] = lock ? await query.for('update') : await query
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  return existing
}

const auditFields = (auditContext: AuditContext | undefined) => ({
  ip: auditContext?.ip ?? null,
  userAgent: auditContext?.userAgent ?? null,
  requestId: auditContext?.requestId ?? null,
})

const applyVendorStatus = async (
  tx: DbTransaction,
  existing: VendorRow,
  status: VendorStatus,
  actorUserId: string,
  auditContext: AuditContext | undefined,
) => {
  assertValidVendorTransition(existing.status, status)
  await tx
    .update(vendors)
    .set(status === 'suspended' ? { status, portalAccess: false } : { status })
    .where(eq(vendors.id, existing.id))
  await auditLog(tx, {
    actorUserId,
    actorType: 'super_admin',
    action: 'vendor.status_change',
    entityType: 'vendor',
    entityId: existing.id,
    changes: { fromStatus: existing.status, toStatus: status },
    ...auditFields(auditContext),
  })
  await notifyVendor(tx, {
    vendorId: existing.id,
    category: 'vendor',
    title: 'Account status updated',
    message: `Your partner account status changed from ${existing.status.replace(/_/g, ' ')} to ${status.replace(/_/g, ' ')}.`,
    entityType: 'vendor',
    entityId: existing.id,
  })
}

const applyPortalAccess = async (
  tx: DbTransaction,
  existing: VendorRow,
  portalAccess: boolean,
  actorUserId: string,
  auditContext: AuditContext | undefined,
) => {
  await tx.update(vendors).set({ portalAccess }).where(eq(vendors.id, existing.id))
  await auditLog(tx, {
    actorUserId,
    actorType: 'super_admin',
    action: 'vendor.portal_access',
    entityType: 'vendor',
    entityId: existing.id,
    changes: { fromPortalAccess: existing.portalAccess, toPortalAccess: portalAccess },
    ...auditFields(auditContext),
  })
  await notifyVendor(tx, {
    vendorId: existing.id,
    category: 'vendor',
    title: portalAccess ? 'Portal access enabled' : 'Portal access disabled',
    message: portalAccess
      ? 'Your team can now sign in to the KrikoTrip partner portal.'
      : 'Portal access for your team has been turned off by KrikoTrip operations.',
    entityType: 'vendor',
    entityId: existing.id,
  })
}

export const updateAdminVendorStatus = async (
  id: string,
  status: VendorStatus,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const existing = await findLiveVendor(tx, id, true)
    await applyVendorStatus(tx, existing, status, actorUserId, auditContext)
  })
  return getAdminVendorById(id)
}

export const updateAdminVendorPortalAccess = async (
  id: string,
  portalAccess: boolean,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  await db.transaction(async (tx) => {
    const existing = await findLiveVendor(tx, id, true)
    if (portalAccess && existing.status !== 'active') {
      throw new AppError('BAD_REQUEST', 'Approve the vendor before turning on portal login')
    }
    await applyPortalAccess(tx, existing, portalAccess, actorUserId, auditContext)
  })
  return getAdminVendorById(id)
}

export const giveAdminVendorPortalLogin = async (
  id: string,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const invite = await db.transaction(async (tx) => {
    const existing = await findLiveVendor(tx, id, true)
    if (existing.status !== 'active') {
      await applyVendorStatus(tx, existing, 'active', actorUserId, auditContext)
    }
    if (!existing.portalAccess) {
      await applyPortalAccess(tx, existing, true, actorUserId, auditContext)
    }
    return inviteVendorOwner(
      tx,
      { vendorId: id, vendorName: existing.businessName, email: existing.email, name: existing.contactPerson },
      { type: 'super_admin', userId: actorUserId },
      auditContext,
    )
  })
  return { vendor: await getAdminVendorById(id), owner: invite }
}

export const updateAdminVendorTerritories = async (
  id: string,
  destinationIds: string[],
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), isNull(vendors.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }

  await db.transaction(async (tx) => {
    const territoryIds = await resolveTerritoryIds(tx, destinationIds)
    await tx.delete(vendorTerritories).where(eq(vendorTerritories.vendorId, id))
    if (territoryIds.length > 0) {
      await tx.insert(vendorTerritories).values(
        territoryIds.map((destinationId) => ({
          vendorId: id,
          destinationId,
        })),
      )
    }
    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor.territories_update',
      entityType: 'vendor',
      entityId: id,
      changes: { destinationIds },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  return getAdminVendorById(id)
}

export const deleteAdminVendor = async (
  id: string,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), isNull(vendors.deletedAt)))
    .limit(1)

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }

  const [[openLeads], [unsettledPayouts]] = await Promise.all([
    db
      .select({ total: count() })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.assignedVendorId, id),
          isNull(enquiries.deletedAt),
          notInArray(enquiries.status, ['completed', 'cancelled']),
        ),
      ),
    db
      .select({ total: count() })
      .from(vendorPayouts)
      .where(and(eq(vendorPayouts.vendorId, id), inArray(vendorPayouts.status, ['pending', 'processing']))),
  ])
  const openLeadCount = Number(openLeads?.total ?? 0)
  const unsettledPayoutCount = Number(unsettledPayouts?.total ?? 0)
  if (openLeadCount > 0 || unsettledPayoutCount > 0) {
    throw new AppError(
      'CONFLICT',
      `This vendor still has ${openLeadCount} open booking${openLeadCount === 1 ? '' : 's'} and ${unsettledPayoutCount} unsettled payout${unsettledPayoutCount === 1 ? '' : 's'}. Reassign or settle them first.`,
    )
  }

  await db.transaction(async (tx) => {
    await tx
      .update(vendors)
      .set({ deletedAt: new Date(), portalAccess: false })
      .where(eq(vendors.id, id))

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor.delete',
      entityType: 'vendor',
      entityId: id,
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
  })

  return { success: true }
}

const assertVendorExists = async (vendorId: string) => {
  const [vendor] = await db
    .select({ id: vendors.id })
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
}

export const listVendorPayouts = async (vendorId: string) => {
  await assertVendorExists(vendorId)
  const rows = await db
    .select()
    .from(vendorPayouts)
    .where(eq(vendorPayouts.vendorId, vendorId))
    .orderBy(desc(vendorPayouts.createdAt))

  return rows.map((p) => ({
    id: p.id,
    vendorId: p.vendorId,
    enquiryId: p.enquiryId,
    amountPaise: p.amountPaise,
    status: p.status,
    reference: p.reference,
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    notes: p.notes,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }))
}

const assertPayableEnquiry = async (tx: DbTransaction, vendorId: string, enquiryId: string) => {
  const [enquiry] = await tx
    .select({ status: enquiries.status, assignedVendorId: enquiries.assignedVendorId })
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), isNull(enquiries.deletedAt)))
    .limit(1)
    .for('update')

  if (!enquiry || enquiry.assignedVendorId !== vendorId) {
    throw new AppError('BAD_REQUEST', 'This booking is not assigned to this vendor')
  }
  if (enquiry.status !== 'completed') {
    throw new AppError('BAD_REQUEST', 'Payouts can only be linked to completed tours')
  }

  const linkedPayouts = await tx
    .select({ status: vendorPayouts.status })
    .from(vendorPayouts)
    .where(eq(vendorPayouts.enquiryId, enquiryId))
  if (linkedPayouts.some((payout) => isActivePayoutStatus(payout.status))) {
    throw new AppError('CONFLICT', 'This tour already has an active payout')
  }
}

export const createVendorPayout = async (
  vendorId: string,
  input: CreateVendorPayoutInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [vendor] = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)

  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }

  const status = input.status ?? 'pending'
  const paidAt = resolvePayoutPaidAt(status, input.paidAt, null, new Date())

  const [created] = await db.transaction(async (tx) => {
    if (input.enquiryId) {
      await assertPayableEnquiry(tx, vendorId, input.enquiryId)
    }

    const [row] = await tx
      .insert(vendorPayouts)
      .values({
        vendorId,
        enquiryId: input.enquiryId || null,
        amountPaise: input.amountPaise,
        status,
        reference: input.reference?.trim() || null,
        paidAt,
        notes: input.notes?.trim() || null,
      })
      .returning()

    if (!row) {
      throw new AppError('INTERNAL', 'Failed to record payout')
    }

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor_payout.create',
      entityType: 'vendor_payout',
      entityId: row.id,
      changes: {
        vendorId,
        amountPaise: row.amountPaise,
        status: row.status,
        reference: row.reference,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    await notifyVendor(tx, {
      vendorId,
      category: 'payment',
      title: 'Payout recorded',
      message: `A payout of ${formatInr(row.amountPaise)} was recorded with status ${row.status}.`,
      entityType: 'vendor_payout',
      entityId: row.id,
    })

    return [row]
  })

  if (!created) {
    throw new AppError('INTERNAL', 'Failed to record payout')
  }

  return {
    id: created.id,
    vendorId: created.vendorId,
    enquiryId: created.enquiryId,
    amountPaise: created.amountPaise,
    status: created.status,
    reference: created.reference,
    paidAt: created.paidAt ? created.paidAt.toISOString() : null,
    notes: created.notes,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
  }
}

export const updateVendorPayout = async (
  vendorId: string,
  payoutId: string,
  input: UpdateVendorPayoutInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [existing] = await db
    .select({ payout: vendorPayouts })
    .from(vendorPayouts)
    .innerJoin(vendors, eq(vendors.id, vendorPayouts.vendorId))
    .where(and(eq(vendorPayouts.id, payoutId), eq(vendorPayouts.vendorId, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
    .then((rows) => rows.map((row) => row.payout))

  if (!existing) {
    throw new AppError('NOT_FOUND', 'Vendor payout not found')
  }

  assertPayoutEditable(existing.status, input)

  const nextStatus = input.status ?? existing.status
  const updates: Partial<typeof vendorPayouts.$inferInsert> = {}
  if (input.amountPaise !== undefined) updates.amountPaise = input.amountPaise
  if (input.status !== undefined && input.status !== existing.status) {
    updates.status = input.status
    updates.paidAt = resolvePayoutPaidAt(nextStatus, input.paidAt, existing.paidAt, new Date())
  } else if (input.paidAt !== undefined) {
    updates.paidAt = resolvePayoutPaidAt(nextStatus, input.paidAt, existing.paidAt, new Date())
  }
  if (input.reference !== undefined) updates.reference = input.reference?.trim() || null
  if (input.notes !== undefined) updates.notes = input.notes?.trim() || null
  if (Object.keys(updates).length === 0) {
    throw new AppError('BAD_REQUEST', 'Nothing to update')
  }

  const [updated] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(vendorPayouts)
      .set(updates)
      .where(eq(vendorPayouts.id, payoutId))
      .returning()

    if (!row) {
      throw new AppError('INTERNAL', 'Failed to update payout')
    }

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor_payout.update',
      entityType: 'vendor_payout',
      entityId: payoutId,
      changes: updates as Record<string, unknown>,
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    if (updates.status !== undefined) {
      await notifyVendor(tx, {
        vendorId,
        category: 'payment',
        title: 'Payout status updated',
        message: `Your payout of ${formatInr(row.amountPaise)} is now ${row.status}.`,
        entityType: 'vendor_payout',
        entityId: payoutId,
      })
    }

    return [row]
  })

  if (!updated) {
    throw new AppError('INTERNAL', 'Failed to update payout')
  }

  return {
    id: updated.id,
    vendorId: updated.vendorId,
    enquiryId: updated.enquiryId,
    amountPaise: updated.amountPaise,
    status: updated.status,
    reference: updated.reference,
    paidAt: updated.paidAt ? updated.paidAt.toISOString() : null,
    notes: updated.notes,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  }
}

export const listVendorCompletedTours = async (vendorId: string) => {
  await assertVendorExists(vendorId)
  const completedEnquiries = await db
    .select({
      id: enquiries.id,
      reference: enquiries.reference,
      customerName: enquiries.customerName,
      travelDate: enquiries.travelDate,
      travellers: enquiries.travellers,
      finalPricePaise: enquiries.finalPricePaise,
      vendorPayoutPaise: enquiries.vendorPayoutPaise,
      completedAt: enquiries.completedAt,
      destinationName: destinations.name,
    })
    .from(enquiries)
    .leftJoin(destinations, eq(enquiries.destinationId, destinations.id))
    .where(
      and(
        eq(enquiries.assignedVendorId, vendorId),
        eq(enquiries.status, 'completed'),
        isNull(enquiries.deletedAt),
      ),
    )
    .orderBy(desc(enquiries.completedAt))

  if (!completedEnquiries.length) return []

  const enquiryIds = completedEnquiries.map((e) => e.id)

  const [feedbackRows, payoutRows] = await Promise.all([
    db
      .select()
      .from(vendorTourFeedback)
      .where(inArray(vendorTourFeedback.enquiryId, enquiryIds)),
    db
      .select()
      .from(vendorPayouts)
      .where(
        and(
          eq(vendorPayouts.vendorId, vendorId),
          inArray(vendorPayouts.enquiryId, enquiryIds),
        ),
      ),
  ])

  const feedbackMap = new Map(feedbackRows.map((f) => [f.enquiryId, f]))
  const payoutMap = new Map<string, (typeof payoutRows)[number]>()
  for (const payout of [...payoutRows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    if (!payout.enquiryId) continue
    const current = payoutMap.get(payout.enquiryId)
    if (!current || isActivePayoutStatus(payout.status) || !isActivePayoutStatus(current.status)) {
      payoutMap.set(payout.enquiryId, payout)
    }
  }

  return completedEnquiries.map((e) => {
    const feedback = feedbackMap.get(e.id)
    const payout = payoutMap.get(e.id)
    return {
      id: e.id,
      reference: e.reference,
      customerName: e.customerName,
      destinationName: e.destinationName,
      travelDate: e.travelDate ? String(e.travelDate) : null,
      travellers: e.travellers,
      finalPricePaise: e.finalPricePaise,
      vendorPayoutPaise: e.vendorPayoutPaise,
      completedAt: e.completedAt ? e.completedAt.toISOString() : null,
      rating: feedback ? feedback.rating : null,
      feedback: feedback ? feedback.feedback : null,
      payoutStatus: payout ? payout.status : null,
      payoutAmountPaise: payout ? payout.amountPaise : null,
    }
  })
}

const closedEnquiryStatuses = new Set<string>(['completed', 'cancelled'])
const activeLeadStatuses = new Set<EnquiryVendorLeadStatus>(['sent_to_vendor', 'accepted'])

const lockEnquiry = async (tx: DbTransaction, enquiryId: string) => {
  const [enquiry] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), isNull(enquiries.deletedAt)))
    .limit(1)
    .for('update')

  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Enquiry not found')
  }
  return enquiry
}

const assertEnquiryOpenForVendorChanges = (enquiry: Enquiry) => {
  if (closedEnquiryStatuses.has(enquiry.status)) {
    throw new AppError('BAD_REQUEST', `Vendor changes are not allowed on a ${enquiry.status} enquiry`)
  }
}

const notifyLeadAssignmentChange = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  nextVendorId: string | null,
) => {
  const previousVendorId = activeLeadStatuses.has(enquiry.vendorLeadStatus) ? enquiry.assignedVendorId : null
  if (previousVendorId && previousVendorId !== nextVendorId) {
    await notifyVendor(tx, {
      vendorId: previousVendorId,
      category: 'lead',
      title: 'Lead withdrawn',
      message: `Lead ${enquiry.reference} has been withdrawn from your queue by KrikoTrip operations.`,
      entityType: 'enquiry',
      entityId: enquiry.id,
    })
  }
  if (nextVendorId) {
    const resent = previousVendorId === nextVendorId
    await notifyVendor(tx, {
      vendorId: nextVendorId,
      category: 'lead',
      title: resent ? 'Lead sent again' : 'New lead assigned',
      message: resent
        ? `Lead ${enquiry.reference} was sent to you again. Please respond before the deadline.`
        : `Lead ${enquiry.reference} has been assigned to you. Please respond before the deadline.`,
      entityType: 'enquiry',
      entityId: enquiry.id,
    })
  }
}

export const assignVendorLead = async (
  enquiryId: string,
  input: AssignVendorLeadInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  if (input.vendorId) {
    const [vendor] = await db
      .select()
      .from(vendors)
      .where(and(eq(vendors.id, input.vendorId), isNull(vendors.deletedAt)))
      .limit(1)

    if (!vendor) {
      throw new AppError('NOT_FOUND', 'Vendor not found')
    }
    if (vendor.status !== 'active') {
      throw new AppError('BAD_REQUEST', 'Only active vendors can be assigned bookings')
    }
  }

  const assignment = resolveVendorLeadAssignment(input.vendorId)

  return db.transaction(async (tx) => {
    const enquiry = await lockEnquiry(tx, enquiryId)
    assertEnquiryOpenForVendorChanges(enquiry)
    const [updated] = await tx
      .update(enquiries)
      .set({
        assignedVendorId: assignment.assignedVendorId,
        vendorLeadStatus: assignment.vendorLeadStatus,
        vendorAssignedAt: assignment.assignedVendorId ? new Date() : null,
        vendorRespondedAt: null,
        vendorResponseNote: input.note?.trim() || null,
      })
      .where(eq(enquiries.id, enquiryId))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to assign vendor to enquiry')
    }

    await tx.insert(enquiryStatusHistory).values({
      enquiryId,
      fromStatus: enquiry.status,
      toStatus: enquiry.status,
      actorType: 'super_admin',
      actorUserId,
      note: input.vendorId
        ? `Assigned lead to vendor: ${input.note || ''}`.trim()
        : 'Unassigned vendor from lead',
    })

    if (input.vendorId) {
      await notify(tx, {
        type: 'vendor',
        title: 'Lead assigned to vendor',
        body: `Lead ${enquiry.reference} assigned to partner vendor`,
        entityType: 'enquiry',
        entityId: enquiry.id,
        targetTab: 'booking-enquiries',
      })
    }

    await notifyLeadAssignmentChange(tx, enquiry, assignment.assignedVendorId)

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'enquiry.vendor_assignment',
      entityType: 'enquiry',
      entityId: enquiryId,
      changes: {
        fromVendorId: enquiry.assignedVendorId,
        toVendorId: assignment.assignedVendorId,
        vendorLeadStatus: assignment.vendorLeadStatus,
        note: input.note,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return {
      id: updated.id,
      assignedVendorId: updated.assignedVendorId,
      vendorLeadStatus: updated.vendorLeadStatus,
    }
  })
}

const historyActorType = (actor: VendorLeadResponseActor) => (actor.type === 'vendor_member' ? 'vendor' : 'super_admin')

export const recordVendorLeadResponse = async (
  enquiryId: string,
  input: RecordVendorLeadResponseInput,
  actor: VendorLeadResponseActor,
  auditContext?: AuditContext,
) => {
  return db.transaction(async (tx) => {
    const enquiry = await lockEnquiry(tx, enquiryId)
    if (actor.type === 'vendor_member' && enquiry.assignedVendorId !== actor.vendorId) {
      throw new AppError('NOT_FOUND', 'Lead not found')
    }
    assertEnquiryOpenForVendorChanges(enquiry)
    const result = resolveVendorLeadResponse({
      currentEnquiryStatus: enquiry.status,
      currentVendorLeadStatus: enquiry.vendorLeadStatus,
      decision: input.decision,
      assignedVendorId: enquiry.assignedVendorId,
    })

    const updates: Partial<typeof enquiries.$inferInsert> = {
      vendorLeadStatus: result.nextVendorLeadStatus,
      vendorRespondedAt: new Date(),
      vendorResponseNote: input.note?.trim() || null,
    }

    if (result.statusChanged) {
      updates.status = result.nextEnquiryStatus
    }

    const [updated] = await tx
      .update(enquiries)
      .set(updates)
      .where(eq(enquiries.id, enquiryId))
      .returning()

    if (!updated) {
      throw new AppError('INTERNAL', 'Failed to update enquiry')
    }

    if (result.statusChanged) {
      await tx.insert(enquiryStatusHistory).values({
        enquiryId,
        fromStatus: enquiry.status,
        toStatus: result.nextEnquiryStatus,
        actorType: historyActorType(actor),
        actorUserId: actor.userId,
        note: `Vendor accepted lead: moved to in_progress`,
      })
    }

    await notify(tx, {
      type: 'vendor',
      title:
        input.decision === 'accepted'
          ? 'Vendor accepted lead'
          : 'Vendor declined lead',
      body:
        input.decision === 'accepted'
          ? `Partner vendor accepted lead for enquiry ${enquiry.reference}`
          : `Partner vendor declined lead for enquiry ${enquiry.reference}. Please reassign.`,
      entityType: 'enquiry',
      entityId: enquiry.id,
      targetTab: 'booking-enquiries',
    })

    await auditLog(tx, {
      actorUserId: actor.userId,
      actorType: actor.type,
      action: 'enquiry.vendor_response',
      entityType: 'enquiry',
      entityId: enquiryId,
      changes: {
        decision: input.decision,
        statusChanged: result.statusChanged,
        fromStatus: enquiry.status,
        toStatus: updated.status,
        vendorLeadStatus: updated.vendorLeadStatus,
        note: input.note,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return {
      id: updated.id,
      status: updated.status,
      vendorLeadStatus: updated.vendorLeadStatus,
      vendorRespondedAt: updated.vendorRespondedAt
        ? updated.vendorRespondedAt.toISOString()
        : null,
    }
  })
}

export const recordVendorTourFeedback = async (
  enquiryId: string,
  input: RecordVendorTourFeedbackInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const [enquiry] = await db
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), isNull(enquiries.deletedAt)))
    .limit(1)

  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Enquiry not found')
  }

  if (!enquiry.assignedVendorId) {
    throw new AppError('BAD_REQUEST', 'Enquiry has no assigned vendor')
  }

  if (enquiry.status !== 'completed') {
    throw new AppError(
      'BAD_REQUEST',
      'Vendor tour feedback can only be recorded for completed tours',
    )
  }

  assertValidTourRating(input.rating)

  const vendorId = enquiry.assignedVendorId

  return db.transaction(async (tx) => {
    const [feedbackRow] = await tx
      .insert(vendorTourFeedback)
      .values({
        vendorId,
        enquiryId,
        rating: input.rating,
        feedback: input.feedback?.trim() || null,
      })
      .onConflictDoUpdate({
        target: vendorTourFeedback.enquiryId,
        set: {
          rating: input.rating,
          feedback: input.feedback?.trim() || null,
        },
      })
      .returning()

    if (!feedbackRow) {
      throw new AppError('INTERNAL', 'Failed to record tour feedback')
    }

    const allVendorFeedbacks = await tx
      .select({ rating: vendorTourFeedback.rating })
      .from(vendorTourFeedback)
      .where(eq(vendorTourFeedback.vendorId, vendorId))

    const ratings = allVendorFeedbacks.map((f) => f.rating)
    const { average } = calculateVendorRatingAverage(ratings)

    await tx
      .update(vendors)
      .set({ ratingAvg: String(average) })
      .where(eq(vendors.id, vendorId))

    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'vendor.tour_feedback',
      entityType: 'vendor_tour_feedback',
      entityId: feedbackRow.id,
      changes: {
        vendorId,
        enquiryId,
        rating: input.rating,
        feedback: input.feedback,
        newVendorRatingAvg: average,
      },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })

    return {
      id: feedbackRow.id,
      vendorId: feedbackRow.vendorId,
      enquiryId: feedbackRow.enquiryId,
      rating: feedbackRow.rating,
      feedback: feedbackRow.feedback,
    }
  })
}
