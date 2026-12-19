import { and, desc, eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { enquiries, type Enquiry, type InsertEnquiry } from '@/db/schema'
import { applyEnquiryStatusTransition } from '@/modules/enquiries/enquiries.service'
import { canTransition, recalculateEstimateForTravellers } from '@/modules/enquiries/enquiry.policy'
import { insertEnquiryNote, listVendorVisibleNotes, toVendorLeadNote } from '@/modules/enquiries/enquiry-notes.service'
import { notify } from '@/modules/notifications/notifications.service'
import { recordVendorLeadResponse } from '@/modules/vendors/vendors.service'
import { refreshPaymentCache } from '@/modules/payments/payments.repository'
import { AppError } from '@/shared/errors'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'
import { getVendorBooking } from './vendor-bookings.service'
import { toVendorLead } from './vendor-portal.mappers'
import { assertLeadConvertible, resolvePortalLeadStatus, type LeadDecision, type PortalLeadStatus } from './vendor-portal.policy'
import {
  countLeadRows,
  findPortalMember,
  leadDateSql,
  leadScope,
  leadSearchCondition,
  leadStatusCondition,
  loadVendorResponseHours,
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

export const listVendorLeads = async (vendorId: string, query: ListVendorLeadsQuery) => {
  const where = and(
    leadScope(vendorId),
    query.status ? leadStatusCondition(query.status) : undefined,
    leadSearchCondition(query.q),
  )
  const [[totalRow], rows, responseHours] = await Promise.all([
    countLeadRows().where(where),
    selectLeadRows().where(where).orderBy(desc(leadDateSql)).limit(query.limit).offset(toOffset(query)),
    loadVendorResponseHours(),
  ])
  return {
    data: rows.map((row) => toVendorLead(row, responseHours)),
    meta: buildPageMeta(query, totalRow?.total ?? 0),
  }
}

export const getVendorLead = async (vendorId: string, enquiryId: string) => {
  const [[row], notes, responseHours] = await Promise.all([
    selectLeadRows().where(and(eq(enquiries.id, enquiryId), leadScope(vendorId))).limit(1),
    listVendorVisibleNotes(enquiryId, vendorId),
    loadVendorResponseHours(),
  ])
  if (!row) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  return { ...toVendorLead(row, responseHours), notes }
}

export const addVendorLeadNote = async (actor: PortalActor, enquiryId: string, body: string) =>
  db.transaction(async (tx) => {
    const enquiry = await lockVendorLead(tx, actor.vendorId, enquiryId)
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
  input: { decision: LeadDecision; note?: string | null | undefined },
  auditContext?: PortalAuditContext,
) => {
  await recordVendorLeadResponse(
    enquiryId,
    input,
    { type: 'vendor_member', userId: actor.userId, vendorId: actor.vendorId },
    auditContext,
  )
  return getVendorLead(actor.vendorId, enquiryId)
}

const portalStatusOfEnquiry = (enquiry: Enquiry): PortalLeadStatus | null =>
  resolvePortalLeadStatus({
    vendorLeadStatus: enquiry.vendorLeadStatus,
    enquiryStatus: enquiry.status,
    confirmedAt: enquiry.confirmedAt,
  })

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
    const enquiry = await lockVendorLead(tx, actor.vendorId, enquiryId)
    const portalStatus = portalStatusOfEnquiry(enquiry)
    if (!portalStatus) {
      throw new AppError('NOT_FOUND', 'Lead not found')
    }
    assertLeadConvertible(portalStatus)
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
