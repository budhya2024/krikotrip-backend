import { and, asc, count, desc, eq, inArray, isNull, ne, notExists, notInArray, or, sql } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  destinations,
  enquiries,
  enquiryPayments,
  enquiryVendorOffers,
  systemSettings,
  vendorMembers,
  vendors,
  vendorTerritories,
  type EnquiryVendorOffer,
  type EnquiryVendorOfferStatus,
  type InsertEnquiryVendorOffer,
} from '@/db/schema'
import { uniqueRecipientEmails } from '@/modules/vendor-portal/lead-offer.policy'
import { AppError } from '@/shared/errors'

type Executor = typeof db | DbTransaction

export interface VendorSummary {
  id: string
  businessName: string
}

export interface LeadSettings {
  vendorResponseHours: number
  vendorCancelCutoffDays: number
}

const defaultLeadSettings: LeadSettings = { vendorResponseHours: 24, vendorCancelCutoffDays: 3 }

export const loadLeadSettings = async (executor: Executor = db): Promise<LeadSettings> => {
  const [settings] = await executor
    .select({
      vendorResponseHours: systemSettings.vendorResponseHours,
      vendorCancelCutoffDays: systemSettings.vendorCancelCutoffDays,
    })
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)
  return settings ?? defaultLeadSettings
}

const vendorRecordedPaymentCondition = (vendorId: string) =>
  and(
    eq(enquiryPayments.party, 'vendor'),
    eq(enquiryPayments.vendorId, vendorId),
    notInArray(enquiryPayments.status, ['rejected', 'void']),
  )

export const vendorPaymentsRecordedSql = (vendorId: string) => sql<boolean>`exists (
  select 1 from ${enquiryPayments}
  where ${enquiryPayments.enquiryId} = ${enquiries.id} and ${vendorRecordedPaymentCondition(vendorId)}
)`

export const hasVendorRecordedPayments = async (tx: DbTransaction, enquiryId: string, vendorId: string) => {
  const [payment] = await tx
    .select({ id: enquiryPayments.id })
    .from(enquiryPayments)
    .where(and(eq(enquiryPayments.enquiryId, enquiryId), vendorRecordedPaymentCondition(vendorId)))
    .limit(1)
  return payment !== undefined
}

export const findVendorSummary = async (executor: Executor, vendorId: string): Promise<VendorSummary | null> => {
  const [vendor] = await executor
    .select({ id: vendors.id, businessName: vendors.businessName })
    .from(vendors)
    .where(eq(vendors.id, vendorId))
    .limit(1)
  return vendor ?? null
}

export const findDestinationName = async (executor: Executor, destinationId: string | null) => {
  if (!destinationId) return null
  const [destination] = await executor
    .select({ name: destinations.name })
    .from(destinations)
    .where(eq(destinations.id, destinationId))
    .limit(1)
  return destination?.name ?? null
}

const eligibleVendorCondition = and(
  isNull(vendors.deletedAt),
  eq(vendors.status, 'active'),
  eq(vendors.portalAccess, true),
)

const servesDestination = (destinationId: string) =>
  and(eq(vendorTerritories.vendorId, vendors.id), eq(vendorTerritories.destinationId, destinationId))

export const isVendorEligibleForDestination = async (
  tx: DbTransaction,
  vendorId: string,
  destinationId: string | null,
): Promise<boolean> => {
  if (!destinationId) return false
  const [vendor] = await tx
    .select({ id: vendors.id })
    .from(vendors)
    .innerJoin(vendorTerritories, servesDestination(destinationId))
    .where(and(eq(vendors.id, vendorId), eligibleVendorCondition))
    .limit(1)
  return vendor !== undefined
}

export const findEligibleVendors = async (
  tx: DbTransaction,
  enquiryId: string,
  destinationId: string,
): Promise<VendorSummary[]> =>
  tx
    .select({ id: vendors.id, businessName: vendors.businessName })
    .from(vendors)
    .innerJoin(vendorTerritories, servesDestination(destinationId))
    .where(
      and(
        eligibleVendorCondition,
        notExists(
          tx
            .select({ id: enquiryVendorOffers.id })
            .from(enquiryVendorOffers)
            .where(
              and(
                eq(enquiryVendorOffers.enquiryId, enquiryId),
                eq(enquiryVendorOffers.vendorId, vendors.id),
                eq(enquiryVendorOffers.status, 'cancelled'),
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(vendors.businessName))

export const loadVendorRecipients = async (
  tx: DbTransaction,
  vendorIds: readonly string[],
): Promise<Map<string, string[]>> => {
  const recipients = new Map<string, string[]>()
  if (vendorIds.length === 0) return recipients
  const ids = [...vendorIds]
  const vendorRows = await tx
    .select({ vendorId: vendors.id, email: vendors.email })
    .from(vendors)
    .where(inArray(vendors.id, ids))
  const memberRows = await tx
    .select({ vendorId: vendorMembers.vendorId, email: vendorMembers.email })
    .from(vendorMembers)
    .where(
      and(
        inArray(vendorMembers.vendorId, ids),
        eq(vendorMembers.status, 'active'),
        inArray(vendorMembers.portalRole, ['vendor_admin', 'vendor_manager']),
      ),
    )
    .orderBy(asc(vendorMembers.createdAt))
  for (const vendorId of ids) {
    const emails = [...vendorRows, ...memberRows]
      .filter((row) => row.vendorId === vendorId)
      .map((row) => row.email)
    recipients.set(vendorId, uniqueRecipientEmails(emails))
  }
  return recipients
}

export const hasAnyVendorOffer = async (tx: DbTransaction, enquiryId: string): Promise<boolean> => {
  const [offer] = await tx
    .select({ id: enquiryVendorOffers.id })
    .from(enquiryVendorOffers)
    .where(eq(enquiryVendorOffers.enquiryId, enquiryId))
    .limit(1)
  return offer !== undefined
}

export const lockVendorOffer = async (
  tx: DbTransaction,
  enquiryId: string,
  vendorId: string,
): Promise<EnquiryVendorOffer> => {
  const [offer] = await tx
    .select()
    .from(enquiryVendorOffers)
    .where(and(eq(enquiryVendorOffers.enquiryId, enquiryId), eq(enquiryVendorOffers.vendorId, vendorId)))
    .limit(1)
    .for('update')
  if (!offer) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  return offer
}

export const openVendorOffers = async (
  tx: DbTransaction,
  enquiryId: string,
  vendorIds: readonly string[],
  now: Date,
) => {
  if (vendorIds.length === 0) return
  const offers: InsertEnquiryVendorOffer[] = vendorIds.map((vendorId) => ({ enquiryId, vendorId, status: 'open', sentAt: now }))
  await tx
    .insert(enquiryVendorOffers)
    .values(offers)
    .onConflictDoUpdate({
      target: [enquiryVendorOffers.enquiryId, enquiryVendorOffers.vendorId],
      set: { status: 'open', sentAt: now, respondedAt: null, note: null, assignedByAdmin: false, updatedAt: now },
    })
}

export const upsertAcceptedVendorOffer = async (tx: DbTransaction, enquiryId: string, vendorId: string, now: Date) => {
  await tx
    .insert(enquiryVendorOffers)
    .values({ enquiryId, vendorId, status: 'accepted', sentAt: now, respondedAt: now, assignedByAdmin: true })
    .onConflictDoUpdate({
      target: [enquiryVendorOffers.enquiryId, enquiryVendorOffers.vendorId],
      set: { status: 'accepted', respondedAt: now, note: null, assignedByAdmin: true, updatedAt: now },
    })
}

export interface VendorOfferChange {
  status: EnquiryVendorOfferStatus
  respondedAt: Date
  note?: string | null | undefined
}

export const updateVendorOffer = async (
  tx: DbTransaction,
  enquiryId: string,
  vendorId: string,
  change: VendorOfferChange,
) => {
  await tx
    .update(enquiryVendorOffers)
    .set({
      status: change.status,
      respondedAt: change.respondedAt,
      ...(change.note !== undefined ? { note: change.note } : {}),
    })
    .where(and(eq(enquiryVendorOffers.enquiryId, enquiryId), eq(enquiryVendorOffers.vendorId, vendorId)))
}

export const closeOpenVendorOffers = async (tx: DbTransaction, enquiryId: string, vendorId?: string) => {
  await tx
    .update(enquiryVendorOffers)
    .set({ status: 'closed' })
    .where(
      and(
        eq(enquiryVendorOffers.enquiryId, enquiryId),
        eq(enquiryVendorOffers.status, 'open'),
        vendorId ? eq(enquiryVendorOffers.vendorId, vendorId) : undefined,
      ),
    )
}

export const findVendorOpenOfferEnquiryIds = async (
  tx: DbTransaction,
  vendorId: string,
  keepDestinationId: string | null,
): Promise<string[]> => {
  const rows = await tx
    .select({ enquiryId: enquiryVendorOffers.enquiryId })
    .from(enquiryVendorOffers)
    .innerJoin(enquiries, eq(enquiries.id, enquiryVendorOffers.enquiryId))
    .where(
      and(
        eq(enquiryVendorOffers.vendorId, vendorId),
        eq(enquiryVendorOffers.status, 'open'),
        isNull(enquiries.deletedAt),
        keepDestinationId
          ? or(isNull(enquiries.destinationId), ne(enquiries.destinationId, keepDestinationId))
          : undefined,
      ),
    )
    .orderBy(asc(enquiryVendorOffers.enquiryId))
  return rows.map((row) => row.enquiryId)
}

export const countOpenVendorOffers = async (tx: DbTransaction, enquiryId: string): Promise<number> => {
  const [row] = await tx
    .select({ total: count() })
    .from(enquiryVendorOffers)
    .where(and(eq(enquiryVendorOffers.enquiryId, enquiryId), eq(enquiryVendorOffers.status, 'open')))
  return Number(row?.total ?? 0)
}

export const openOfferCountSql = sql<number>`(
  select count(*) from ${enquiryVendorOffers}
  where ${enquiryVendorOffers.enquiryId} = ${enquiries.id} and ${enquiryVendorOffers.status} = 'open'
)::int`

export const listEnquiryVendorOffers = async (enquiryId: string) => {
  const rows = await db
    .select({ offer: enquiryVendorOffers, vendorName: vendors.businessName })
    .from(enquiryVendorOffers)
    .innerJoin(vendors, eq(vendors.id, enquiryVendorOffers.vendorId))
    .where(eq(enquiryVendorOffers.enquiryId, enquiryId))
    .orderBy(desc(sql`coalesce(${enquiryVendorOffers.respondedAt}, ${enquiryVendorOffers.sentAt})`))
  return rows.map(({ offer, vendorName }) => ({
    vendorId: offer.vendorId,
    vendorName,
    status: offer.status,
    note: offer.note,
    sentAt: offer.sentAt.toISOString(),
    respondedAt: offer.respondedAt ? offer.respondedAt.toISOString() : null,
  }))
}
