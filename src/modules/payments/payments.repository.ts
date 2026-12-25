import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  enquiries,
  enquiryPaymentPlanItems,
  enquiryPayments,
  tourPackages,
  users,
  vendors,
  type Enquiry,
} from '@/db/schema'
import { AppError } from '@/shared/errors'
import { formatReceiptNumber } from '@/shared/ids'
import { requireRow } from '@/shared/rows'
import { computeLedgerTotals, derivePaymentStatus, type LedgerTotals } from './payments.policy'

export type Executor = typeof db | DbTransaction

export const ledgerEntrySelection = {
  entry: enquiryPayments,
  vendorName: vendors.businessName,
  recordedByName: users.name,
}

export const selectLedgerRows = (executor: Executor = db) =>
  executor
    .select(ledgerEntrySelection)
    .from(enquiryPayments)
    .leftJoin(vendors, eq(vendors.id, enquiryPayments.vendorId))
    .leftJoin(users, eq(users.id, enquiryPayments.recordedByUserId))
    .$dynamic()

export type LedgerRow = Awaited<ReturnType<typeof selectLedgerRows>>[number]

export const loadEnquiryLedger = (executor: Executor, enquiryId: string) =>
  selectLedgerRows(executor)
    .where(eq(enquiryPayments.enquiryId, enquiryId))
    .orderBy(asc(enquiryPayments.receivedAt), asc(enquiryPayments.createdAt))

export const loadEnquiryTotals = async (executor: Executor, enquiryId: string): Promise<LedgerTotals> => {
  const rows = await executor
    .select({ kind: enquiryPayments.kind, amountPaise: enquiryPayments.amountPaise, status: enquiryPayments.status })
    .from(enquiryPayments)
    .where(eq(enquiryPayments.enquiryId, enquiryId))
  return computeLedgerTotals(rows)
}

export const loadPlanItems = (executor: Executor, enquiryId: string) =>
  executor
    .select()
    .from(enquiryPaymentPlanItems)
    .where(eq(enquiryPaymentPlanItems.enquiryId, enquiryId))
    .orderBy(asc(enquiryPaymentPlanItems.sortOrder))

export const loadPlanItemsFor = async (enquiryIds: readonly string[]) => {
  const grouped = new Map<string, Awaited<ReturnType<typeof loadPlanItems>>>()
  if (enquiryIds.length === 0) return grouped
  const rows = await db
    .select()
    .from(enquiryPaymentPlanItems)
    .where(inArray(enquiryPaymentPlanItems.enquiryId, [...enquiryIds]))
    .orderBy(asc(enquiryPaymentPlanItems.enquiryId), asc(enquiryPaymentPlanItems.sortOrder))
  for (const row of rows) {
    grouped.set(row.enquiryId, [...(grouped.get(row.enquiryId) ?? []), row])
  }
  return grouped
}

export const moveVendorPlanItemsToAgency = async (tx: DbTransaction, enquiryId: string): Promise<number> => {
  const moved = await tx
    .update(enquiryPaymentPlanItems)
    .set({ collector: 'agency' })
    .where(and(eq(enquiryPaymentPlanItems.enquiryId, enquiryId), eq(enquiryPaymentPlanItems.collector, 'vendor')))
    .returning({ id: enquiryPaymentPlanItems.id })
  return moved.length
}

export const refreshPaymentCache = async (tx: DbTransaction, enquiryId: string, finalPricePaise: number | null) => {
  const totals = await loadEnquiryTotals(tx, enquiryId)
  await tx
    .update(enquiries)
    .set({
      paymentStatus: derivePaymentStatus(totals, finalPricePaise),
      amountPaidPaise: Math.max(0, totals.receivedPaise),
      updatedAt: new Date(),
    })
    .where(eq(enquiries.id, enquiryId))
  return totals
}

export const nextReceiptNumber = async (tx: DbTransaction, now: Date): Promise<string> => {
  const result = await tx.execute<{ seq: string }>(sql`SELECT nextval('payment_receipt_seq') as seq`)
  const sequence = Number(result.rows[0]?.seq)
  return formatReceiptNumber(now, sequence)
}

export const lockLedgerEntry = async (tx: DbTransaction, entryId: string) => {
  const [entry] = await tx.select().from(enquiryPayments).where(eq(enquiryPayments.id, entryId)).limit(1).for('update')
  if (!entry) {
    throw new AppError('NOT_FOUND', 'Payment entry not found')
  }
  return entry
}

export const lockEnquiryRow = async (tx: DbTransaction, enquiryId: string): Promise<Enquiry> => {
  const [enquiry] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), sql`${enquiries.deletedAt} is null`))
    .limit(1)
    .for('update')
  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  return enquiry
}

export const loadEnquiryWithNights = async (executor: Executor, enquiryId: string) => {
  const [row] = await executor
    .select({ enquiry: enquiries, packageNights: tourPackages.nights })
    .from(enquiries)
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .where(and(eq(enquiries.id, enquiryId), sql`${enquiries.deletedAt} is null`))
    .limit(1)
  if (!row) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  return row
}

export const loadUserName = async (executor: Executor, userId: string): Promise<string | null> => {
  const [row] = await executor.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1)
  return row ? row.name || row.email : null
}

export const requireLedgerRow = async (executor: Executor, entryId: string): Promise<LedgerRow> => {
  const [row] = await selectLedgerRows(executor).where(eq(enquiryPayments.id, entryId)).limit(1)
  return requireRow(row, 'Payment entry missing after write')
}
