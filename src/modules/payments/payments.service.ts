import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  enquiries,
  enquiryPaymentPlanItems,
  enquiryPayments,
  tourPackages,
  vendors,
  type EnquiryPaymentEntryStatus,
  type EnquiryPaymentKind,
  type PaymentDueOn,
  type PaymentMethod,
  type PaymentParty,
} from '@/db/schema'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { businessDateOf, resolveReturnDate } from '@/modules/vendor-portal/vendor-portal.policy'
import { AppError } from '@/shared/errors'
import { formatInr } from '@/shared/money'
import { buildPageMeta, toOffset, type PaginationQuery } from '@/shared/pagination'
import { requireRow } from '@/shared/rows'
import {
  deleteLedgerEntry,
  insertLedgerEntry,
  queueCustomerReceipt,
  refreshQueuedReceipt,
  updateLedgerEntry,
  writeLedgerAudit,
  paymentMethodLabels,
  receivedByLabel,
  type EntryChanges,
  type EntryInput,
  type LedgerAuditContext,
  type Recorder,
} from './ledger.service'
import { toPaymentEntry, toPaymentSummary, toPlanView, tripTimelineOf } from './payments.mappers'
import {
  allocatePlan,
  assertPaymentAllowed,
  assertValidPlan,
  assertVoidKeepsLedgerValid,
  balanceDuePaise,
  computeLedgerTotals,
  nextDueItem,
  type PlanItemFacts,
} from './payments.policy'
import {
  loadEnquiryLedger,
  loadEnquiryTotals,
  loadEnquiryWithNights,
  loadPlanItems,
  loadPlanItemsFor,
  lockEnquiryRow,
  lockLedgerEntry,
  refreshPaymentCache,
  selectLedgerRows,
} from './payments.repository'

export interface AdminActor {
  userId: string
  name: string
}

const adminRecorder = (actor: AdminActor): Recorder => ({ userId: actor.userId, role: 'admin', name: actor.name })

export const getEnquiryPayments = async (enquiryId: string, viewerUserId: string) => {
  const { enquiry, packageNights } = await loadEnquiryWithNights(db, enquiryId)
  const [ledger, plan] = await Promise.all([loadEnquiryLedger(db, enquiryId), loadPlanItems(db, enquiryId)])
  const totals = computeLedgerTotals(ledger.map((row) => row.entry))
  const now = new Date()
  const [vendor] = enquiry.assignedVendorId
    ? await db
        .select({ id: vendors.id, businessName: vendors.businessName })
        .from(vendors)
        .where(eq(vendors.id, enquiry.assignedVendorId))
        .limit(1)
    : []
  return {
    enquiryId,
    reference: enquiry.reference,
    enquiryStatus: enquiry.status,
    summary: toPaymentSummary(enquiry.finalPricePaise, totals, plan),
    plan: toPlanView(plan, totals.receivedPaise, tripTimelineOf(enquiry, packageNights, businessDateOf(now))),
    entries: ledger.map((row) => toPaymentEntry(row, viewerUserId, now)),
    vendorCollectionAllowed: enquiry.vendorCollectionAllowed,
    assignedVendor:
      vendor && enquiry.vendorLeadStatus === 'accepted' ? { id: vendor.id, businessName: vendor.businessName } : null,
  }
}

const vendorNameOf = async (vendorId: string | null) => {
  if (!vendorId) return null
  const [row] = await db.select({ name: vendors.businessName }).from(vendors).where(eq(vendors.id, vendorId)).limit(1)
  return row?.name ?? null
}

const notifyVendorAboutEntry = async (
  tx: Parameters<typeof notifyVendor>[0],
  vendorId: string | null,
  enquiryId: string,
  title: string,
  message: string,
) => {
  if (!vendorId) return
  await notifyVendor(tx, { vendorId, category: 'payment', title, message, entityType: 'enquiry', entityId: enquiryId })
}

export const recordAdminEntry = async (
  enquiryId: string,
  input: EntryInput,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const enquiry = await lockEnquiryRow(tx, enquiryId)
    const vendorName = input.party === 'vendor' ? await vendorNameOf(enquiry.assignedVendorId) : null
    const entry = await insertLedgerEntry(
      tx,
      enquiry,
      input,
      adminRecorder(actor),
      'confirmed',
      vendorName ?? actor.name,
      context,
    )
    await queueCustomerReceipt(tx, enquiry, entry, vendorName, entry.editableUntil)
    if (entry.party === 'vendor') {
      await notifyVendorAboutEntry(
        tx,
        entry.vendorId,
        enquiry.id,
        input.kind === 'refund' ? 'Refund recorded' : 'Collection recorded',
        `KrikoTrip recorded ${formatInr(entry.amountPaise)} ${input.kind === 'refund' ? 'refunded by' : 'collected by'} you on booking ${enquiry.reference}.`,
      )
    }
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export const updateAdminEntry = async (
  entryId: string,
  changes: EntryChanges,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockLedgerEntry(tx, entryId)
    const enquiry = await lockEnquiryRow(tx, current.enquiryId)
    const saved = await updateLedgerEntry(tx, enquiry, current, changes, adminRecorder(actor), context)
    await refreshQueuedReceipt(tx, enquiry, saved, await vendorNameOf(saved.vendorId))
    return enquiry.id
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export const deleteAdminEntry = async (entryId: string, actor: AdminActor, context?: LedgerAuditContext) => {
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockLedgerEntry(tx, entryId)
    const enquiry = await lockEnquiryRow(tx, current.enquiryId)
    await deleteLedgerEntry(tx, enquiry, current, adminRecorder(actor), context)
    return enquiry.id
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

const reviewPendingEntry = async (
  entryId: string,
  decision: 'confirmed' | 'rejected',
  reason: string | null,
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockLedgerEntry(tx, entryId)
    const enquiry = await lockEnquiryRow(tx, current.enquiryId)
    if (current.status !== 'pending') {
      throw new AppError('CONFLICT', 'Only entries awaiting confirmation can be confirmed or rejected')
    }
    if (decision === 'confirmed') {
      const totals = await loadEnquiryTotals(tx, enquiry.id)
      assertPaymentAllowed({
        enquiryStatus: enquiry.status,
        finalPricePaise: enquiry.finalPricePaise,
        totals,
        amountPaise: current.amountPaise,
        replacedAmountPaise: current.amountPaise,
      })
    }
    const now = new Date()
    const [updated] = await tx
      .update(enquiryPayments)
      .set({ status: decision, statusReason: reason, reviewedByUserId: actor.userId, reviewedAt: now, updatedAt: now })
      .where(eq(enquiryPayments.id, current.id))
      .returning()
    const saved = requireRow(updated, 'Failed to review the payment')
    await refreshPaymentCache(tx, enquiry.id, enquiry.finalPricePaise)
    await writeLedgerAudit(
      tx,
      adminRecorder(actor),
      decision === 'confirmed' ? 'payment.confirmed' : 'payment.rejected',
      saved,
      { receiptNumber: saved.receiptNumber, amountPaise: saved.amountPaise, reason },
      context,
    )
    const vendorName = await vendorNameOf(saved.vendorId)
    if (decision === 'confirmed') {
      await queueCustomerReceipt(tx, enquiry, saved, vendorName, undefined)
    }
    await notifyVendorAboutEntry(
      tx,
      saved.vendorId,
      enquiry.id,
      decision === 'confirmed' ? 'Collection confirmed' : 'Collection rejected',
      decision === 'confirmed'
        ? `KrikoTrip confirmed your ${formatInr(saved.amountPaise)} collection on booking ${enquiry.reference}.`
        : `KrikoTrip rejected your ${formatInr(saved.amountPaise)} collection on booking ${enquiry.reference}: ${reason ?? ''}`,
    )
    return enquiry.id
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export const confirmVendorEntry = (entryId: string, actor: AdminActor, context?: LedgerAuditContext) =>
  reviewPendingEntry(entryId, 'confirmed', null, actor, context)

export const rejectVendorEntry = (entryId: string, reason: string, actor: AdminActor, context?: LedgerAuditContext) =>
  reviewPendingEntry(entryId, 'rejected', reason.trim(), actor, context)

export const voidEntry = async (entryId: string, reason: string, actor: AdminActor, context?: LedgerAuditContext) => {
  const enquiryId = await db.transaction(async (tx) => {
    const current = await lockLedgerEntry(tx, entryId)
    const enquiry = await lockEnquiryRow(tx, current.enquiryId)
    if (current.status !== 'confirmed') {
      throw new AppError('CONFLICT', 'Only confirmed entries can be voided')
    }
    assertVoidKeepsLedgerValid(await loadEnquiryTotals(tx, enquiry.id), current)
    const now = new Date()
    const [updated] = await tx
      .update(enquiryPayments)
      .set({
        status: 'void',
        statusReason: reason.trim(),
        reviewedByUserId: actor.userId,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(enquiryPayments.id, current.id))
      .returning()
    const saved = requireRow(updated, 'Failed to void the payment')
    await refreshPaymentCache(tx, enquiry.id, enquiry.finalPricePaise)
    await writeLedgerAudit(
      tx,
      adminRecorder(actor),
      'payment.voided',
      saved,
      { receiptNumber: saved.receiptNumber, amountPaise: saved.amountPaise, reason: saved.statusReason },
      context,
    )
    await notifyVendorAboutEntry(
      tx,
      saved.vendorId,
      enquiry.id,
      'Collection voided',
      `KrikoTrip voided the ${formatInr(saved.amountPaise)} entry ${saved.receiptNumber} on booking ${enquiry.reference}: ${saved.statusReason ?? ''}`,
    )
    return enquiry.id
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export interface PlanItemInput {
  label: string
  amountPaise: number
  dueOn: PaymentDueOn
  dueDate?: string | null | undefined
  collector: PaymentParty
}

export const replacePaymentPlan = async (
  enquiryId: string,
  items: readonly PlanItemInput[],
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const enquiry = await lockEnquiryRow(tx, enquiryId)
    const facts: PlanItemFacts[] = items.map((item) => ({
      label: item.label.trim(),
      amountPaise: item.amountPaise,
      dueOn: item.dueOn,
      dueDate: item.dueDate ?? null,
      collector: item.collector,
    }))
    assertValidPlan({
      items: facts,
      finalPricePaise: enquiry.finalPricePaise,
      vendorCollectionAllowed: enquiry.vendorCollectionAllowed,
    })
    await tx.delete(enquiryPaymentPlanItems).where(eq(enquiryPaymentPlanItems.enquiryId, enquiryId))
    if (facts.length > 0) {
      await tx
        .insert(enquiryPaymentPlanItems)
        .values(facts.map((item, index) => ({ ...item, enquiryId, sortOrder: index + 1 })))
    }
    await writeLedgerAudit(
      tx,
      adminRecorder(actor),
      'payment_plan.replaced',
      { id: enquiryId, enquiryId },
      { items: facts },
      context,
    )
    if (enquiry.assignedVendorId && enquiry.vendorLeadStatus === 'accepted' && facts.some((item) => item.collector === 'vendor')) {
      await notifyVendorAboutEntry(
        tx,
        enquiry.assignedVendorId,
        enquiry.id,
        'Payments to collect',
        `KrikoTrip updated the payments you should collect on booking ${enquiry.reference}.`,
      )
    }
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export const updatePaymentSettings = async (
  enquiryId: string,
  input: { vendorCollectionAllowed: boolean },
  actor: AdminActor,
  context?: LedgerAuditContext,
) => {
  await db.transaction(async (tx) => {
    const enquiry = await lockEnquiryRow(tx, enquiryId)
    if (input.vendorCollectionAllowed && (!enquiry.assignedVendorId || enquiry.vendorLeadStatus !== 'accepted')) {
      throw new AppError('BAD_REQUEST', 'Assign a vendor who has accepted this booking before allowing vendor collection')
    }
    if (!input.vendorCollectionAllowed) {
      const vendorParts = await tx
        .select({ id: enquiryPaymentPlanItems.id })
        .from(enquiryPaymentPlanItems)
        .where(and(eq(enquiryPaymentPlanItems.enquiryId, enquiryId), eq(enquiryPaymentPlanItems.collector, 'vendor')))
        .limit(1)
      if (vendorParts.length > 0) {
        throw new AppError('BAD_REQUEST', 'Move the vendor parts of the payment plan to the agency first')
      }
    }
    await tx
      .update(enquiries)
      .set({ vendorCollectionAllowed: input.vendorCollectionAllowed, updatedAt: new Date() })
      .where(eq(enquiries.id, enquiryId))
    await writeLedgerAudit(
      tx,
      adminRecorder(actor),
      'payment_settings.updated',
      { id: enquiryId, enquiryId },
      { vendorCollectionAllowed: input.vendorCollectionAllowed },
      context,
    )
    if (enquiry.assignedVendorId && enquiry.vendorLeadStatus === 'accepted') {
      await notifyVendorAboutEntry(
        tx,
        enquiry.assignedVendorId,
        enquiry.id,
        input.vendorCollectionAllowed ? 'You can collect payments' : 'Payment collection turned off',
        input.vendorCollectionAllowed
          ? `KrikoTrip allowed you to collect customer payments on booking ${enquiry.reference}.`
          : `KrikoTrip turned off payment collection by you on booking ${enquiry.reference}.`,
      )
    }
  })
  return getEnquiryPayments(enquiryId, actor.userId)
}

export interface LedgerQuery extends PaginationQuery {
  kind?: EnquiryPaymentKind | undefined
  method?: PaymentMethod | undefined
  party?: PaymentParty | undefined
  vendorId?: string | undefined
  status?: EnquiryPaymentEntryStatus | undefined
  from?: string | undefined
  to?: string | undefined
  q?: string | undefined
}

const istStart = (isoDate: string) => new Date(`${isoDate}T00:00:00+05:30`)
const istEnd = (isoDate: string) => new Date(`${isoDate}T23:59:59.999+05:30`)

const ledgerConditions = (query: Omit<LedgerQuery, 'page' | 'limit'>): SQL | undefined => {
  const term = query.q?.trim()
  return and(
    query.kind ? eq(enquiryPayments.kind, query.kind) : undefined,
    query.method ? eq(enquiryPayments.method, query.method) : undefined,
    query.party ? eq(enquiryPayments.party, query.party) : undefined,
    query.vendorId ? eq(enquiryPayments.vendorId, query.vendorId) : undefined,
    query.status ? eq(enquiryPayments.status, query.status) : undefined,
    query.from ? gte(enquiryPayments.receivedAt, istStart(query.from)) : undefined,
    query.to ? lte(enquiryPayments.receivedAt, istEnd(query.to)) : undefined,
    term
      ? or(
          ilike(enquiryPayments.receiptNumber, `%${term}%`),
          ilike(enquiryPayments.reference, `%${term}%`),
          ilike(enquiryPayments.handledByName, `%${term}%`),
          ilike(enquiries.reference, `%${term}%`),
          ilike(enquiries.customerName, `%${term}%`),
        )
      : undefined,
  )
}

const ledgerListQuery = () =>
  db
    .select({
      entry: enquiryPayments,
      vendorName: vendors.businessName,
      recordedByName: sql<string | null>`(select coalesce(nullif(u.name, ''), u.email) from users u where u.id = ${enquiryPayments.recordedByUserId})`,
      enquiryReference: enquiries.reference,
      customerName: enquiries.customerName,
    })
    .from(enquiryPayments)
    .innerJoin(enquiries, eq(enquiries.id, enquiryPayments.enquiryId))
    .leftJoin(vendors, eq(vendors.id, enquiryPayments.vendorId))
    .$dynamic()

export const listLedger = async (query: LedgerQuery, viewerUserId: string) => {
  const where = and(isNull(enquiries.deletedAt), ledgerConditions(query))
  const [rows, [summary]] = await Promise.all([
    ledgerListQuery()
      .where(where)
      .orderBy(desc(enquiryPayments.receivedAt), desc(enquiryPayments.createdAt))
      .limit(query.limit)
      .offset(toOffset(query)),
    db
      .select({
        total: sql<number>`count(*)::int`,
        receivedPaise: sql<number>`coalesce(sum(${enquiryPayments.amountPaise}) filter (where ${enquiryPayments.status} = 'confirmed' and ${enquiryPayments.kind} = 'payment'), 0)::bigint`,
        refundedPaise: sql<number>`coalesce(sum(${enquiryPayments.amountPaise}) filter (where ${enquiryPayments.status} = 'confirmed' and ${enquiryPayments.kind} = 'refund'), 0)::bigint`,
        pendingPaise: sql<number>`coalesce(sum(${enquiryPayments.amountPaise}) filter (where ${enquiryPayments.status} = 'pending'), 0)::bigint`,
      })
      .from(enquiryPayments)
      .innerJoin(enquiries, eq(enquiries.id, enquiryPayments.enquiryId))
      .where(where),
  ])
  const now = new Date()
  return {
    data: rows.map((row) => ({
      ...toPaymentEntry(row, viewerUserId, now),
      enquiryReference: row.enquiryReference,
      customerName: row.customerName,
    })),
    meta: {
      ...buildPageMeta(query, Number(summary?.total ?? 0)),
      summary: {
        receivedPaise: Number(summary?.receivedPaise ?? 0),
        refundedPaise: Number(summary?.refundedPaise ?? 0),
        pendingPaise: Number(summary?.pendingPaise ?? 0),
      },
    },
  }
}

const csvCell = (value: string | number | null) => {
  const text = value === null ? '' : String(value)
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

export const exportLedgerCsv = async (query: Omit<LedgerQuery, 'page' | 'limit'>) => {
  const rows = await ledgerListQuery()
    .where(and(isNull(enquiries.deletedAt), ledgerConditions(query)))
    .orderBy(desc(enquiryPayments.receivedAt))
    .limit(5000)
  const header = [
    'Receipt',
    'Booking',
    'Customer',
    'Type',
    'Amount (INR)',
    'Method',
    'Received at',
    'Collected by',
    'Handled by',
    'Reference',
    'Status',
    'Status reason',
    'Recorded by',
    'Note',
  ]
  const lines = rows.map(({ entry, vendorName, recordedByName, enquiryReference, customerName }) =>
    [
      entry.receiptNumber,
      enquiryReference,
      customerName,
      entry.kind,
      (entry.amountPaise / 100).toFixed(2),
      paymentMethodLabels[entry.method],
      entry.receivedAt.toISOString(),
      entry.party === 'agency' ? 'KrikoTrip' : vendorName,
      entry.handledByName,
      entry.reference,
      entry.status,
      entry.statusReason,
      recordedByName,
      entry.note,
    ]
      .map(csvCell)
      .join(','),
  )
  return [header.join(','), ...lines].join('\n')
}

export interface ReceivablesQuery extends PaginationQuery {
  overdue?: boolean | undefined
  q?: string | undefined
}

export const listReceivables = async (query: ReceivablesQuery) => {
  const term = query.q?.trim()
  const rows = await db
    .select({ enquiry: enquiries, packageNights: tourPackages.nights, vendorName: vendors.businessName })
    .from(enquiries)
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .leftJoin(vendors, eq(vendors.id, enquiries.assignedVendorId))
    .where(
      and(
        isNull(enquiries.deletedAt),
        inArray(enquiries.status, ['pending', 'in_progress', 'confirmed', 'completed']),
        sql`${enquiries.finalPricePaise} is not null and ${enquiries.amountPaidPaise} < ${enquiries.finalPricePaise}`,
        term
          ? or(ilike(enquiries.reference, `%${term}%`), ilike(enquiries.customerName, `%${term}%`), ilike(enquiries.phone, `%${term}%`))
          : undefined,
      ),
    )
    .orderBy(sql`${enquiries.travelDate} asc nulls last`, asc(enquiries.createdAt))
    .limit(1000)
  const plans = await loadPlanItemsFor(rows.map((row) => row.enquiry.id))
  const today = businessDateOf(new Date())
  const items = rows.map(({ enquiry, packageNights, vendorName }) => {
    const plan = plans.get(enquiry.id) ?? []
    const allocated = allocatePlan(plan, enquiry.amountPaidPaise, tripTimelineOf(enquiry, packageNights, today))
    const next = nextDueItem(allocated)
    const overdueParts = allocated.filter((entry) => entry.status === 'overdue')
    return {
      enquiryId: enquiry.id,
      reference: enquiry.reference,
      customerName: enquiry.customerName,
      phoneCountryCode: enquiry.phoneCountryCode,
      phone: enquiry.phone,
      status: enquiry.status,
      travelDate: enquiry.travelDate,
      returnDate: resolveReturnDate({ returnDate: enquiry.returnDate, travelDate: enquiry.travelDate, packageNights }),
      vendorName: enquiry.vendorLeadStatus === 'accepted' ? vendorName : null,
      finalPricePaise: enquiry.finalPricePaise,
      receivedPaise: enquiry.amountPaidPaise,
      balancePaise: balanceDuePaise(enquiry.finalPricePaise, enquiry.amountPaidPaise),
      paymentStatus: enquiry.paymentStatus,
      hasPlan: plan.length > 0,
      nextDue: next
        ? {
            label: next.item.label,
            amountPaise: next.item.amountPaise - next.paidPaise,
            dueOn: next.item.dueOn,
            dueDate: next.item.dueDate,
            collector: next.item.collector,
            status: next.status,
          }
        : null,
      overdue: overdueParts.length > 0,
      overduePaise: overdueParts.reduce((total, entry) => total + entry.item.amountPaise - entry.paidPaise, 0),
    }
  })
  const filtered = query.overdue ? items.filter((item) => item.overdue) : items
  const start = toOffset(query)
  return {
    data: filtered.slice(start, start + query.limit),
    meta: {
      ...buildPageMeta(query, filtered.length),
      summary: {
        outstandingPaise: filtered.reduce((total, item) => total + (item.balancePaise ?? 0), 0),
        overduePaise: filtered.reduce((total, item) => total + item.overduePaise, 0),
      },
    },
  }
}

export const getCustomerPayments = async (enquiryId: string) => {
  const { enquiry, packageNights } = await loadEnquiryWithNights(db, enquiryId)
  const [ledger, plan] = await Promise.all([
    selectLedgerRows(db)
      .where(and(eq(enquiryPayments.enquiryId, enquiryId), eq(enquiryPayments.status, 'confirmed')))
      .orderBy(asc(enquiryPayments.receivedAt)),
    loadPlanItems(db, enquiryId),
  ])
  const totals = computeLedgerTotals(ledger.map((row) => row.entry))
  return {
    finalPricePaise: enquiry.finalPricePaise,
    receivedPaise: totals.receivedPaise,
    balancePaise: balanceDuePaise(enquiry.finalPricePaise, totals.receivedPaise),
    paymentStatus: enquiry.paymentStatus,
    plan: toPlanView(plan, totals.receivedPaise, tripTimelineOf(enquiry, packageNights, businessDateOf(new Date()))).map(
      ({ label, amountPaise, dueOn, dueDate, status, paidPaise }) => ({ label, amountPaise, paidPaise, dueOn, dueDate, status }),
    ),
    receipts: ledger.map(({ entry, vendorName }) => ({
      receiptNumber: entry.receiptNumber,
      kind: entry.kind,
      amountPaise: entry.amountPaise,
      method: entry.method,
      receivedAt: entry.receivedAt.toISOString(),
      receivedBy: receivedByLabel(entry, vendorName),
    })),
  }
}
