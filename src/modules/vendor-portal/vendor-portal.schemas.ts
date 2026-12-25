import { z } from 'zod'
import {
  enquiryDurationPreferenceSchema,
  enquiryItineraryStyleSchema,
  enquiryNoteBodySchema,
  enquiryPaymentStatusSchema,
  enquiryTravelModeSchema,
} from '@/modules/enquiries/enquiries.schemas'
import { isValidIsoDate } from '@/modules/enquiries/enquiry.policy'
import {
  gstNumberSchema,
  maxActiveBookingsSchema,
  vendorMemberStatusSchema,
  vendorPayoutStatusSchema,
  vendorPortalRoleSchema,
  vendorStatusSchema,
} from '@/modules/vendors/vendors.schemas'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { paginationQuerySchema } from '@/shared/pagination'
import { LEAD_CANCEL_REASON_MAX_LENGTH, LEAD_CANCEL_REASON_MIN_LENGTH } from './lead-offer.policy'
import { leadResponseNoteIssue } from './vendor-portal.policy'

const isoDateSchema = z.string().trim().refine(isValidIsoDate, 'Use a real date in YYYY-MM-DD format')
const searchSchema = z.string().trim().max(200).optional()

export const portalLeadStatusSchema = z.enum([
  'new',
  'accepted',
  'converted',
  'rejected',
  'taken',
  'closed',
  'cancelled',
  'reassigned',
])
export const portalTourStatusSchema = z.enum(['upcoming', 'ongoing', 'completed', 'cancelled'])
export const portalAvailabilitySchema = z.enum(['available', 'near_capacity', 'unavailable'])
export const availabilitySettingSchema = z.enum(['available', 'unavailable'])
export const dashboardPeriodSchema = z.enum(['today', 'week', 'month', 'year', 'all'])

export const idParamsSchema = z.object({ id: z.string().uuid() })

export const vendorProfileSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  businessName: z.string(),
  contactPerson: z.string(),
  email: z.string(),
  phone: z.string(),
  location: z.string(),
  territories: z.array(z.object({ id: z.string().uuid(), name: z.string(), slug: z.string() })),
  assignedLeads: z.number().int(),
  activeBookings: z.number().int(),
  maxActiveBookings: z.number().int().nullable(),
  completedTours: z.number().int(),
  ratingAvg: z.number(),
  averageResponseMinutes: z.number().int().nullable(),
  status: vendorStatusSchema,
  availability: portalAvailabilitySchema,
  availabilitySetting: availabilitySettingSchema,
  gstNumber: z.string().nullable(),
  commissionPercent: z.number(),
  joinedAt: z.string(),
})

export const vendorSessionSchema = z.object({
  member: z.object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string(),
    role: vendorPortalRoleSchema,
    status: vendorMemberStatusSchema,
  }),
  vendor: vendorProfileSchema,
})

export const updateVendorProfileBodySchema = z.object({
  businessName: z.string().trim().min(1).max(200).optional(),
  contactPerson: z.string().trim().min(1).max(150).optional(),
  email: z.email().max(254).optional(),
  phone: z.string().trim().min(5).max(30).optional(),
  location: z.string().trim().min(1).max(150).optional(),
  gstNumber: gstNumberSchema.nullable().optional(),
  availability: availabilitySettingSchema.optional(),
  maxActiveBookings: maxActiveBookingsSchema.nullable().optional(),
})

export const vendorLeadSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  status: portalLeadStatusSchema,
  customerName: z.string().nullable(),
  customerEmail: z.string().nullable(),
  customerPhone: z.string().nullable(),
  phoneCountryCode: z.string().nullable(),
  originCity: z.string().nullable(),
  destination: z.string().nullable(),
  packageTitle: z.string().nullable(),
  packageCategory: z.string().nullable(),
  travelDate: z.string().nullable(),
  returnDate: z.string().nullable(),
  travellers: z.number().int(),
  adults: z.number().int().nullable(),
  children: z.number().int().nullable(),
  infants: z.number().int().nullable(),
  seniors: z.number().int().nullable(),
  durationPreference: enquiryDurationPreferenceSchema.nullable(),
  travelMode: enquiryTravelModeSchema.nullable(),
  itineraryStyle: enquiryItineraryStyleSchema.nullable(),
  budgetPaise: z.number().int().nullable(),
  vendorPayoutPaise: z.number().int().nullable(),
  message: z.string().nullable(),
  hotelCategory: z.string().nullable(),
  mealPlan: z.string().nullable(),
  pickupPoint: z.string().nullable(),
  source: z.enum(['website', 'callback', 'phone', 'other']),
  assignedAt: z.string().nullable(),
  responseDeadline: z.string().nullable(),
  respondedAt: z.string().nullable(),
  rejectionReason: z.string().nullable(),
  cancelReason: z.string().nullable(),
  canCancel: z.boolean(),
  cancelUntil: z.string().nullable(),
  cancelBlockedReason: z.string().nullable(),
  createdAt: z.string(),
})

export const leadNoteSchema = z.object({
  id: z.string().uuid(),
  authorName: z.string(),
  role: z.enum(['operations', 'vendor']),
  body: z.string(),
  createdAt: z.string(),
})

export const vendorLeadDetailSchema = vendorLeadSchema.extend({ notes: z.array(leadNoteSchema) })

export const vendorBookingSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  leadId: z.string().uuid(),
  customerName: z.string(),
  customerEmail: z.string().nullable(),
  customerPhone: z.string(),
  phoneCountryCode: z.string(),
  destination: z.string().nullable(),
  packageTitle: z.string().nullable(),
  tourStartDate: z.string().nullable(),
  tourEndDate: z.string().nullable(),
  travellers: z.number().int(),
  adults: z.number().int().nullable(),
  children: z.number().int().nullable(),
  infants: z.number().int().nullable(),
  seniors: z.number().int().nullable(),
  bookingValuePaise: z.number().int().nullable(),
  payoutPaidPaise: z.number().int(),
  payoutStatus: z.enum(['paid', 'partial', 'pending']),
  customerPaymentStatus: enquiryPaymentStatusSchema,
  tourStatus: portalTourStatusSchema,
  confirmedAt: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  hotelCategory: z.string().nullable(),
  mealPlan: z.string().nullable(),
  transportMode: z.string().nullable(),
  coordinatorName: z.string(),
  coordinatorPhone: z.string(),
  itinerarySummary: z.array(z.string()),
})

export const vendorPortalPayoutSchema = z.object({
  id: z.string().uuid(),
  enquiryId: z.string().uuid().nullable(),
  enquiryReference: z.string().nullable(),
  customerName: z.string().nullable(),
  destination: z.string().nullable(),
  amountPaise: z.number().int(),
  status: vendorPayoutStatusSchema,
  reference: z.string().nullable(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
})

export const vendorNotificationSchema = z.object({
  id: z.string().uuid(),
  category: z.enum(['lead', 'booking', 'payment', 'vendor', 'system']),
  title: z.string(),
  message: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().uuid().nullable(),
  read: z.boolean(),
  createdAt: z.string(),
})

export const listVendorLeadsQuerySchema = paginationQuerySchema.extend({
  status: portalLeadStatusSchema.optional(),
  q: searchSchema,
})

export const listVendorBookingsQuerySchema = paginationQuerySchema.extend({
  status: portalTourStatusSchema.optional(),
  q: searchSchema,
})

export const listVendorPayoutsQuerySchema = paginationQuerySchema.extend({
  status: vendorPayoutStatusSchema.optional(),
})

export const listVendorNotificationsQuerySchema = paginationQuerySchema.extend({
  unread: z.enum(['true', 'false']).optional(),
})

export const vendorDashboardQuerySchema = z.object({
  period: dashboardPeriodSchema.default('all'),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
})

export const addLeadNoteBodySchema = z.object({ body: enquiryNoteBodySchema })

export const leadResponseBodySchema = z
  .object({
    decision: z.enum(['accepted', 'declined']),
    note: z.string().trim().max(500).optional().nullable(),
  })
  .superRefine((value, context) => {
    const issue = leadResponseNoteIssue(value.decision, value.note)
    if (issue) {
      context.addIssue({ code: 'custom', path: ['note'], message: issue })
    }
  })

export const cancelLeadBodySchema = z.object({
  reason: z.string().trim().min(LEAD_CANCEL_REASON_MIN_LENGTH).max(LEAD_CANCEL_REASON_MAX_LENGTH),
})

const coordinatorNameSchema = z.string().trim().min(2).max(120)
const coordinatorPhoneSchema = z.string().trim().min(5).max(30)

export const convertLeadBodySchema = z.object({
  coordinatorName: coordinatorNameSchema.optional(),
  coordinatorPhone: coordinatorPhoneSchema.optional(),
})

export const tourStatusBodySchema = z.object({ status: z.enum(['ongoing', 'completed']) })

export const coordinatorBodySchema = z.object({ name: coordinatorNameSchema, phone: coordinatorPhoneSchema })

const pageMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
})

const payoutSummarySchema = z.object({
  pendingPaise: z.number().int(),
  processingPaise: z.number().int(),
  paidPaise: z.number().int(),
})

export const vendorDashboardSchema = z.object({
  range: z.object({ from: z.string().nullable(), to: z.string().nullable() }),
  leads: z.object({
    total: z.number().int(),
    new: z.number().int(),
    accepted: z.number().int(),
    rejected: z.number().int(),
    converted: z.number().int(),
  }),
  tours: z.object({
    upcoming: z.number().int(),
    ongoing: z.number().int(),
    completed: z.number().int(),
    cancelled: z.number().int(),
  }),
  earnings: payoutSummarySchema,
  recentLeads: z.object({
    all: z.array(vendorLeadSchema),
    new: z.array(vendorLeadSchema),
    accepted: z.array(vendorLeadSchema),
    rejected: z.array(vendorLeadSchema),
  }),
  recentCompletedTours: z.array(vendorBookingSchema),
})

const dataOf = <T extends z.ZodType>(schema: T) => z.object({ data: schema })
const updatedResponseSchema = dataOf(z.object({ updated: z.number().int() }))

const portalErrors = {
  401: { description: 'Not signed in', schema: errorEnvelopeSchema },
  403: { description: 'Role or membership does not allow this', schema: errorEnvelopeSchema },
}
const notFound = { 404: { description: 'Not found for this vendor', schema: errorEnvelopeSchema } }
const conflict = { 409: { description: 'Not allowed in the current state', schema: errorEnvelopeSchema } }

const tags = ['Vendor Portal']
const security = [{ bearerAuth: [] }]

registerRoute({
  method: 'get',
  path: '/vendor/me',
  summary: 'Current vendor member and vendor profile',
  tags,
  security,
  responses: { 200: { description: 'Session', schema: dataOf(vendorSessionSchema) }, ...portalErrors },
})

registerRoute({
  method: 'patch',
  path: '/vendor/profile',
  summary: 'Update the vendor profile (vendor_admin)',
  tags,
  security,
  request: { body: updateVendorProfileBodySchema },
  responses: { 200: { description: 'Updated profile', schema: dataOf(vendorProfileSchema) }, ...portalErrors },
})

registerRoute({
  method: 'get',
  path: '/vendor/dashboard',
  summary: 'Dashboard counts, earnings and recent items; from/to (IST dates) override period',
  tags,
  security,
  request: { query: vendorDashboardQuerySchema },
  responses: { 200: { description: 'Dashboard', schema: dataOf(vendorDashboardSchema) }, ...portalErrors },
})

registerRoute({
  method: 'get',
  path: '/vendor/leads',
  summary: 'List leads offered to this vendor; contact details are null until this vendor owns the lead',
  tags,
  security,
  request: { query: listVendorLeadsQuerySchema },
  responses: {
    200: { description: 'Leads', schema: z.object({ data: z.array(vendorLeadSchema), meta: pageMetaSchema }) },
    ...portalErrors,
  },
})

registerRoute({
  method: 'get',
  path: '/vendor/leads/{id}',
  summary: 'Lead detail with notes',
  tags,
  security,
  request: { params: idParamsSchema },
  responses: { 200: { description: 'Lead', schema: dataOf(vendorLeadDetailSchema) }, ...portalErrors, ...notFound },
})

registerRoute({
  method: 'post',
  path: '/vendor/leads/{id}/notes',
  summary: 'Add a vendor note to a lead this vendor owns',
  tags,
  security,
  request: { params: idParamsSchema, body: addLeadNoteBodySchema },
  responses: { 201: { description: 'Note added', schema: dataOf(leadNoteSchema) }, ...portalErrors, ...notFound, ...conflict },
})

registerRoute({
  method: 'put',
  path: '/vendor/leads/{id}/response',
  summary: 'Accept or decline an open lead (vendor_admin, vendor_manager); the first partner to accept owns it, and a note of 5+ characters is required to decline',
  tags,
  security,
  request: { params: idParamsSchema, body: leadResponseBodySchema },
  responses: {
    200: { description: 'Updated lead', schema: dataOf(vendorLeadDetailSchema) },
    ...portalErrors,
    ...notFound,
    ...conflict,
  },
})

registerRoute({
  method: 'post',
  path: '/vendor/leads/{id}/cancel',
  summary: 'Cancel a trip this vendor owns, before the cancellation cut-off (vendor_admin, vendor_manager); the lead reopens to other destination vendors',
  tags,
  security,
  request: { params: idParamsSchema, body: cancelLeadBodySchema },
  responses: {
    200: { description: 'Updated lead', schema: dataOf(vendorLeadDetailSchema) },
    ...portalErrors,
    ...notFound,
    ...conflict,
  },
})

registerRoute({
  method: 'post',
  path: '/vendor/leads/{id}/convert',
  summary: 'Confirm an accepted lead as a booking (vendor_admin, vendor_manager)',
  tags,
  security,
  request: { params: idParamsSchema, body: convertLeadBodySchema },
  responses: {
    200: { description: 'Confirmed booking', schema: dataOf(vendorBookingSchema) },
    ...portalErrors,
    ...notFound,
    ...conflict,
  },
})

registerRoute({
  method: 'get',
  path: '/vendor/bookings',
  summary: 'List bookings confirmed for this vendor',
  tags,
  security,
  request: { query: listVendorBookingsQuerySchema },
  responses: {
    200: { description: 'Bookings', schema: z.object({ data: z.array(vendorBookingSchema), meta: pageMetaSchema }) },
    ...portalErrors,
  },
})

registerRoute({
  method: 'get',
  path: '/vendor/bookings/{id}',
  summary: 'Booking detail',
  tags,
  security,
  request: { params: idParamsSchema },
  responses: { 200: { description: 'Booking', schema: dataOf(vendorBookingSchema) }, ...portalErrors, ...notFound },
})

registerRoute({
  method: 'patch',
  path: '/vendor/bookings/{id}/tour-status',
  summary: 'Mark a tour ongoing or completed from its travel date (vendor_admin, vendor_manager)',
  tags,
  security,
  request: { params: idParamsSchema, body: tourStatusBodySchema },
  responses: {
    200: { description: 'Updated booking', schema: dataOf(vendorBookingSchema) },
    ...portalErrors,
    ...notFound,
    ...conflict,
  },
})

registerRoute({
  method: 'patch',
  path: '/vendor/bookings/{id}/coordinator',
  summary: 'Set the tour coordinator (vendor_admin, vendor_manager)',
  tags,
  security,
  request: { params: idParamsSchema, body: coordinatorBodySchema },
  responses: {
    200: { description: 'Updated booking', schema: dataOf(vendorBookingSchema) },
    ...portalErrors,
    ...notFound,
    ...conflict,
  },
})

registerRoute({
  method: 'get',
  path: '/vendor/payouts',
  summary: 'List payouts for this vendor with totals by status',
  tags,
  security,
  request: { query: listVendorPayoutsQuerySchema },
  responses: {
    200: {
      description: 'Payouts',
      schema: z.object({
        data: z.array(vendorPortalPayoutSchema),
        meta: pageMetaSchema.extend({ summary: payoutSummarySchema }),
      }),
    },
    ...portalErrors,
  },
})

registerRoute({
  method: 'get',
  path: '/vendor/notifications',
  summary: 'List vendor notifications',
  tags,
  security,
  request: { query: listVendorNotificationsQuerySchema },
  responses: {
    200: {
      description: 'Notifications',
      schema: z.object({
        data: z.array(vendorNotificationSchema),
        meta: pageMetaSchema.extend({ unreadCount: z.number().int() }),
      }),
    },
    ...portalErrors,
  },
})

registerRoute({
  method: 'post',
  path: '/vendor/notifications/{id}/read',
  summary: 'Mark one notification as read',
  tags,
  security,
  request: { params: idParamsSchema },
  responses: { 200: { description: 'Marked read', schema: updatedResponseSchema }, ...portalErrors, ...notFound },
})

registerRoute({
  method: 'post',
  path: '/vendor/notifications/read-all',
  summary: 'Mark all notifications as read',
  tags,
  security,
  responses: { 200: { description: 'Marked read', schema: updatedResponseSchema }, ...portalErrors },
})
