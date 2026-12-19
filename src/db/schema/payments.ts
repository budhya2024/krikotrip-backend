import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { idColumn, timestamps } from './_columns'
import { users } from './auth'
import { enquiries } from './enquiries'
import { mediaAssets } from './media'
import { vendors } from './vendors'

export const enquiryPaymentKindEnum = pgEnum('enquiry_payment_kind', ['payment', 'refund'])

export const paymentMethodEnum = pgEnum('payment_method', [
  'cash',
  'upi',
  'bank_transfer',
  'card',
  'cheque',
  'other',
])

export const paymentPartyEnum = pgEnum('payment_party', ['agency', 'vendor'])

export const enquiryPaymentEntryStatusEnum = pgEnum('enquiry_payment_entry_status', [
  'confirmed',
  'pending',
  'rejected',
  'void',
])

export const paymentRecorderRoleEnum = pgEnum('payment_recorder_role', ['admin', 'vendor_member'])

export const paymentDueOnEnum = pgEnum('payment_due_on', ['date', 'trip_start', 'trip_end'])

export const vendorCashHandoverStatusEnum = pgEnum('vendor_cash_handover_status', [
  'confirmed',
  'void',
])

const editableUntilColumn = () =>
  timestamp('editable_until', { withTimezone: true, mode: 'date' }).notNull()

export const enquiryPayments = pgTable(
  'enquiry_payments',
  {
    id: idColumn(),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    receiptNumber: text('receipt_number').notNull(),
    kind: enquiryPaymentKindEnum('kind').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    method: paymentMethodEnum('method').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull(),
    party: paymentPartyEnum('party').notNull(),
    vendorId: uuid('vendor_id').references(() => vendors.id, { onDelete: 'restrict' }),
    handledByName: text('handled_by_name').notNull(),
    reference: text('reference'),
    note: text('note'),
    proofMediaId: uuid('proof_media_id').references(() => mediaAssets.id, {
      onDelete: 'set null',
    }),
    status: enquiryPaymentEntryStatusEnum('status').notNull(),
    statusReason: text('status_reason'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recordedByRole: paymentRecorderRoleEnum('recorded_by_role').notNull(),
    editableUntil: editableUntilColumn(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('enquiry_payments_receipt_number_idx').on(table.receiptNumber),
    index('enquiry_payments_enquiry_id_received_at_idx').on(table.enquiryId, table.receivedAt),
    index('enquiry_payments_status_idx').on(table.status),
    index('enquiry_payments_vendor_id_idx').on(table.vendorId),
    index('enquiry_payments_received_at_idx').on(table.receivedAt),
    check('enquiry_payments_amount_check', sql`${table.amountPaise} > 0`),
    check(
      'enquiry_payments_vendor_party_check',
      sql`(${table.party} = 'vendor') = (${table.vendorId} IS NOT NULL)`,
    ),
    check(
      'enquiry_payments_status_reason_check',
      sql`${table.status} NOT IN ('rejected', 'void') OR ${table.statusReason} IS NOT NULL`,
    ),
    check('enquiry_payments_note_length_check', sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
  ],
)

export const enquiryPaymentPlanItems = pgTable(
  'enquiry_payment_plan_items',
  {
    id: idColumn(),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull(),
    label: text('label').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    dueOn: paymentDueOnEnum('due_on').notNull(),
    dueDate: text('due_date'),
    collector: paymentPartyEnum('collector').notNull(),
    ...timestamps(),
  },
  (table) => [
    index('enquiry_payment_plan_items_enquiry_id_sort_order_idx').on(
      table.enquiryId,
      table.sortOrder,
    ),
    check('enquiry_payment_plan_items_amount_check', sql`${table.amountPaise} > 0`),
    check(
      'enquiry_payment_plan_items_due_date_check',
      sql`(${table.dueOn} = 'date') = (${table.dueDate} IS NOT NULL)`,
    ),
  ],
)

export const vendorCashHandovers = pgTable(
  'vendor_cash_handovers',
  {
    id: idColumn(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'restrict' }),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
    amountPaise: integer('amount_paise').notNull(),
    method: paymentMethodEnum('method').notNull(),
    handedOverAt: timestamp('handed_over_at', { withTimezone: true, mode: 'date' }).notNull(),
    receivedByName: text('received_by_name').notNull(),
    reference: text('reference'),
    note: text('note'),
    status: vendorCashHandoverStatusEnum('status').default('confirmed').notNull(),
    statusReason: text('status_reason'),
    recordedByUserId: uuid('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    editableUntil: editableUntilColumn(),
    ...timestamps(),
  },
  (table) => [
    index('vendor_cash_handovers_vendor_id_handed_over_at_idx').on(
      table.vendorId,
      table.handedOverAt,
    ),
    index('vendor_cash_handovers_enquiry_id_idx').on(table.enquiryId),
    check('vendor_cash_handovers_amount_check', sql`${table.amountPaise} > 0`),
    check(
      'vendor_cash_handovers_status_reason_check',
      sql`${table.status} <> 'void' OR ${table.statusReason} IS NOT NULL`,
    ),
  ],
)

export type EnquiryPaymentKind = (typeof enquiryPaymentKindEnum.enumValues)[number]
export type PaymentMethod = (typeof paymentMethodEnum.enumValues)[number]
export type PaymentParty = (typeof paymentPartyEnum.enumValues)[number]
export type EnquiryPaymentEntryStatus = (typeof enquiryPaymentEntryStatusEnum.enumValues)[number]
export type PaymentRecorderRole = (typeof paymentRecorderRoleEnum.enumValues)[number]
export type PaymentDueOn = (typeof paymentDueOnEnum.enumValues)[number]
export type VendorCashHandoverStatus = (typeof vendorCashHandoverStatusEnum.enumValues)[number]

export type EnquiryPayment = typeof enquiryPayments.$inferSelect
export type InsertEnquiryPayment = typeof enquiryPayments.$inferInsert
export type EnquiryPaymentPlanItem = typeof enquiryPaymentPlanItems.$inferSelect
export type InsertEnquiryPaymentPlanItem = typeof enquiryPaymentPlanItems.$inferInsert
export type VendorCashHandover = typeof vendorCashHandovers.$inferSelect
export type InsertVendorCashHandover = typeof vendorCashHandovers.$inferInsert
