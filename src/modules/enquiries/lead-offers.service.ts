import { and, eq, isNull } from 'drizzle-orm'
import { env } from '@/config/env'
import { db, type DbTransaction } from '@/db/client'
import {
  enquiries,
  enquiryStatusHistory,
  vendors,
  type Enquiry,
  type EnquiryActorType,
  type EnquiryStatus,
  type EnquiryVendorLeadStatus,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { enqueueEmail } from '@/modules/notifications/email-outbox.service'
import { notify } from '@/modules/notifications/notifications.service'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { moveVendorPlanItemsToAgency } from '@/modules/payments/payments.repository'
import {
  assertLeadBroadcastable,
  assertLeadOpenForVendorChanges,
  assertOfferOpenForResponse,
  assertVendorCanCancel,
  canAutoOfferLead,
  closesOpenLeadOffers,
  durationPreferenceLabel,
  LEAD_NO_LONGER_OPEN_MESSAGE,
  leadOwnerId,
  leadStatusForOpenOffers,
  statusAfterVendorCancel,
  statusOnLeadOwnership,
} from '@/modules/vendor-portal/lead-offer.policy'
import { businessDateOf, type LeadDecision } from '@/modules/vendor-portal/vendor-portal.policy'
import type { PortalActor } from '@/modules/vendor-portal/vendor-portal.types'
import { AppError } from '@/shared/errors'
import { lockEnquiryForUpdate } from './enquiries.repository'
import type { AuditContext } from './enquiries.service'
import {
  closeOpenVendorOffers,
  countOpenVendorOffers,
  findDestinationName,
  findEligibleVendors,
  findVendorSummary,
  hasAnyVendorOffer,
  hasVendorRecordedPayments,
  findVendorOpenOfferEnquiryIds,
  isVendorEligibleForDestination,
  loadLeadSettings,
  loadVendorRecipients,
  lockVendorOffer,
  openVendorOffers,
  updateVendorOffer,
  upsertAcceptedVendorOffer,
  type VendorSummary,
} from './lead-offers.repository'

export interface AssignVendorLeadInput {
  vendorId: string | null
  note?: string | null | undefined
}

export interface LeadOfferResponseInput {
  decision: LeadDecision
  note?: string | null | undefined
}

type VendorLeadEmailTemplate = 'vendor_lead_offered' | 'vendor_lead_assigned' | 'vendor_lead_removed'

interface LeadHistoryEntry {
  toStatus?: EnquiryStatus | undefined
  actorType: EnquiryActorType
  actorUserId: string | null
  note: string
}

const auditFields = (auditContext: AuditContext | undefined) => ({
  ip: auditContext?.ip ?? null,
  userAgent: auditContext?.userAgent ?? null,
  requestId: auditContext?.requestId ?? null,
})

const vendorCountLabel = (count: number) => `${count} destination vendor${count === 1 ? '' : 's'}`

const withNote = (text: string, note: string | null) => (note ? `${text}: ${note}` : text)

interface VendorCollectionReset {
  collectionWasAllowed: boolean
  movedPlanItemCount: number
}

const wasVendorCollectionReset = (reset: VendorCollectionReset) =>
  reset.collectionWasAllowed || reset.movedPlanItemCount > 0

const vendorCollectionResetNotice = (reset: VendorCollectionReset) => {
  if (!wasVendorCollectionReset(reset)) return ''
  const movedParts =
    reset.movedPlanItemCount > 0
      ? ` ${reset.movedPlanItemCount} vendor payment plan part${reset.movedPlanItemCount === 1 ? '' : 's'} moved to the agency.`
      : ''
  return ` Vendor payment collection has been turned off.${movedParts}`
}

const withCollectionNotice = (note: string | null, reset: VendorCollectionReset): string | null => {
  const notice = vendorCollectionResetNotice(reset).trim()
  if (!notice) return note
  return note ? `${note}. ${notice}` : notice
}

const resetVendorCollection = async (tx: DbTransaction, enquiry: Enquiry): Promise<VendorCollectionReset> => {
  if (enquiry.vendorCollectionAllowed) {
    await tx.update(enquiries).set({ vendorCollectionAllowed: false }).where(eq(enquiries.id, enquiry.id))
  }
  return {
    collectionWasAllowed: enquiry.vendorCollectionAllowed,
    movedPlanItemCount: await moveVendorPlanItemsToAgency(tx, enquiry.id),
  }
}

const insertLeadHistory = async (tx: DbTransaction, enquiry: Enquiry, entry: LeadHistoryEntry) => {
  await tx.insert(enquiryStatusHistory).values({
    enquiryId: enquiry.id,
    fromStatus: enquiry.status,
    toStatus: entry.toStatus ?? enquiry.status,
    actorType: entry.actorType,
    actorUserId: entry.actorUserId,
    note: entry.note,
  })
}

const leadEmailSummary = async (tx: DbTransaction, enquiry: Enquiry) => ({
  enquiryReference: enquiry.reference,
  destinationName: await findDestinationName(tx, enquiry.destinationId),
  travelDate: enquiry.travelDate,
  travellers: enquiry.travellers,
  durationLabel: durationPreferenceLabel(enquiry.durationPreference),
  portalUrl: env.VENDOR_PORTAL_URL,
})

const emailVendors = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  recipients: readonly VendorSummary[],
  template: VendorLeadEmailTemplate,
) => {
  if (recipients.length === 0) return
  const summary = await leadEmailSummary(tx, enquiry)
  const addresses = await loadVendorRecipients(
    tx,
    recipients.map((vendor) => vendor.id),
  )
  for (const vendor of recipients) {
    for (const toEmail of addresses.get(vendor.id) ?? []) {
      await enqueueEmail(tx, { template, toEmail, payload: { ...summary, vendorName: vendor.businessName } })
    }
  }
}

const notifyVendorAboutLead = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  vendorId: string,
  notice: { title: string; message: string },
) => {
  await notifyVendor(tx, {
    vendorId,
    category: 'lead',
    title: notice.title,
    message: notice.message,
    entityType: 'enquiry',
    entityId: enquiry.id,
  })
}

const openLeadToDestinationVendors = async (tx: DbTransaction, enquiry: Enquiry, now: Date): Promise<number> => {
  if (!enquiry.destinationId) return 0
  const eligible = await findEligibleVendors(tx, enquiry.id, enquiry.destinationId)
  if (eligible.length === 0) return 0
  await openVendorOffers(
    tx,
    enquiry.id,
    eligible.map((vendor) => vendor.id),
    now,
  )
  await emailVendors(tx, enquiry, eligible, 'vendor_lead_offered')
  for (const vendor of eligible) {
    await notifyVendorAboutLead(tx, enquiry, vendor.id, {
      title: 'New lead available',
      message: `Lead ${enquiry.reference} is open to partners in your destination. The first partner to accept it gets the trip.`,
    })
  }
  return eligible.length
}

const syncLeadStatusWithOpenOffers = async (tx: DbTransaction, enquiryId: string): Promise<EnquiryVendorLeadStatus> => {
  const vendorLeadStatus = leadStatusForOpenOffers(await countOpenVendorOffers(tx, enquiryId))
  await tx.update(enquiries).set({ vendorLeadStatus }).where(eq(enquiries.id, enquiryId))
  return vendorLeadStatus
}

const notifyNoVendorLeft = async (tx: DbTransaction, enquiry: Enquiry, body: string) => {
  await notify(tx, {
    type: 'vendor',
    title: `No destination vendor took lead ${enquiry.reference}`,
    body,
    entityType: 'enquiry',
    entityId: enquiry.id,
    targetTab: 'booking-enquiries',
  })
}

const requireVendorSummary = async (tx: DbTransaction, vendorId: string): Promise<VendorSummary> => {
  const vendor = await findVendorSummary(tx, vendorId)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  return vendor
}

export const offerCompletedLeadToVendors = async (tx: DbTransaction, enquiry: Enquiry) => {
  if (!canAutoOfferLead(enquiry, await hasAnyVendorOffer(tx, enquiry.id))) return
  const sentCount = await openLeadToDestinationVendors(tx, enquiry, new Date())
  if (sentCount === 0) return
  await tx.update(enquiries).set({ vendorLeadStatus: 'sent_to_vendor' }).where(eq(enquiries.id, enquiry.id))
  await insertLeadHistory(tx, enquiry, {
    actorType: 'system',
    actorUserId: null,
    note: `Sent to ${vendorCountLabel(sentCount)}`,
  })
}

export const closeLeadOffersOnStatusChange = async (tx: DbTransaction, enquiry: Enquiry, nextStatus: EnquiryStatus) => {
  if (!closesOpenLeadOffers(nextStatus)) return
  await closeOpenVendorOffers(tx, enquiry.id)
  if (enquiry.vendorLeadStatus === 'sent_to_vendor') {
    await tx.update(enquiries).set({ vendorLeadStatus: 'unassigned' }).where(eq(enquiries.id, enquiry.id))
  }
}

export const broadcastLeadToVendors = async (enquiryId: string, actorUserId: string, auditContext?: AuditContext) =>
  db.transaction(async (tx) => {
    const enquiry = await lockEnquiryForUpdate(tx, enquiryId)
    assertLeadBroadcastable(enquiry)
    const sentCount = await openLeadToDestinationVendors(tx, enquiry, new Date())
    const vendorLeadStatus = await syncLeadStatusWithOpenOffers(tx, enquiry.id)
    if (sentCount > 0) {
      await insertLeadHistory(tx, enquiry, {
        actorType: 'super_admin',
        actorUserId,
        note: `Sent to ${vendorCountLabel(sentCount)}`,
      })
    }
    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'enquiry.vendor_broadcast',
      entityType: 'enquiry',
      entityId: enquiry.id,
      changes: { sentCount, vendorLeadStatus },
      ...auditFields(auditContext),
    })
    return { vendorLeadStatus, sentCount }
  })

const acceptLeadOffer = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  vendor: VendorSummary,
  actor: PortalActor,
  note: string | null,
) => {
  const now = new Date()
  const nextStatus = statusOnLeadOwnership(enquiry.status)
  await updateVendorOffer(tx, enquiry.id, vendor.id, { status: 'accepted', respondedAt: now })
  await closeOpenVendorOffers(tx, enquiry.id)
  await tx
    .update(enquiries)
    .set({
      assignedVendorId: vendor.id,
      vendorLeadStatus: 'accepted',
      vendorAssignedAt: now,
      vendorRespondedAt: now,
      vendorResponseNote: note,
      status: nextStatus,
    })
    .where(eq(enquiries.id, enquiry.id))
  await insertLeadHistory(tx, enquiry, {
    toStatus: nextStatus,
    actorType: 'vendor',
    actorUserId: actor.userId,
    note: `Accepted by ${vendor.businessName}`,
  })
  await notify(tx, {
    type: 'vendor',
    title: 'Vendor accepted lead',
    body: `${vendor.businessName} accepted lead ${enquiry.reference}.`,
    entityType: 'enquiry',
    entityId: enquiry.id,
    targetTab: 'booking-enquiries',
  })
}

const declineLeadOffer = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  vendor: VendorSummary,
  actor: PortalActor,
  note: string | null,
) => {
  await updateVendorOffer(tx, enquiry.id, vendor.id, { status: 'declined', note, respondedAt: new Date() })
  await insertLeadHistory(tx, enquiry, {
    actorType: 'vendor',
    actorUserId: actor.userId,
    note: withNote(`Declined by ${vendor.businessName}`, note),
  })
  await notify(tx, {
    type: 'vendor',
    title: 'Vendor declined lead',
    body: withNote(`${vendor.businessName} declined lead ${enquiry.reference}`, note),
    entityType: 'enquiry',
    entityId: enquiry.id,
    targetTab: 'booking-enquiries',
  })
  const vendorLeadStatus = await syncLeadStatusWithOpenOffers(tx, enquiry.id)
  if (vendorLeadStatus === 'unassigned') {
    await notifyNoVendorLeft(
      tx,
      enquiry,
      `Every destination vendor declined lead ${enquiry.reference}. Assign a partner or send it again.`,
    )
  }
}

export interface VendorOfferWithdrawal {
  actorUserId: string
  reason: string
  keepDestinationId?: string | null | undefined
}

export const withdrawVendorOpenOffers = async (
  tx: DbTransaction,
  vendorId: string,
  withdrawal: VendorOfferWithdrawal,
) => {
  const enquiryIds = await findVendorOpenOfferEnquiryIds(tx, vendorId, withdrawal.keepDestinationId ?? null)
  if (enquiryIds.length === 0) return
  const vendor = await requireVendorSummary(tx, vendorId)
  for (const enquiryId of enquiryIds) {
    const enquiry = await lockEnquiryForUpdate(tx, enquiryId)
    const offer = await lockVendorOffer(tx, enquiryId, vendorId)
    if (offer.status !== 'open') continue
    await closeOpenVendorOffers(tx, enquiry.id, vendorId)
    await insertLeadHistory(tx, enquiry, {
      actorType: 'super_admin',
      actorUserId: withdrawal.actorUserId,
      note: `Closed the offer to ${vendor.businessName}: ${withdrawal.reason}`,
    })
    if (enquiry.vendorLeadStatus !== 'sent_to_vendor') continue
    const vendorLeadStatus = await syncLeadStatusWithOpenOffers(tx, enquiry.id)
    if (vendorLeadStatus === 'unassigned') {
      await notifyNoVendorLeft(
        tx,
        enquiry,
        `Lead ${enquiry.reference} is no longer open to any destination vendor because ${vendor.businessName}'s offer was closed (${withdrawal.reason}). Assign a partner or send it again.`,
      )
    }
  }
}

export const respondToLeadOffer = async (
  actor: PortalActor,
  enquiryId: string,
  input: LeadOfferResponseInput,
  auditContext?: AuditContext,
) =>
  db.transaction(async (tx) => {
    const enquiry = await lockEnquiryForUpdate(tx, enquiryId, 'Lead not found')
    const offer = await lockVendorOffer(tx, enquiryId, actor.vendorId)
    assertOfferOpenForResponse({
      vendorId: actor.vendorId,
      offerStatus: offer.status,
      enquiryStatus: enquiry.status,
      vendorLeadStatus: enquiry.vendorLeadStatus,
      assignedVendorId: enquiry.assignedVendorId,
    })
    if (
      input.decision === 'accepted' &&
      !(await isVendorEligibleForDestination(tx, actor.vendorId, enquiry.destinationId))
    ) {
      throw new AppError('CONFLICT', LEAD_NO_LONGER_OPEN_MESSAGE)
    }
    const vendor = await requireVendorSummary(tx, actor.vendorId)
    const note = input.note?.trim() || null
    if (input.decision === 'accepted') {
      await acceptLeadOffer(tx, enquiry, vendor, actor, note)
    } else {
      await declineLeadOffer(tx, enquiry, vendor, actor, note)
    }
    await auditLog(tx, {
      actorUserId: actor.userId,
      actorType: 'vendor_member',
      action: 'enquiry.vendor_response',
      entityType: 'enquiry',
      entityId: enquiry.id,
      changes: { vendorId: vendor.id, decision: input.decision, note },
      ...auditFields(auditContext),
    })
  })

const findAssignableVendor = async (vendorId: string): Promise<VendorSummary> => {
  const [vendor] = await db
    .select({ id: vendors.id, businessName: vendors.businessName, status: vendors.status })
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  if (vendor.status !== 'active') {
    throw new AppError('BAD_REQUEST', 'Only active vendors can be assigned bookings')
  }
  return { id: vendor.id, businessName: vendor.businessName }
}

const removeLeadOwner = async (tx: DbTransaction, enquiry: Enquiry, owner: VendorSummary, now: Date) => {
  await updateVendorOffer(tx, enquiry.id, owner.id, { status: 'removed', respondedAt: now })
  await emailVendors(tx, enquiry, [owner], 'vendor_lead_removed')
  await notifyVendorAboutLead(tx, enquiry, owner.id, {
    title: 'Trip moved',
    message: `KrikoTrip has moved trip ${enquiry.reference} away from you. You no longer need to work on it.`,
  })
}

export const releaseLeadOnEnquiryDelete = async (tx: DbTransaction, enquiry: Enquiry): Promise<string | null> => {
  const ownerId = leadOwnerId(enquiry)
  const owner = ownerId ? await findVendorSummary(tx, ownerId) : null
  await closeOpenVendorOffers(tx, enquiry.id)
  if (owner) {
    await removeLeadOwner(tx, enquiry, owner, new Date())
  }
  if (enquiry.assignedVendorId === null && enquiry.vendorLeadStatus === 'unassigned') return ownerId
  await tx
    .update(enquiries)
    .set({
      assignedVendorId: null,
      vendorLeadStatus: 'unassigned',
      vendorAssignedAt: null,
      vendorRespondedAt: null,
      vendorCoordinatorName: null,
      vendorCoordinatorPhone: null,
    })
    .where(eq(enquiries.id, enquiry.id))
  return ownerId
}

const giveLeadToVendor = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  vendor: VendorSummary,
  previousOwner: VendorSummary | null,
  context: { actorUserId: string; note: string | null; historyNote: string | null; now: Date },
) => {
  const nextStatus = statusOnLeadOwnership(enquiry.status)
  const ownerChanged = leadOwnerId(enquiry) !== vendor.id
  await upsertAcceptedVendorOffer(tx, enquiry.id, vendor.id, context.now)
  await closeOpenVendorOffers(tx, enquiry.id)
  await tx
    .update(enquiries)
    .set({
      assignedVendorId: vendor.id,
      vendorLeadStatus: 'accepted',
      vendorAssignedAt: context.now,
      vendorRespondedAt: context.now,
      vendorResponseNote: context.note,
      status: nextStatus,
      ...(ownerChanged ? { vendorCoordinatorName: null, vendorCoordinatorPhone: null } : {}),
    })
    .where(eq(enquiries.id, enquiry.id))
  await insertLeadHistory(tx, enquiry, {
    toStatus: nextStatus,
    actorType: 'super_admin',
    actorUserId: context.actorUserId,
    note: withNote(
      previousOwner
        ? `Reassigned from ${previousOwner.businessName} to ${vendor.businessName}`
        : `Assigned to ${vendor.businessName}`,
      context.historyNote,
    ),
  })
  if (ownerChanged) {
    await emailVendors(tx, enquiry, [vendor], 'vendor_lead_assigned')
    await notifyVendorAboutLead(tx, enquiry, vendor.id, {
      title: 'New trip assigned',
      message: `KrikoTrip has assigned trip ${enquiry.reference} to you.`,
    })
  }
  await notify(tx, {
    type: 'vendor',
    title: 'Lead assigned to vendor',
    body: `Lead ${enquiry.reference} assigned to ${vendor.businessName}.`,
    entityType: 'enquiry',
    entityId: enquiry.id,
    targetTab: 'booking-enquiries',
  })
}

const takeLeadBack = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  previousOwner: VendorSummary | null,
  context: { actorUserId: string; note: string | null; historyNote: string | null },
) => {
  await closeOpenVendorOffers(tx, enquiry.id)
  await tx
    .update(enquiries)
    .set({
      assignedVendorId: null,
      vendorLeadStatus: 'unassigned',
      vendorAssignedAt: null,
      vendorRespondedAt: null,
      vendorResponseNote: context.note,
      vendorCoordinatorName: null,
      vendorCoordinatorPhone: null,
    })
    .where(eq(enquiries.id, enquiry.id))
  await insertLeadHistory(tx, enquiry, {
    actorType: 'super_admin',
    actorUserId: context.actorUserId,
    note: withNote(
      previousOwner ? `Removed partner ${previousOwner.businessName}` : 'Withdrew the lead from destination vendors',
      context.historyNote,
    ),
  })
}

export const assignLeadToVendor = async (
  enquiryId: string,
  input: AssignVendorLeadInput,
  actorUserId: string,
  auditContext?: AuditContext,
) => {
  const vendor = input.vendorId ? await findAssignableVendor(input.vendorId) : null
  return db.transaction(async (tx) => {
    const enquiry = await lockEnquiryForUpdate(tx, enquiryId)
    assertLeadOpenForVendorChanges(enquiry.status)
    const now = new Date()
    const note = input.note?.trim() || null
    const previousOwnerId = leadOwnerId(enquiry)
    const previousOwner =
      previousOwnerId && previousOwnerId !== vendor?.id ? await findVendorSummary(tx, previousOwnerId) : null
    const collectionReset: VendorCollectionReset = previousOwner
      ? await resetVendorCollection(tx, enquiry)
      : { collectionWasAllowed: false, movedPlanItemCount: 0 }
    if (previousOwner) {
      await removeLeadOwner(tx, enquiry, previousOwner, now)
    }
    const historyNote = withCollectionNotice(note, collectionReset)
    if (vendor) {
      await giveLeadToVendor(tx, enquiry, vendor, previousOwner, { actorUserId, note, historyNote, now })
    } else {
      await takeLeadBack(tx, enquiry, previousOwner, { actorUserId, note, historyNote })
    }
    await auditLog(tx, {
      actorUserId,
      actorType: 'super_admin',
      action: 'enquiry.vendor_assignment',
      entityType: 'enquiry',
      entityId: enquiry.id,
      changes: {
        fromVendorId: previousOwnerId,
        toVendorId: vendor?.id ?? null,
        note,
        ...(wasVendorCollectionReset(collectionReset)
          ? { vendorCollectionAllowed: false, movedPlanItemCount: collectionReset.movedPlanItemCount }
          : {}),
      },
      ...auditFields(auditContext),
    })
    const vendorLeadStatus: EnquiryVendorLeadStatus = vendor ? 'accepted' : 'unassigned'
    return {
      id: enquiry.id,
      assignedVendorId: vendor?.id ?? null,
      vendorLeadStatus,
      vendorCollectionReset: wasVendorCollectionReset(collectionReset),
    }
  })
}

export const cancelVendorTrip = async (
  actor: PortalActor,
  enquiryId: string,
  reason: string,
  auditContext?: AuditContext,
) =>
  db.transaction(async (tx) => {
    const enquiry = await lockEnquiryForUpdate(tx, enquiryId, 'Lead not found')
    const offer = await lockVendorOffer(tx, enquiryId, actor.vendorId)
    if (offer.status !== 'accepted' || leadOwnerId(enquiry) !== actor.vendorId) {
      throw new AppError('CONFLICT', 'Only the partner who owns this trip can cancel it')
    }
    const now = new Date()
    const settings = await loadLeadSettings(tx)
    const hasVendorPayments = await hasVendorRecordedPayments(tx, enquiry.id, actor.vendorId)
    assertVendorCanCancel({
      enquiryStatus: enquiry.status,
      tripStartedAt: enquiry.tripStartedAt,
      hasVendorPayments,
      travelDate: enquiry.travelDate,
      cutoffDays: settings.vendorCancelCutoffDays,
      today: businessDateOf(now),
    })
    const vendor = await requireVendorSummary(tx, actor.vendorId)
    const trimmedReason = reason.trim()
    const nextStatus = statusAfterVendorCancel(enquiry.status)

    await updateVendorOffer(tx, enquiry.id, vendor.id, { status: 'cancelled', note: trimmedReason, respondedAt: now })
    await tx
      .update(enquiries)
      .set({
        assignedVendorId: null,
        vendorCoordinatorName: null,
        vendorCoordinatorPhone: null,
        vendorAssignedAt: null,
        vendorRespondedAt: null,
        status: nextStatus,
        confirmedAt: null,
      })
      .where(eq(enquiries.id, enquiry.id))
    const collectionReset = await resetVendorCollection(tx, enquiry)
    await insertLeadHistory(tx, enquiry, {
      toStatus: nextStatus,
      actorType: 'vendor',
      actorUserId: actor.userId,
      note: `Cancelled by ${vendor.businessName}: ${trimmedReason}`,
    })

    const reopenedLead: Enquiry = { ...enquiry, status: nextStatus, assignedVendorId: null }
    const reopenedCount = await openLeadToDestinationVendors(tx, reopenedLead, now)
    const vendorLeadStatus = await syncLeadStatusWithOpenOffers(tx, enquiry.id)
    if (reopenedCount > 0) {
      await insertLeadHistory(tx, reopenedLead, {
        actorType: 'system',
        actorUserId: null,
        note: `Reopened to ${vendorCountLabel(reopenedCount)}`,
      })
    }
    await notify(tx, {
      type: 'vendor',
      title: 'Vendor cancelled a trip',
      body: `${vendor.businessName} cancelled trip ${enquiry.reference}: ${trimmedReason}. ${
        reopenedCount > 0
          ? `The lead is open again to ${vendorCountLabel(reopenedCount)}.`
          : 'No other destination vendor is available. Please assign a partner.'
      }${vendorCollectionResetNotice(collectionReset)}`,
      entityType: 'enquiry',
      entityId: enquiry.id,
      targetTab: 'booking-enquiries',
    })
    await auditLog(tx, {
      actorUserId: actor.userId,
      actorType: 'vendor_member',
      action: 'enquiry.vendor_cancel',
      entityType: 'enquiry',
      entityId: enquiry.id,
      changes: {
        vendorId: vendor.id,
        reason: trimmedReason,
        fromStatus: enquiry.status,
        toStatus: nextStatus,
        reopenedCount,
        vendorLeadStatus,
        vendorCollectionAllowed: false,
        movedPlanItemCount: collectionReset.movedPlanItemCount,
      },
      ...auditFields(auditContext),
    })
  })
