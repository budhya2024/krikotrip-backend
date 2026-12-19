import type { Enquiry, EnquiryPaymentPlanItem, VendorCashHandover } from '@/db/schema'
import { resolveReturnDate } from '@/modules/vendor-portal/vendor-portal.policy'
import type { LedgerRow } from './payments.repository'
import {
  allocatePlan,
  balanceDuePaise,
  canEditEntry,
  derivePaymentStatus,
  isPlanOutOfBalance,
  isWithinEditWindow,
  type LedgerTotals,
  type TripTimeline,
} from './payments.policy'

const isoOrNull = (value: Date | null): string | null => (value ? value.toISOString() : null)

export const toPaymentEntry = (row: LedgerRow, viewerUserId: string, now: Date) => {
  const entry = row.entry
  return {
    id: entry.id,
    enquiryId: entry.enquiryId,
    receiptNumber: entry.receiptNumber,
    kind: entry.kind,
    amountPaise: entry.amountPaise,
    method: entry.method,
    receivedAt: entry.receivedAt.toISOString(),
    party: entry.party,
    vendorId: entry.vendorId,
    vendorName: row.vendorName,
    handledByName: entry.handledByName,
    reference: entry.reference,
    note: entry.note,
    status: entry.status,
    statusReason: entry.statusReason,
    reviewedAt: isoOrNull(entry.reviewedAt),
    recordedByName: row.recordedByName,
    recordedByRole: entry.recordedByRole,
    createdAt: entry.createdAt.toISOString(),
    editableUntil: entry.editableUntil.toISOString(),
    canEdit: canEditEntry(entry, viewerUserId, now),
  }
}

export type PaymentEntryView = ReturnType<typeof toPaymentEntry>

export const tripTimelineOf = (enquiry: Enquiry, packageNights: number | null, today: string): TripTimeline => ({
  today,
  travelDate: enquiry.travelDate,
  returnDate: resolveReturnDate({ returnDate: enquiry.returnDate, travelDate: enquiry.travelDate, packageNights }),
  tripStarted: enquiry.tripStartedAt !== null,
  tripCompleted: enquiry.status === 'completed',
})

export const toPlanView = (items: readonly EnquiryPaymentPlanItem[], receivedPaise: number, timeline: TripTimeline) =>
  allocatePlan(items, receivedPaise, timeline).map(({ item, paidPaise, status }) => ({
    id: item.id,
    label: item.label,
    amountPaise: item.amountPaise,
    dueOn: item.dueOn,
    dueDate: item.dueDate,
    collector: item.collector,
    paidPaise,
    status,
  }))

export type PlanItemView = ReturnType<typeof toPlanView>[number]

export const toPaymentSummary = (
  finalPricePaise: number | null,
  totals: LedgerTotals,
  plan: readonly EnquiryPaymentPlanItem[],
) => ({
  finalPricePaise,
  receivedPaise: totals.receivedPaise,
  paymentsPaise: totals.paymentsPaise,
  refundsPaise: totals.refundsPaise,
  pendingPaise: totals.pendingPaise,
  balancePaise: balanceDuePaise(finalPricePaise, totals.receivedPaise),
  paymentStatus: derivePaymentStatus(totals, finalPricePaise),
  planOutOfBalance: isPlanOutOfBalance(plan, finalPricePaise),
})

export const toHandoverView = (
  handover: VendorCashHandover,
  enquiryReference: string | null,
  viewerUserId: string | null,
  now: Date,
) => ({
  id: handover.id,
  vendorId: handover.vendorId,
  enquiryId: handover.enquiryId,
  enquiryReference,
  amountPaise: handover.amountPaise,
  method: handover.method,
  handedOverAt: handover.handedOverAt.toISOString(),
  receivedByName: handover.receivedByName,
  reference: handover.reference,
  note: handover.note,
  status: handover.status,
  statusReason: handover.statusReason,
  createdAt: handover.createdAt.toISOString(),
  editableUntil: handover.editableUntil.toISOString(),
  canEdit:
    viewerUserId !== null &&
    handover.recordedByUserId === viewerUserId &&
    handover.status === 'confirmed' &&
    isWithinEditWindow(handover.editableUntil, now),
})

export type HandoverView = ReturnType<typeof toHandoverView>
