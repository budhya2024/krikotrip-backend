import { and, asc, eq } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { enquiries, enquiryPayments, type EnquiryPayment, type PaymentMethod } from '@/db/schema'
import { notify } from '@/modules/notifications/notifications.service'
import { bookingScope, findPortalMember } from '@/modules/vendor-portal/vendor-portal.repository'
import { businessDateOf } from '@/modules/vendor-portal/vendor-portal.policy'
import type { PortalActor, PortalAuditContext } from '@/modules/vendor-portal/vendor-portal.types'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import { deleteLedgerEntry, insertLedgerEntry, updateLedgerEntry, type EntryChanges, type Recorder } from './ledger.service'
import { toPaymentEntry, toPlanView, tripTimelineOf } from './payments.mappers'
import { assertVendorCollectionAllowed, balanceDuePaise, computeLedgerTotals } from './payments.policy'
import { loadEnquiryLedger, loadEnquiryWithNights, loadPlanItems, lockLedgerEntry, selectLedgerRows } from './payments.repository'

export interface VendorCollectionInput {
  amountPaise: number
  method: PaymentMethod
  receivedAt: Date
  handledByName?: string | null | undefined
  reference?: string | null | undefined
  note?: string | null | undefined
}

const vendorRecorder = async (actor: PortalActor): Promise<Recorder> => {
  const member = await findPortalMember(db, actor.memberId)
  return { userId: actor.userId, role: 'vendor_member', name: member.name }
}

const assertVendorBooking = async (vendorId: string, enquiryId: string) => {
  const [booking] = await db
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), bookingScope(vendorId)))
    .limit(1)
  if (!booking) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
}

const lockVendorBooking = async (tx: DbTransaction, vendorId: string, enquiryId: string) => {
  const [enquiry] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), bookingScope(vendorId)))
    .limit(1)
    .for('update')
  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  return enquiry
}

const lockOwnCollection = async (tx: DbTransaction, actor: PortalActor, entryId: string): Promise<EnquiryPayment> => {
  const entry = await lockLedgerEntry(tx, entryId)
  if (entry.vendorId !== actor.vendorId || entry.recordedByRole !== 'vendor_member') {
    throw new AppError('NOT_FOUND', 'Payment entry not found')
  }
  return entry
}

export const getVendorBookingPayments = async (actor: PortalActor, enquiryId: string) => {
  await assertVendorBooking(actor.vendorId, enquiryId)
  const { enquiry, packageNights } = await loadEnquiryWithNights(db, enquiryId)
  const [ledger, plan, ownEntries] = await Promise.all([
    loadEnquiryLedger(db, enquiryId),
    loadPlanItems(db, enquiryId),
    selectLedgerRows(db)
      .where(and(eq(enquiryPayments.enquiryId, enquiryId), eq(enquiryPayments.vendorId, actor.vendorId)))
      .orderBy(asc(enquiryPayments.receivedAt)),
  ])
  const totals = computeLedgerTotals(ledger.map((row) => row.entry))
  const now = new Date()
  const collectionAllowed = enquiry.vendorCollectionAllowed
  const planView = toPlanView(plan, totals.receivedPaise, tripTimelineOf(enquiry, packageNights, businessDateOf(now)))
  return {
    collectionAllowed,
    balanceDuePaise: collectionAllowed ? balanceDuePaise(enquiry.finalPricePaise, totals.receivedPaise) : null,
    toCollect: planView
      .filter((item) => item.collector === 'vendor')
      .map(({ id, label, amountPaise, paidPaise, dueOn, dueDate, status }) => ({
        id,
        label,
        amountPaise,
        paidPaise,
        dueOn,
        dueDate,
        status,
      })),
    entries: ownEntries.map((row) => toPaymentEntry(row, actor.userId, now)),
  }
}

const notifyOperations = async (
  tx: DbTransaction,
  enquiry: { id: string; reference: string },
  title: string,
  body: string,
) =>
  notify(tx, { type: 'vendor', title, body, entityType: 'enquiry', entityId: enquiry.id, targetTab: 'payments' })

export const recordVendorCollection = async (
  actor: PortalActor,
  enquiryId: string,
  input: VendorCollectionInput,
  context?: PortalAuditContext,
) => {
  const recorder = await vendorRecorder(actor)
  await db.transaction(async (tx) => {
    const enquiry = await lockVendorBooking(tx, actor.vendorId, enquiryId)
    assertVendorCollectionAllowed({ vendorCollectionAllowed: enquiry.vendorCollectionAllowed, enquiryStatus: enquiry.status })
    const entry = await insertLedgerEntry(
      tx,
      enquiry,
      { ...input, kind: 'payment', party: 'vendor' },
      recorder,
      'pending',
      recorder.name,
      context,
    )
    await notifyOperations(
      tx,
      enquiry,
      'Vendor recorded a collection',
      `${recorder.name} recorded ${formatInr(entry.amountPaise)} collected on booking ${enquiry.reference}. Please confirm it.`,
    )
  })
  return getVendorBookingPayments(actor, enquiryId)
}

export const updateVendorCollection = async (
  actor: PortalActor,
  entryId: string,
  changes: EntryChanges,
  context?: PortalAuditContext,
) => {
  const recorder = await vendorRecorder(actor)
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockOwnCollection(tx, actor, entryId)
    const enquiry = await lockVendorBooking(tx, actor.vendorId, current.enquiryId)
    const saved = await updateLedgerEntry(tx, enquiry, current, changes, recorder, context)
    await notifyOperations(
      tx,
      enquiry,
      'Vendor edited a collection',
      `${recorder.name} changed collection ${saved.receiptNumber} on booking ${enquiry.reference} to ${formatInr(saved.amountPaise)}.`,
    )
    return enquiry.id
  })
  return getVendorBookingPayments(actor, enquiryId)
}

export const deleteVendorCollection = async (actor: PortalActor, entryId: string, context?: PortalAuditContext) => {
  const recorder = await vendorRecorder(actor)
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockOwnCollection(tx, actor, entryId)
    const enquiry = await lockVendorBooking(tx, actor.vendorId, current.enquiryId)
    await deleteLedgerEntry(tx, enquiry, current, recorder, context)
    await notifyOperations(
      tx,
      enquiry,
      'Vendor deleted a collection',
      `${recorder.name} deleted collection ${current.receiptNumber} (${formatInr(current.amountPaise)}) on booking ${enquiry.reference}.`,
    )
    return enquiry.id
  })
  return getVendorBookingPayments(actor, enquiryId)
}
