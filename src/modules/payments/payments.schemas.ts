import { z } from 'zod'
import { isValidIsoDate } from '@/modules/enquiries/enquiry.policy'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { paginationQuerySchema } from '@/shared/pagination'
import {
  bookingPaymentStatusSchema,
  paymentDueOnSchema,
  paymentEntryStatusSchema,
  paymentKindSchema,
  paymentMethodSchema,
  paymentPartySchema,
  planItemStatusSchema,
} from './payments.contract'
import { MAX_PLAN_ITEMS } from './payments.policy'

const isoDateSchema = z.string().trim().refine(isValidIsoDate, 'Use a real date in YYYY-MM-DD format')
const instantSchema = z.iso.datetime({ offset: true })
const amountSchema = z.number().int().positive().max(2_000_000_000)
const handledByNameSchema = z.string().trim().min(2).max(120)
const referenceSchema = z.string().trim().max(120)
const noteSchema = z.string().trim().max(500)
const reasonSchema = z.string().trim().min(3).max(500)

export const uuidParamsSchema = z.object({ id: z.uuid() })
export const enquiryParamsSchema = z.object({ enquiryId: z.uuid() })
export const vendorParamsSchema = z.object({ vendorId: z.uuid() })
export const handoverParamsSchema = z.object({ vendorId: z.uuid(), handoverId: z.uuid() })

export const recordPaymentBodySchema = z.object({
  kind: paymentKindSchema.default('payment'),
  amountPaise: amountSchema,
  method: paymentMethodSchema,
  receivedAt: instantSchema,
  party: paymentPartySchema.default('agency'),
  handledByName: handledByNameSchema.nullable().optional(),
  reference: referenceSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
})

export const updatePaymentBodySchema = z
  .object({
    amountPaise: amountSchema.optional(),
    method: paymentMethodSchema.optional(),
    receivedAt: instantSchema.optional(),
    handledByName: handledByNameSchema.optional(),
    reference: referenceSchema.nullable().optional(),
    note: noteSchema.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), 'Change at least one field')

export const vendorCollectionBodySchema = z.object({
  amountPaise: amountSchema,
  method: paymentMethodSchema,
  receivedAt: instantSchema,
  handledByName: handledByNameSchema.nullable().optional(),
  reference: referenceSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
})

export const reasonBodySchema = z.object({ reason: reasonSchema })

export const planItemBodySchema = z.object({
  label: z.string().trim().min(1).max(60),
  amountPaise: amountSchema,
  dueOn: paymentDueOnSchema,
  dueDate: isoDateSchema.nullable().optional(),
  collector: paymentPartySchema,
})

export const paymentPlanBodySchema = z.object({ items: z.array(planItemBodySchema).max(MAX_PLAN_ITEMS) })

export const paymentSettingsBodySchema = z.object({ vendorCollectionAllowed: z.boolean() })

const ledgerFilterShape = {
  kind: paymentKindSchema.optional(),
  method: paymentMethodSchema.optional(),
  party: paymentPartySchema.optional(),
  vendorId: z.uuid().optional(),
  status: paymentEntryStatusSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(200).optional(),
}

export const ledgerFilterSchema = z.object(ledgerFilterShape)
export const ledgerQuerySchema = paginationQuerySchema.extend(ledgerFilterShape)

export const receivablesQuerySchema = paginationQuerySchema.extend({
  overdue: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(200).optional(),
})

export const handoverBodySchema = z.object({
  enquiryId: z.uuid().nullable().optional(),
  amountPaise: amountSchema,
  method: paymentMethodSchema,
  handedOverAt: instantSchema,
  receivedByName: handledByNameSchema,
  reference: referenceSchema.nullable().optional(),
  note: noteSchema.nullable().optional(),
})

export const updateHandoverBodySchema = z
  .object({
    enquiryId: z.uuid().nullable().optional(),
    amountPaise: amountSchema.optional(),
    method: paymentMethodSchema.optional(),
    handedOverAt: instantSchema.optional(),
    receivedByName: handledByNameSchema.optional(),
    reference: referenceSchema.nullable().optional(),
    note: noteSchema.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), 'Change at least one field')

export const paymentEntrySchema = z.object({
  id: z.uuid(),
  enquiryId: z.uuid(),
  receiptNumber: z.string(),
  kind: paymentKindSchema,
  amountPaise: z.number().int(),
  method: paymentMethodSchema,
  receivedAt: z.string(),
  party: paymentPartySchema,
  vendorId: z.uuid().nullable(),
  vendorName: z.string().nullable(),
  handledByName: z.string(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  status: paymentEntryStatusSchema,
  statusReason: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  recordedByName: z.string().nullable(),
  recordedByRole: z.enum(['admin', 'vendor_member']),
  createdAt: z.string(),
  editableUntil: z.string(),
  canEdit: z.boolean(),
})

export const paymentSummarySchema = z.object({
  finalPricePaise: z.number().int().nullable(),
  receivedPaise: z.number().int(),
  paymentsPaise: z.number().int(),
  refundsPaise: z.number().int(),
  pendingPaise: z.number().int(),
  balancePaise: z.number().int().nullable(),
  paymentStatus: bookingPaymentStatusSchema,
  planOutOfBalance: z.boolean(),
})

export const planItemSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  amountPaise: z.number().int(),
  dueOn: paymentDueOnSchema,
  dueDate: z.string().nullable(),
  collector: paymentPartySchema,
  paidPaise: z.number().int(),
  status: planItemStatusSchema,
})

export const enquiryPaymentsSchema = z.object({
  enquiryId: z.uuid(),
  reference: z.string(),
  enquiryStatus: z.string(),
  summary: paymentSummarySchema,
  plan: z.array(planItemSchema),
  entries: z.array(paymentEntrySchema),
  vendorCollectionAllowed: z.boolean(),
  assignedVendor: z.object({ id: z.uuid(), businessName: z.string() }).nullable(),
})

export const handoverSchema = z.object({
  id: z.uuid(),
  vendorId: z.uuid(),
  enquiryId: z.uuid().nullable(),
  enquiryReference: z.string().nullable(),
  amountPaise: z.number().int(),
  method: paymentMethodSchema,
  handedOverAt: z.string(),
  receivedByName: z.string(),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(['confirmed', 'void']),
  statusReason: z.string().nullable(),
  createdAt: z.string(),
  editableUntil: z.string(),
  canEdit: z.boolean(),
})

export const settlementSchema = z.object({
  summary: z.object({
    completedSharePaise: z.number().int(),
    upcomingSharePaise: z.number().int(),
    payoutsPaidPaise: z.number().int(),
    collectedPaise: z.number().int(),
    refundedByVendorPaise: z.number().int(),
    handedOverPaise: z.number().int(),
    cashHeldPaise: z.number().int(),
    owedToVendorPaise: z.number().int(),
  }),
  bookings: z.array(
    z.object({
      enquiryId: z.uuid(),
      reference: z.string(),
      customerName: z.string(),
      status: z.string(),
      travelDate: z.string().nullable(),
      sharePaise: z.number().int(),
      collectedPaise: z.number().int(),
      handedOverPaise: z.number().int(),
      cashKeptPaise: z.number().int(),
      payoutsPaidPaise: z.number().int(),
      suggestedPayoutPaise: z.number().int(),
    }),
  ),
  handovers: z.array(handoverSchema),
})

export const vendorBookingPaymentsSchema = z.object({
  collectionAllowed: z.boolean(),
  balanceDuePaise: z.number().int().nullable(),
  toCollect: z.array(planItemSchema.omit({ collector: true })),
  entries: z.array(paymentEntrySchema),
})

const pageMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
})

const ledgerListSchema = z.object({
  data: z.array(paymentEntrySchema.extend({ enquiryReference: z.string(), customerName: z.string() })),
  meta: pageMetaSchema.extend({
    summary: z.object({ receivedPaise: z.number().int(), refundedPaise: z.number().int(), pendingPaise: z.number().int() }),
  }),
})

const receivablesListSchema = z.object({
  data: z.array(
    z.object({
      enquiryId: z.uuid(),
      reference: z.string(),
      customerName: z.string(),
      phoneCountryCode: z.string(),
      phone: z.string(),
      status: z.string(),
      travelDate: z.string().nullable(),
      returnDate: z.string().nullable(),
      vendorName: z.string().nullable(),
      finalPricePaise: z.number().int().nullable(),
      receivedPaise: z.number().int(),
      balancePaise: z.number().int().nullable(),
      paymentStatus: bookingPaymentStatusSchema,
      hasPlan: z.boolean(),
      nextDue: z
        .object({
          label: z.string(),
          amountPaise: z.number().int(),
          dueOn: paymentDueOnSchema,
          dueDate: z.string().nullable(),
          collector: paymentPartySchema,
          status: planItemStatusSchema,
        })
        .nullable(),
      overdue: z.boolean(),
      overduePaise: z.number().int(),
    }),
  ),
  meta: pageMetaSchema.extend({
    summary: z.object({ outstandingPaise: z.number().int(), overduePaise: z.number().int() }),
  }),
})

const dataOf = <T extends z.ZodType>(schema: T) => z.object({ data: schema })

const errors = {
  400: { description: 'Not allowed by the payment rules', schema: errorEnvelopeSchema },
  401: { description: 'Not signed in', schema: errorEnvelopeSchema },
  403: { description: 'Not allowed for this user', schema: errorEnvelopeSchema },
  404: { description: 'Not found', schema: errorEnvelopeSchema },
  409: { description: 'Locked or in the wrong state', schema: errorEnvelopeSchema },
}

const adminRoute = { tags: ['Admin Payments'], security: [{ bearerAuth: [] }] }
const vendorRoute = { tags: ['Vendor Portal'], security: [{ bearerAuth: [] }] }

registerRoute({
  ...adminRoute,
  method: 'get',
  path: '/admin/enquiries/{enquiryId}/payments',
  summary: 'Payment summary, optional plan and ledger of one booking',
  request: { params: enquiryParamsSchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'post',
  path: '/admin/enquiries/{enquiryId}/payments',
  summary: 'Record a payment or refund (confirmed immediately, editable for 10 minutes)',
  request: { params: enquiryParamsSchema, body: recordPaymentBodySchema },
  responses: { 201: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'put',
  path: '/admin/enquiries/{enquiryId}/payment-plan',
  summary: 'Replace the optional payment plan; an empty list removes it',
  request: { params: enquiryParamsSchema, body: paymentPlanBodySchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'patch',
  path: '/admin/enquiries/{enquiryId}/payment-settings',
  summary: 'Allow or stop vendor collection on a booking',
  request: { params: enquiryParamsSchema, body: paymentSettingsBodySchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'get',
  path: '/admin/payments',
  summary: 'Ledger of payments and refunds across all bookings',
  request: { query: ledgerQuerySchema },
  responses: { 200: { description: 'Ledger', schema: ledgerListSchema }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'get',
  path: '/admin/payments/export.csv',
  summary: 'Ledger as CSV',
  request: { query: ledgerFilterSchema },
  responses: { 200: { description: 'CSV file' }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'get',
  path: '/admin/payments/receivables',
  summary: 'Bookings with a balance due, sorted by travel date',
  request: { query: receivablesQuerySchema },
  responses: { 200: { description: 'Receivables', schema: receivablesListSchema }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'patch',
  path: '/admin/payments/{id}',
  summary: 'Edit your own entry within 10 minutes of recording it',
  request: { params: uuidParamsSchema, body: updatePaymentBodySchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'delete',
  path: '/admin/payments/{id}',
  summary: 'Delete your own entry within 10 minutes of recording it',
  request: { params: uuidParamsSchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
})

for (const action of ['confirm', 'reject', 'void'] as const) {
  registerRoute({
    ...adminRoute,
    method: 'post',
    path: `/admin/payments/{id}/${action}`,
    summary:
      action === 'confirm'
        ? 'Confirm a collection recorded by a vendor'
        : action === 'reject'
          ? 'Reject a collection recorded by a vendor'
          : 'Void a confirmed entry with a reason',
    request: action === 'confirm' ? { params: uuidParamsSchema } : { params: uuidParamsSchema, body: reasonBodySchema },
    responses: { 200: { description: 'Booking payments', schema: dataOf(enquiryPaymentsSchema) }, ...errors },
  })
}

registerRoute({
  ...adminRoute,
  method: 'get',
  path: '/admin/vendors/{vendorId}/settlement',
  summary: 'Cash held by the vendor, amount owed and handovers',
  request: { params: vendorParamsSchema },
  responses: { 200: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'post',
  path: '/admin/vendors/{vendorId}/handovers',
  summary: 'Record cash handed from the vendor to the agency',
  request: { params: vendorParamsSchema, body: handoverBodySchema },
  responses: { 201: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'patch',
  path: '/admin/vendors/{vendorId}/handovers/{handoverId}',
  summary: 'Edit your own handover within 10 minutes',
  request: { params: handoverParamsSchema, body: updateHandoverBodySchema },
  responses: { 200: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'delete',
  path: '/admin/vendors/{vendorId}/handovers/{handoverId}',
  summary: 'Delete your own handover within 10 minutes',
  request: { params: handoverParamsSchema },
  responses: { 200: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})

registerRoute({
  ...adminRoute,
  method: 'post',
  path: '/admin/vendors/{vendorId}/handovers/{handoverId}/void',
  summary: 'Void a handover with a reason',
  request: { params: handoverParamsSchema, body: reasonBodySchema },
  responses: { 200: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})

registerRoute({
  ...vendorRoute,
  method: 'get',
  path: '/vendor/bookings/{id}/payments',
  summary: 'What to collect on this booking and your own collections',
  request: { params: uuidParamsSchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(vendorBookingPaymentsSchema) }, ...errors },
})

registerRoute({
  ...vendorRoute,
  method: 'post',
  path: '/vendor/bookings/{id}/payments',
  summary: 'Record a collection; it awaits KrikoTrip confirmation (vendor_admin, vendor_manager)',
  request: { params: uuidParamsSchema, body: vendorCollectionBodySchema },
  responses: { 201: { description: 'Booking payments', schema: dataOf(vendorBookingPaymentsSchema) }, ...errors },
})

registerRoute({
  ...vendorRoute,
  method: 'patch',
  path: '/vendor/payments/{id}',
  summary: 'Edit your own collection within 10 minutes',
  request: { params: uuidParamsSchema, body: updatePaymentBodySchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(vendorBookingPaymentsSchema) }, ...errors },
})

registerRoute({
  ...vendorRoute,
  method: 'delete',
  path: '/vendor/payments/{id}',
  summary: 'Delete your own collection within 10 minutes',
  request: { params: uuidParamsSchema },
  responses: { 200: { description: 'Booking payments', schema: dataOf(vendorBookingPaymentsSchema) }, ...errors },
})

registerRoute({
  ...vendorRoute,
  method: 'get',
  path: '/vendor/settlement',
  summary: 'Your share, cash you hold, handovers and the net balance',
  responses: { 200: { description: 'Settlement', schema: dataOf(settlementSchema) }, ...errors },
})
