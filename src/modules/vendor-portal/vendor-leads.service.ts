import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { enquiries, type Enquiry, type InsertEnquiry } from '@/db/schema'
import { applyEnquiryStatusTransition } from '@/modules/enquiries/enquiries.service'
import { canTransition, recalculateEstimateForTravellers } from '@/modules/enquiries/enquiry.policy'
import { insertEnquiryNote, listVendorVisibleNotes, toVendorLeadNote } from '@/modules/enquiries/enquiry-notes.service'
import { loadLeadSettings } from '@/modules/enquiries/lead-offers.repository'
import {
  cancelVendorTrip,
  respondToLeadOffer,
  type LeadOfferResponseInput,
} from '@/modules/enquiries/lead-offers.service'
import { notify } from '@/modules/notifications/notifications.service'
import { refreshPaymentCache } from '@/modules/payments/payments.repository'
import { AppError } from '@/shared/errors'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'
import { isOwnedPortalStatus, type PortalLeadStatus } from './lead-offer.policy'
import { getVendorBooking } from './vendor-bookings.service'
import { portalStatusOf, toVendorLead, type LeadViewContext } from './vendor-portal.mappers'
import { assertLeadConvertible, businessDateOf } from './vendor-portal.policy'
import {
  countLeadRows,
  findPortalMember,
  leadDateSql,
  leadSearchCondition,
  leadStatusCondition,
  liveLeadCondition,
  lockVendorLead,
  selectLeadRows,
} from './vendor-portal.repository'
import type { PortalActor, PortalAuditContext } from './vendor-portal.types'

export interface ListVendorLeadsQuery extends PaginationQuery {
  status?: PortalLeadStatus | undefined
  q?: string | undefined
}

export interface ConvertLeadInput {
  coordinatorName?: string | undefined
  coordinatorPhone?: string | undefined
}

export const loadLeadViewContext = async (): Promise<LeadViewContext> => ({
  settings: await loadLeadSettings(),
  today: businessDateOf(new Date()),
})

export const listVendorLeads = async (vendorId: string, query: ListVendorLeadsQuery) => {
  const where = and(
    liveLeadCondition,
    query.status ? leadStatusCondition(query.status) : undefined,
    leadSearchCondition(query.q),
  )
  const [[totalRow], rows, context] = await Promise.all([
    countLeadRows(vendorId).where(where),
    selectLeadRows(vendorId).where(where).orderBy(desc(leadDateSql)).limit(query.limit).offset(toOffset(query)),
    loadLeadViewContext(),
  ])
  return {
    data: rows.map((row) => toVendorLead(row, context)),
    meta: buildPageMeta(query, totalRow?.total ?? 0),
  }
}

export const getVendorLead = async (vendorId: string, enquiryId: string) => {
  const [[row], context] = await Promise.all([
    selectLeadRows(vendorId).where(and(eq(enquiries.id, enquiryId), liveLeadCondition)).limit(1),
    loadLeadViewContext(),
  ])
  if (!row) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  const lead = toVendorLead(row, context)
  const notes = isOwnedPortalStatus(lead.status) ? await listVendorVisibleNotes(enquiryId, vendorId) : []
  return { ...lead, notes }
}

const assertLeadOwner = (status: PortalLeadStatus, action: string): void => {
  if (!isOwnedPortalStatus(status)) {
    throw new AppError('CONFLICT', `Only the partner who accepted this lead can ${action}`)
  }
}

export const addVendorLeadNote = async (actor: PortalActor, enquiryId: string, body: string) =>
  db.transaction(async (tx) => {
    const lead = await lockVendorLead(tx, actor.vendorId, enquiryId)
    assertLeadOwner(portalStatusOf(lead), 'add notes')
    const enquiry = lead.enquiry
    const member = await findPortalMember(tx, actor.memberId)
    const note = await insertEnquiryNote(tx, {
      enquiryId,
      authorUserId: actor.userId,
      authorRole: 'vendor',
      authorName: member.name,
      vendorId: actor.vendorId,
      body,
      visibleToVendor: true,
    })
    await notify(tx, {
      type: 'vendor',
      title: 'Vendor added a note',
      body: `${member.name} added a note to ${enquiry.reference}.`,
      entityType: 'enquiry',
      entityId: enquiry.id,
      targetTab: 'booking-enquiries',
    })
    return toVendorLeadNote(note)
  })

export const respondToVendorLead = async (
  actor: PortalActor,
  enquiryId: string,
  input: LeadOfferResponseInput,
  auditContext?: PortalAuditContext,
) => {
  await respondToLeadOffer(actor, enquiryId, input, auditContext)
  return getVendorLead(actor.vendorId, enquiryId)
}

export const cancelVendorLead = async (
  actor: PortalActor,
  enquiryId: string,
  reason: string,
  auditContext?: PortalAuditContext,
) => {
  await cancelVendorTrip(actor, enquiryId, reason, auditContext)
  return getVendorLead(actor.vendorId, enquiryId)
}

const estimatedFinalPrice = (enquiry: Enquiry): number | null =>
  enquiry.finalPricePaise === null
    ? recalculateEstimateForTravellers(enquiry, enquiry.travellers).finalPricePaise ?? null
    : null

type PricingOutcome = 'priced' | 'filled_from_estimate' | 'missing'

const conversionNotice = (reference: string, memberName: string, pricing: PricingOutcome): string => {
  const confirmed = `${memberName} confirmed booking ${reference} from the partner portal.`
  if (pricing === 'filled_from_estimate') {
    return `${confirmed} The final price was filled from the customer estimate. Please review the pricing and the vendor payout.`
  }
  if (pricing === 'missing') {
    return `${confirmed} The booking has no price yet. Please add the pricing and the vendor payout.`
  }
  return confirmed
}

export const convertVendorLead = async (
  actor: PortalActor,
  enquiryId: string,
  input: ConvertLeadInput,
  auditContext?: PortalAuditContext,
) => {
  await db.transaction(async (tx) => {
    const lead = await lockVendorLead(tx, actor.vendorId, enquiryId)
    const enquiry = lead.enquiry
    assertLeadConvertible(portalStatusOf(lead))
    if (!canTransition(enquiry.status, 'confirmed')) {
      throw new AppError('CONFLICT', `A ${enquiry.status.replace(/_/g, ' ')} enquiry cannot be confirmed`)
    }

    const member = await findPortalMember(tx, actor.memberId)
    const filledPrice = estimatedFinalPrice(enquiry)
    const pricing: PricingOutcome =
      enquiry.finalPricePaise !== null ? 'priced' : filledPrice !== null ? 'filled_from_estimate' : 'missing'
    const extraUpdates: Partial<InsertEnquiry> = {
      vendorCoordinatorName: input.coordinatorName ?? enquiry.vendorCoordinatorName ?? member.name,
      vendorCoordinatorPhone: input.coordinatorPhone ?? enquiry.vendorCoordinatorPhone,
      ...(filledPrice !== null ? { finalPricePaise: filledPrice } : {}),
    }

    await applyEnquiryStatusTransition(
      tx,
      enquiry,
      { status: 'confirmed', note: 'Booking confirmed by the vendor' },
      { type: 'vendor_member', userId: actor.userId },
      { auditContext, extraUpdates },
    )
    if (filledPrice !== null) {
      await refreshPaymentCache(tx, enquiry.id, filledPrice)
    }
    await notify(tx, {
      type: 'booking',
      title: pricing === 'priced' ? 'Vendor confirmed a booking' : 'Vendor confirmed a booking: review pricing',
      body: conversionNotice(enquiry.reference, member.name, pricing),
      entityType: 'enquiry',
      entityId: enquiry.id,
      targetTab: 'booking-enquiries',
    })
  })
  return getVendorBooking(actor.vendorId, enquiryId)
}
