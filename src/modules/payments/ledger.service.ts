import { and, eq, sql } from 'drizzle-orm'
import type { DbTransaction } from '@/db/client'
import {
  emailOutbox,
  enquiryPayments,
  type Enquiry,
  type EnquiryPayment,
  type EnquiryPaymentEntryStatus,
  type EnquiryPaymentKind,
  type PaymentMethod,
  type PaymentParty,
  type PaymentRecorderRole,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { enqueueEmail } from '@/modules/notifications/email-outbox.service'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import { requireRow } from '@/shared/rows'
import {
  assertEntryEditable,
  assertPaymentAllowed,
  assertReceivedAtNotInFuture,
  assertRefundAllowed,
  assertVoidKeepsLedgerValid,
  balanceDuePaise,
  editableUntilFrom,
} from './payments.policy'
import { loadEnquiryTotals, nextReceiptNumber, refreshPaymentCache } from './payments.repository'

export interface LedgerAuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
}

export interface Recorder {
  userId: string
  role: PaymentRecorderRole
  name: string
}

export interface EntryInput {
  kind: EnquiryPaymentKind
  amountPaise: number
  method: PaymentMethod
  receivedAt: Date
  party: PaymentParty
  handledByName?: string | null | undefined
  reference?: string | null | undefined
  note?: string | null | undefined
}

export interface EntryChanges {
  amountPaise?: number | undefined
  method?: PaymentMethod | undefined
  receivedAt?: Date | undefined
  handledByName?: string | undefined
  reference?: string | null | undefined
  note?: string | null | undefined
}

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  cheque: 'Cheque',
  other: 'Other',
}

const receiptEmailTemplate = 'payment_received_customer'

const auditFields = (context: LedgerAuditContext | undefined) => ({
  ip: context?.ip ?? null,
  userAgent: context?.userAgent ?? null,
  requestId: context?.requestId ?? null,
})

const actorTypeOf = (role: PaymentRecorderRole) => (role === 'admin' ? 'super_admin' : 'vendor_member')

const trimmedOrNull = (value: string | null | undefined): string | null => value?.trim() || null

export const writeLedgerAudit = async (
  tx: DbTransaction,
  recorder: Pick<Recorder, 'userId' | 'role'>,
  action: string,
  entry: Pick<EnquiryPayment, 'id' | 'enquiryId'>,
  changes: Record<string, unknown>,
  context: LedgerAuditContext | undefined,
) =>
  auditLog(tx, {
    actorUserId: recorder.userId,
    actorType: actorTypeOf(recorder.role),
    action,
    entityType: 'enquiry_payment',
    entityId: entry.id,
    changes: { enquiryId: entry.enquiryId, ...changes },
    ...auditFields(context),
  })

const assertEntryFits = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  kind: EnquiryPaymentKind,
  amountPaise: number,
  replacedAmountPaise?: number,
) => {
  const totals = await loadEnquiryTotals(tx, enquiry.id)
  if (kind === 'refund') {
    assertRefundAllowed({ totals, amountPaise, ...(replacedAmountPaise !== undefined ? { replacedAmountPaise } : {}) })
    return
  }
  assertPaymentAllowed({
    enquiryStatus: enquiry.status,
    finalPricePaise: enquiry.finalPricePaise,
    totals,
    amountPaise,
    ...(replacedAmountPaise !== undefined ? { replacedAmountPaise } : {}),
  })
}

const vendorIdForParty = (enquiry: Enquiry, party: PaymentParty): string | null => {
  if (party === 'agency') return null
  if (!enquiry.assignedVendorId || enquiry.vendorLeadStatus !== 'accepted') {
    throw new AppError('BAD_REQUEST', 'This booking has no vendor who accepted it')
  }
  return enquiry.assignedVendorId
}

export const receivedByLabel = (entry: Pick<EnquiryPayment, 'party' | 'handledByName'>, vendorName: string | null) =>
  entry.party === 'agency' ? 'KrikoTrip' : `${entry.handledByName}${vendorName ? ` (${vendorName})` : ''}`

const receiptPayload = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  entry: EnquiryPayment,
  vendorName: string | null,
) => {
  const totals = await loadEnquiryTotals(tx, enquiry.id)
  const balance = balanceDuePaise(enquiry.finalPricePaise, totals.receivedPaise)
  return {
    paymentId: entry.id,
    customerName: enquiry.customerName,
    enquiryReference: enquiry.reference,
    receiptNumber: entry.receiptNumber,
    amountFormatted: formatInr(entry.amountPaise),
    methodLabel: paymentMethodLabels[entry.method],
    receivedBy: receivedByLabel(entry, vendorName),
    receivedOn: entry.receivedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' }),
    balanceFormatted: balance !== null && balance > 0 ? formatInr(balance) : null,
  }
}

const queuedReceiptCondition = (entryId: string) =>
  and(
    eq(emailOutbox.template, receiptEmailTemplate),
    eq(emailOutbox.status, 'pending'),
    sql`${emailOutbox.payload}->>'paymentId' = ${entryId}`,
  )

export const queueCustomerReceipt = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  entry: EnquiryPayment,
  vendorName: string | null,
  sendAfter: Date | undefined,
) => {
  if (entry.kind !== 'payment' || entry.status !== 'confirmed' || !enquiry.customerEmail) return
  await enqueueEmail(tx, {
    template: receiptEmailTemplate,
    toEmail: enquiry.customerEmail,
    payload: await receiptPayload(tx, enquiry, entry, vendorName),
    sendAfter,
  })
}

export const refreshQueuedReceipt = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  entry: EnquiryPayment,
  vendorName: string | null,
) => {
  await tx
    .update(emailOutbox)
    .set({ payload: await receiptPayload(tx, enquiry, entry, vendorName), updatedAt: new Date() })
    .where(queuedReceiptCondition(entry.id))
}

export const dropQueuedReceipt = async (tx: DbTransaction, entryId: string) => {
  await tx.delete(emailOutbox).where(queuedReceiptCondition(entryId))
}

export const insertLedgerEntry = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  input: EntryInput,
  recorder: Recorder,
  status: Extract<EnquiryPaymentEntryStatus, 'confirmed' | 'pending'>,
  defaultHandlerName: string,
  context: LedgerAuditContext | undefined,
) => {
  const now = new Date()
  assertReceivedAtNotInFuture(input.receivedAt, now)
  await assertEntryFits(tx, enquiry, input.kind, input.amountPaise)
  const [created] = await tx
    .insert(enquiryPayments)
    .values({
      enquiryId: enquiry.id,
      receiptNumber: await nextReceiptNumber(tx, now),
      kind: input.kind,
      amountPaise: input.amountPaise,
      method: input.method,
      receivedAt: input.receivedAt,
      party: input.party,
      vendorId: vendorIdForParty(enquiry, input.party),
      handledByName: trimmedOrNull(input.handledByName) ?? defaultHandlerName,
      reference: trimmedOrNull(input.reference),
      note: trimmedOrNull(input.note),
      status,
      recordedByUserId: recorder.userId,
      recordedByRole: recorder.role,
      editableUntil: editableUntilFrom(now),
      createdAt: now,
      updatedAt: now,
    })
    .returning()
  const entry = requireRow(created, 'Failed to record the payment')
  await refreshPaymentCache(tx, enquiry.id, enquiry.finalPricePaise)
  await writeLedgerAudit(
    tx,
    recorder,
    input.kind === 'refund' ? 'payment.refund_recorded' : 'payment.recorded',
    entry,
    { receiptNumber: entry.receiptNumber, amountPaise: entry.amountPaise, method: entry.method, party: entry.party, status },
    context,
  )
  return entry
}

export const updateLedgerEntry = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  entry: EnquiryPayment,
  changes: EntryChanges,
  recorder: Recorder,
  context: LedgerAuditContext | undefined,
) => {
  const now = new Date()
  assertEntryEditable(entry, recorder.userId, now)
  if (changes.receivedAt) assertReceivedAtNotInFuture(changes.receivedAt, now)
  const amountPaise = changes.amountPaise ?? entry.amountPaise
  await assertEntryFits(tx, enquiry, entry.kind, amountPaise, entry.amountPaise)
  if (entry.kind === 'payment' && entry.status === 'confirmed' && amountPaise < entry.amountPaise) {
    assertVoidKeepsLedgerValid(await loadEnquiryTotals(tx, enquiry.id), {
      kind: 'payment',
      amountPaise: entry.amountPaise - amountPaise,
      status: 'confirmed',
    })
  }
  const [updated] = await tx
    .update(enquiryPayments)
    .set({
      amountPaise,
      method: changes.method ?? entry.method,
      receivedAt: changes.receivedAt ?? entry.receivedAt,
      handledByName: changes.handledByName?.trim() || entry.handledByName,
      reference: changes.reference !== undefined ? trimmedOrNull(changes.reference) : entry.reference,
      note: changes.note !== undefined ? trimmedOrNull(changes.note) : entry.note,
      updatedAt: now,
    })
    .where(eq(enquiryPayments.id, entry.id))
    .returning()
  const saved = requireRow(updated, 'Failed to update the payment')
  await refreshPaymentCache(tx, enquiry.id, enquiry.finalPricePaise)
  await writeLedgerAudit(
    tx,
    recorder,
    'payment.edited',
    saved,
    {
      before: { amountPaise: entry.amountPaise, method: entry.method, receivedAt: entry.receivedAt.toISOString() },
      after: { amountPaise: saved.amountPaise, method: saved.method, receivedAt: saved.receivedAt.toISOString() },
    },
    context,
  )
  return saved
}

export const deleteLedgerEntry = async (
  tx: DbTransaction,
  enquiry: Enquiry,
  entry: EnquiryPayment,
  recorder: Recorder,
  context: LedgerAuditContext | undefined,
) => {
  assertEntryEditable(entry, recorder.userId, new Date())
  if (entry.status === 'confirmed') {
    assertVoidKeepsLedgerValid(await loadEnquiryTotals(tx, enquiry.id), entry)
  }
  await tx.delete(enquiryPayments).where(eq(enquiryPayments.id, entry.id))
  await dropQueuedReceipt(tx, entry.id)
  await refreshPaymentCache(tx, enquiry.id, enquiry.finalPricePaise)
  await writeLedgerAudit(
    tx,
    recorder,
    'payment.deleted',
    entry,
    { receiptNumber: entry.receiptNumber, amountPaise: entry.amountPaise, kind: entry.kind },
    context,
  )
}
