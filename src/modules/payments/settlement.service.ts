import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import {
  enquiries,
  enquiryPayments,
  vendorCashHandovers,
  vendorPayouts,
  vendors,
  type PaymentMethod,
  type VendorCashHandover,
} from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import { requireRow } from '@/shared/rows'
import type { AdminActor } from './payments.service'
import type { LedgerAuditContext } from './ledger.service'
import { toHandoverView } from './payments.mappers'
import {
  assertReceivedAtNotInFuture,
  computeVendorSettlement,
  editableUntilFrom,
  isWithinEditWindow,
  suggestedPayoutPaise,
} from './payments.policy'

const sumOf = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

const findVendor = async (vendorId: string) => {
  const [vendor] = await db
    .select({ id: vendors.id, businessName: vendors.businessName })
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  return vendor
}

const groupSums = <T extends { enquiryId: string | null; amountPaise: number }>(rows: readonly T[]) => {
  const sums = new Map<string, number>()
  for (const row of rows) {
    if (row.enquiryId) sums.set(row.enquiryId, (sums.get(row.enquiryId) ?? 0) + row.amountPaise)
  }
  return sums
}

export const getVendorSettlement = async (vendorId: string, viewerUserId: string | null) => {
  await findVendor(vendorId)
  const [bookingRows, ledgerRows, handovers, payouts] = await Promise.all([
    db
      .select({
        id: enquiries.id,
        reference: enquiries.reference,
        customerName: enquiries.customerName,
        status: enquiries.status,
        travelDate: enquiries.travelDate,
        sharePaise: enquiries.vendorPayoutPaise,
      })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.assignedVendorId, vendorId),
          eq(enquiries.vendorLeadStatus, 'accepted'),
          isNull(enquiries.deletedAt),
          inArray(enquiries.status, ['confirmed', 'completed', 'cancelled']),
        ),
      )
      .orderBy(sql`${enquiries.travelDate} desc nulls last`),
    db
      .select({ enquiryId: enquiryPayments.enquiryId, kind: enquiryPayments.kind, amountPaise: enquiryPayments.amountPaise })
      .from(enquiryPayments)
      .where(
        and(
          eq(enquiryPayments.vendorId, vendorId),
          eq(enquiryPayments.party, 'vendor'),
          eq(enquiryPayments.status, 'confirmed'),
        ),
      ),
    db
      .select({ handover: vendorCashHandovers, enquiryReference: enquiries.reference })
      .from(vendorCashHandovers)
      .leftJoin(enquiries, eq(enquiries.id, vendorCashHandovers.enquiryId))
      .where(eq(vendorCashHandovers.vendorId, vendorId))
      .orderBy(desc(vendorCashHandovers.handedOverAt)),
    db
      .select({ enquiryId: vendorPayouts.enquiryId, amountPaise: vendorPayouts.amountPaise })
      .from(vendorPayouts)
      .where(and(eq(vendorPayouts.vendorId, vendorId), eq(vendorPayouts.status, 'paid'))),
  ])

  const collected = groupSums(ledgerRows.filter((row) => row.kind === 'payment'))
  const refunded = groupSums(ledgerRows.filter((row) => row.kind === 'refund'))
  const confirmedHandovers = handovers.map((row) => row.handover).filter((handover) => handover.status === 'confirmed')
  const handedOver = groupSums(confirmedHandovers)
  const paidOut = groupSums(payouts)

  const bookings = bookingRows
    .map((booking) => {
      const collectedPaise = (collected.get(booking.id) ?? 0) - (refunded.get(booking.id) ?? 0)
      const handedOverPaise = handedOver.get(booking.id) ?? 0
      const payoutsPaidPaise = paidOut.get(booking.id) ?? 0
      const cashKeptPaise = collectedPaise - handedOverPaise
      return {
        enquiryId: booking.id,
        reference: booking.reference,
        customerName: booking.customerName,
        status: booking.status,
        travelDate: booking.travelDate,
        sharePaise: booking.status === 'cancelled' ? 0 : booking.sharePaise ?? 0,
        collectedPaise,
        handedOverPaise,
        cashKeptPaise,
        payoutsPaidPaise,
        suggestedPayoutPaise:
          booking.status === 'completed'
            ? suggestedPayoutPaise({ sharePaise: booking.sharePaise, cashKeptPaise, payoutsPaidPaise })
            : 0,
      }
    })
    .filter(
      (booking) =>
        booking.status !== 'cancelled' || booking.collectedPaise !== 0 || booking.handedOverPaise !== 0 || booking.payoutsPaidPaise !== 0,
    )

  const facts = {
    completedSharePaise: sumOf(bookings.filter((booking) => booking.status === 'completed').map((booking) => booking.sharePaise)),
    payoutsPaidPaise: sumOf(payouts.map((payout) => payout.amountPaise)),
    collectedPaise: sumOf(ledgerRows.filter((row) => row.kind === 'payment').map((row) => row.amountPaise)),
    refundedByVendorPaise: sumOf(ledgerRows.filter((row) => row.kind === 'refund').map((row) => row.amountPaise)),
    handedOverPaise: sumOf(confirmedHandovers.map((handover) => handover.amountPaise)),
  }
  const now = new Date()
  return {
    summary: {
      ...facts,
      upcomingSharePaise: sumOf(bookings.filter((booking) => booking.status === 'confirmed').map((booking) => booking.sharePaise)),
      ...computeVendorSettlement(facts),
    },
    bookings,
    handovers: handovers.map((row) => toHandoverView(row.handover, row.enquiryReference, viewerUserId, now)),
  }
}

export interface HandoverInput {
  enquiryId?: string | null | undefined
  amountPaise: number
  method: PaymentMethod
  handedOverAt: Date
  receivedByName: string
  reference?: string | null | undefined
  note?: string | null | undefined
}

export interface HandoverChanges {
  enquiryId?: string | null | undefined
  amountPaise?: number | undefined
  method?: PaymentMethod | undefined
  handedOverAt?: Date | undefined
  receivedByName?: string | undefined
  reference?: string | null | undefined
  note?: string | null | undefined
}

const lockHandover = async (tx: DbTransaction, vendorId: string, handoverId: string) => {
  const [handover] = await tx
    .select()
    .from(vendorCashHandovers)
    .where(and(eq(vendorCashHandovers.id, handoverId), eq(vendorCashHandovers.vendorId, vendorId)))
    .limit(1)
    .for('update')
  if (!handover) {
    throw new AppError('NOT_FOUND', 'Handover not found')
  }
  return handover
}

const assertHandoverEditable = (handover: VendorCashHandover, userId: string) => {
  if (handover.recordedByUserId !== userId) {
    throw new AppError('FORBIDDEN', 'Only the person who recorded this handover can change it')
  }
  if (handover.status !== 'confirmed' || !isWithinEditWindow(handover.editableUntil, new Date())) {
    throw new AppError('CONFLICT', 'Handovers can only be changed within 10 minutes of recording them', {
      reason: 'payment_locked',
    })
  }
}

const assertBookingBelongsToVendor = async (tx: DbTransaction, vendorId: string, enquiryId: string | null | undefined) => {
  if (!enquiryId) return
  const [booking] = await tx
    .select({ id: enquiries.id })
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), eq(enquiries.assignedVendorId, vendorId), isNull(enquiries.deletedAt)))
    .limit(1)
  if (!booking) {
    throw new AppError('BAD_REQUEST', 'That booking is not assigned to this vendor')
  }
}

const handoverAudit = (
  tx: DbTransaction,
  actor: AdminActor,
  action: string,
  handover: VendorCashHandover,
  changes: Record<string, unknown>,
  context: LedgerAuditContext | undefined,
) =>
  auditLog(tx, {
    actorUserId: actor.userId,
    actorType: 'super_admin',
    action,
    entityType: 'vendor_cash_handover',
    entityId: handover.id,
    changes: { vendorId: handover.vendorId, enquiryId: handover.enquiryId, ...changes },
    ip: context?.ip ?? null,
    userAgent: context?.userAgent ?? null,
    requestId: context?.requestId ?? null,
  })

const notifyHandover = (tx: DbTransaction, handover: VendorCashHandover, title: string, message: string) =>
  notifyVendor(tx, {
    vendorId: handover.vendorId,
    category: 'payment',
    title,
    message,
    entityType: 'vendor_cash_handover',
    entityId: handover.id,
  })

export const recordHandover = async (
  vendorId: string,
  input: HandoverInput,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  const vendor = await findVendor(vendorId)
  await db.transaction(async (tx) => {
    const now = new Date()
    assertReceivedAtNotInFuture(input.handedOverAt, now)
    await assertBookingBelongsToVendor(tx, vendorId, input.enquiryId)
    const [created] = await tx
      .insert(vendorCashHandovers)
      .values({
        vendorId,
        enquiryId: input.enquiryId ?? null,
        amountPaise: input.amountPaise,
        method: input.method,
        handedOverAt: input.handedOverAt,
        receivedByName: input.receivedByName.trim(),
        reference: input.reference?.trim() || null,
        note: input.note?.trim() || null,
        recordedByUserId: actor.userId,
        editableUntil: editableUntilFrom(now),
        createdAt: now,
        updatedAt: now,
      })
      .returning()
    const handover = requireRow(created, 'Failed to record the handover')
    await handoverAudit(tx, actor, 'vendor_handover.recorded', handover, { amountPaise: handover.amountPaise }, context)
    await notifyHandover(
      tx,
      handover,
      'Cash handover recorded',
      `KrikoTrip recorded ${formatInr(handover.amountPaise)} handed over by ${vendor.businessName}, received by ${handover.receivedByName}.`,
    )
  })
  return getVendorSettlement(vendorId, actor.userId)
}

export const updateHandover = async (
  vendorId: string,
  handoverId: string,
  input: HandoverChanges,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const current = await lockHandover(tx, vendorId, handoverId)
    assertHandoverEditable(current, actor.userId)
    if (input.handedOverAt) assertReceivedAtNotInFuture(input.handedOverAt, new Date())
    if (input.enquiryId !== undefined) await assertBookingBelongsToVendor(tx, vendorId, input.enquiryId)
    const [updated] = await tx
      .update(vendorCashHandovers)
      .set({
        enquiryId: input.enquiryId !== undefined ? input.enquiryId : current.enquiryId,
        amountPaise: input.amountPaise ?? current.amountPaise,
        method: input.method ?? current.method,
        handedOverAt: input.handedOverAt ?? current.handedOverAt,
        receivedByName: input.receivedByName?.trim() || current.receivedByName,
        reference: input.reference !== undefined ? input.reference?.trim() || null : current.reference,
        note: input.note !== undefined ? input.note?.trim() || null : current.note,
        updatedAt: new Date(),
      })
      .where(eq(vendorCashHandovers.id, current.id))
      .returning()
    const saved = requireRow(updated, 'Failed to update the handover')
    await handoverAudit(
      tx,
      actor,
      'vendor_handover.edited',
      saved,
      { before: { amountPaise: current.amountPaise }, after: { amountPaise: saved.amountPaise } },
      context,
    )
  })
  return getVendorSettlement(vendorId, actor.userId)
}

export const deleteHandover = async (
  vendorId: string,
  handoverId: string,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const current = await lockHandover(tx, vendorId, handoverId)
    assertHandoverEditable(current, actor.userId)
    await tx.delete(vendorCashHandovers).where(eq(vendorCashHandovers.id, current.id))
    await handoverAudit(tx, actor, 'vendor_handover.deleted', current, { amountPaise: current.amountPaise }, context)
  })
  return getVendorSettlement(vendorId, actor.userId)
}

export const voidHandover = async (
  vendorId: string,
  handoverId: string,
  reason: string,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const current = await lockHandover(tx, vendorId, handoverId)
    if (current.status !== 'confirmed') {
      throw new AppError('CONFLICT', 'This handover is already void')
    }
    const [updated] = await tx
      .update(vendorCashHandovers)
      .set({ status: 'void', statusReason: reason.trim(), updatedAt: new Date() })
      .where(eq(vendorCashHandovers.id, current.id))
      .returning()
    const saved = requireRow(updated, 'Failed to void the handover')
    await handoverAudit(tx, actor, 'vendor_handover.voided', saved, { reason: saved.statusReason }, context)
    await notifyHandover(
      tx,
      saved,
      'Cash handover voided',
      `KrikoTrip voided the ${formatInr(saved.amountPaise)} handover: ${saved.statusReason ?? ''}`,
    )
  })
  return getVendorSettlement(vendorId, actor.userId)
}
