import { z } from 'zod'
import { customerPaymentsSchema, paymentMethodSchema } from '@/modules/payments/payments.contract'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import {
  indianMobileIssue,
  isValidPhoneForCountry,
  personNameSchema,
  phoneCountryCodeSchema,
  phoneNumberSchema,
} from '@/shared/validation'
import { isTodayOrLater, isValidIsoDate } from './enquiry.policy'

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Use a real date in YYYY-MM-DD format')

const upcomingDateSchema = isoDateSchema.refine(
  (value) => isTodayOrLater(value, new Date()),
  'Travel date cannot be in the past',
)

const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(255)
  .optional()
  .nullable()

const pagePathSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^\/[^\s]*$/, 'Page path must start with /')
  .optional()
  .nullable()

export const enquirySourceSchema = z.enum([
  'package_booking',
  'callback_request',
  'hero_search',
  'admin',
  'chatbot',
])

export const enquiryStatusSchema = z.enum([
  'new',
  'pending',
  'in_progress',
  'confirmed',
  'completed',
  'cancelled',
])

export const enquiryPaymentStatusSchema = z.enum([
  'unpaid',
  'partially_paid',
  'paid',
  'refunded',
])

export const vendorLeadStatusSchema = z.enum(['unassigned', 'sent_to_vendor', 'accepted', 'declined'])

export const vendorOfferStatusSchema = z.enum(['open', 'declined', 'accepted', 'closed', 'cancelled', 'removed'])

const enquiryTravellersSchema = z.coerce.number().int().min(1).max(50)

const travellerGroupCountSchema = z.coerce.number().int().min(0).max(50)

export const enquiryDurationPreferenceSchema = z.enum(['3_4_days', '5_6_days', '7_8_days', '8_10_days'])

export const enquiryTravelModeSchema = z.enum(['flights', 'train'])

export const enquiryItineraryStyleSchema = z.enum(['relaxed', 'easy', 'balanced', 'packed'])

const enquiryTravelDateSchema = upcomingDateSchema.optional().nullable()

const enquiryMessageSchema = z.string().trim().max(2000).optional().nullable()

export const createEnquiryBodySchema = z
  .object({
    packageSlug: z.string().trim().min(1).max(200),
    travellers: enquiryTravellersSchema.default(1),
    travelDate: enquiryTravelDateSchema,
    customerName: personNameSchema,
    customerEmail: optionalEmailSchema,
    phoneCountryCode: phoneCountryCodeSchema.default('+91'),
    phone: phoneNumberSchema,
    message: enquiryMessageSchema,
    pagePath: pagePathSchema,
    couponCode: z.string().trim().max(50).optional().nullable(),
    offerId: z.string().uuid().optional().nullable(),
    redeemLoyaltyPoints: z.boolean().optional().default(false),
  })
  .refine((input) => isValidPhoneForCountry(input.phoneCountryCode, input.phone), indianMobileIssue)

export const enquiryReferenceParamsSchema = z.object({
  reference: z.string().trim().min(1).max(50),
})

export const updateEnquiryFollowUpBodySchema = z
  .object({
    followUpToken: z.string().trim().min(1).max(2000),
    customerName: personNameSchema.optional(),
    customerEmail: optionalEmailSchema,
    phoneCountryCode: phoneCountryCodeSchema.optional(),
    phone: phoneNumberSchema.optional(),
    travelDate: enquiryTravelDateSchema,
    travellers: enquiryTravellersSchema.optional(),
    adults: travellerGroupCountSchema.optional(),
    children: travellerGroupCountSchema.optional(),
    infants: travellerGroupCountSchema.optional(),
    seniors: travellerGroupCountSchema.optional(),
    durationPreference: enquiryDurationPreferenceSchema.optional(),
    travelMode: enquiryTravelModeSchema.optional(),
    itineraryStyle: enquiryItineraryStyleSchema.optional(),
    message: enquiryMessageSchema,
  })
  .refine((input) => isValidPhoneForCountry(input.phoneCountryCode, input.phone), indianMobileIssue)

export const createCallbackRequestBodySchema = z
  .object({
    customerName: personNameSchema,
    customerEmail: optionalEmailSchema,
    phoneCountryCode: phoneCountryCodeSchema.default('+91'),
    phone: phoneNumberSchema,
    pagePath: pagePathSchema,
    packageSlug: z.string().trim().max(200).optional().nullable(),
    message: z.string().trim().max(1000).optional().nullable(),
    travelDate: upcomingDateSchema.optional().nullable(),
    travellers: z.coerce.number().int().min(1).max(50).optional(),
    adults: z.coerce.number().int().min(0).max(50).optional().nullable(),
    children: z.coerce.number().int().min(0).max(50).optional().nullable(),
    offerId: z.string().uuid().optional().nullable(),
  })
  .refine((input) => isValidPhoneForCountry(input.phoneCountryCode, input.phone), indianMobileIssue)

export const updateEnquiryStatusBodySchema = z.object({
  status: enquiryStatusSchema,
  note: z.string().max(1000).optional().nullable(),
  cancelReason: z.string().max(1000).optional().nullable(),
})

export const updateEnquiryPricingBodySchema = z.object({
  baseCostPaise: z.number().int().min(0),
  markupPercent: z.number().min(0).max(500),
  taxPercent: z.number().min(0).max(100),
  discountPaise: z.number().int().min(0).default(0),
})

export const updateEnquiryTripDetailsBodySchema = z.object({
  hotelCategory: z.string().max(100).optional().nullable(),
  mealPlan: z.string().max(100).optional().nullable(),
  pickupPoint: z.string().max(200).optional().nullable(),
  travelDate: isoDateSchema.optional().nullable(),
  travellers: z.number().int().min(1).max(50).optional(),
  adminNotes: z.string().max(5000).optional().nullable(),
  adults: z.number().int().min(0).max(50).optional().nullable(),
  children: z.number().int().min(0).max(50).optional().nullable(),
  infants: z.number().int().min(0).max(50).optional().nullable(),
  seniors: z.number().int().min(0).max(50).optional().nullable(),
  durationPreference: enquiryDurationPreferenceSchema.optional().nullable(),
  travelMode: enquiryTravelModeSchema.optional().nullable(),
  itineraryStyle: enquiryItineraryStyleSchema.optional().nullable(),
  returnDate: isoDateSchema.optional().nullable(),
  originCity: z.string().trim().max(120).optional().nullable(),
  budgetPaise: z.number().int().min(0).max(1_000_000_000).optional().nullable(),
})

export const enquiryNoteBodySchema = z.string().trim().min(1).max(2000)

export const createEnquiryNoteBodySchema = z.object({
  body: enquiryNoteBodySchema,
  visibleToVendor: z.boolean().default(true),
})

export const adminEnquiryNoteSchema = z.object({
  id: z.string().uuid(),
  authorName: z.string(),
  role: z.enum(['operations', 'vendor']),
  body: z.string(),
  visibleToVendor: z.boolean(),
  vendorId: z.string().uuid().nullable(),
  createdAt: z.string(),
})

export const adminEnquiriesFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.union([enquiryStatusSchema, z.literal('all')]).optional(),
  source: z.union([enquirySourceSchema, z.literal('all')]).optional(),
  destinationId: z.string().uuid().optional(),
  vendorId: z.string().uuid().optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
})

export const listAdminEnquiriesQuerySchema = adminEnquiriesFilterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export type AdminEnquiriesFilter = z.infer<typeof adminEnquiriesFilterSchema>

export const customerBookingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})

export const enquiryCreatedResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    reference: z.string(),
    status: enquiryStatusSchema,
    unitPricePaise: z.number().nullable(),
    estimatePaise: z.number().nullable(),
    couponDiscountPaise: z.number(),
    loyaltyPointsReserved: z.number(),
    loyaltyDiscountPaise: z.number(),
    finalPricePaise: z.number().nullable(),
    message: z.string(),
    followUpToken: z.string(),
  }),
})

export const enquiryFollowUpUpdatedResponseSchema = z.object({
  data: z.object({
    reference: z.string(),
  }),
})

export const callbackRequestCreatedResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    reference: z.string(),
    message: z.string(),
  }),
})

export const customerBookingItemSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string(),
  reference: z.string(),
  packageTitle: z.string(),
  destination: z.string(),
  duration: z.string(),
  dates: z.string(),
  travelDate: z.string().nullable(),
  packageDays: z.number().int().nullable(),
  packageNights: z.number().int().nullable(),
  travellerCount: z.number().int(),
  adults: z.number().int().nullable(),
  children: z.number().int().nullable(),
  infants: z.number().int().nullable(),
  seniors: z.number().int().nullable(),
  status: z.enum(['Pending', 'Confirmed', 'Completed', 'Cancelled']),
  rawStatus: enquiryStatusSchema,
  amount: z.number(),
  finalPricePaise: z.number().nullable(),
  estimatePaise: z.number().nullable(),
  pointsEarned: z.number(),
  image: z.string(),
  travellers: z.string().optional(),
  hotelCategory: z.string().optional(),
  mealPlan: z.string().optional(),
  pickupPoint: z.string().optional(),
  inclusions: z.array(z.string()).optional(),
  paymentStatus: enquiryPaymentStatusSchema,
  paymentMethods: z.array(paymentMethodSchema),
  appliedCoupon: z
    .object({
      code: z.string(),
      discountAmount: z.number(),
    })
    .optional(),
  loyaltyRedeemed: z
    .object({
      points: z.number(),
      discountAmount: z.number(),
    })
    .optional(),
  createdAt: z.string(),
})

export const customerBookingsListResponseSchema = z.object({
  data: z.array(customerBookingItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const customerBookingDetailResponseSchema = z.object({
  data: customerBookingItemSchema.extend({ payments: customerPaymentsSchema }),
})

export const leadOfferSchema = z.object({
  id: z.string().uuid().nullable(),
  title: z.string(),
  badgeLabel: z.string().nullable(),
})

export const adminEnquiryListItemSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  source: enquirySourceSchema,
  packageId: z.string().uuid().nullable(),
  packageTitle: z.string().nullable(),
  destinationId: z.string().uuid().nullable(),
  destinationName: z.string().nullable(),
  customerUserId: z.string().uuid().nullable(),
  customerName: z.string(),
  customerEmail: z.string().nullable(),
  phoneCountryCode: z.string(),
  phone: z.string(),
  travelDate: z.string().nullable(),
  travellers: z.number().int(),
  status: enquiryStatusSchema,
  paymentStatus: enquiryPaymentStatusSchema,
  unitPricePaise: z.number().nullable(),
  estimatePaise: z.number().nullable(),
  couponDiscountPaise: z.number(),
  loyaltyPointsReserved: z.number(),
  loyaltyDiscountPaise: z.number(),
  baseCostPaise: z.number().nullable(),
  markupPercent: z.number().nullable(),
  taxPercent: z.number().nullable(),
  discountPaise: z.number(),
  finalPricePaise: z.number().nullable(),
  vendorPayoutPaise: z.number().nullable(),
  agencyMarginPaise: z.number().nullable(),
  amountPaidPaise: z.number(),
  hotelCategory: z.string().nullable(),
  mealPlan: z.string().nullable(),
  pickupPoint: z.string().nullable(),
  assignedVendorId: z.string().uuid().nullable(),
  assignedVendorName: z.string().nullable(),
  vendorLeadStatus: vendorLeadStatusSchema,
  openOfferCount: z.number().int(),
  offer: leadOfferSchema.nullable(),
  confirmedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminVendorOfferSchema = z.object({
  vendorId: z.string().uuid(),
  vendorName: z.string(),
  status: vendorOfferStatusSchema,
  note: z.string().nullable(),
  sentAt: z.string(),
  respondedAt: z.string().nullable(),
})

export const adminEnquiryDetailSchema = adminEnquiryListItemSchema.extend({
  vendorCollectionAllowed: z.boolean(),
  message: z.string().nullable(),
  pagePath: z.string().nullable(),
  adults: z.number().int().nullable(),
  children: z.number().int().nullable(),
  infants: z.number().int().nullable(),
  seniors: z.number().int().nullable(),
  durationPreference: enquiryDurationPreferenceSchema.nullable(),
  travelMode: enquiryTravelModeSchema.nullable(),
  itineraryStyle: enquiryItineraryStyleSchema.nullable(),
  returnDate: z.string().nullable(),
  originCity: z.string().nullable(),
  budgetPaise: z.number().int().nullable(),
  vendorAssignedAt: z.string().nullable(),
  vendorRespondedAt: z.string().nullable(),
  vendorResponseNote: z.string().nullable(),
  tripStartedAt: z.string().nullable(),
  vendorCoordinatorName: z.string().nullable(),
  vendorCoordinatorPhone: z.string().nullable(),
  adminNotes: z.string().nullable(),
  cancelReason: z.string().nullable(),
  inclusionsSnapshot: z.array(z.string()).nullable(),
  allowedTransitions: z.array(enquiryStatusSchema),
  vendorOffers: z.array(adminVendorOfferSchema),
  couponRedemption: z
    .object({
      code: z.string(),
      discountPaise: z.number(),
      status: z.string(),
    })
    .nullable(),
  statusHistory: z.array(
    z.object({
      id: z.string().uuid(),
      fromStatus: enquiryStatusSchema.nullable(),
      toStatus: enquiryStatusSchema,
      actorType: z.string(),
      actorUserId: z.string().nullable(),
      note: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
})

export const adminEnquiriesListResponseSchema = z.object({
  data: z.array(adminEnquiryListItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
  facets: z.object({
    byStatus: z.record(z.string(), z.number()),
    total: z.number(),
  }),
})

export const adminEnquiryDetailResponseSchema = z.object({
  data: adminEnquiryDetailSchema,
})

export const vendorBroadcastResponseSchema = z.object({
  data: z.object({
    vendorLeadStatus: vendorLeadStatusSchema,
    sentCount: z.number().int(),
  }),
})

registerRoute({
  method: 'post',
  path: '/enquiries',
  summary: 'Submit a new tour package enquiry or booking',
  tags: ['Enquiries'],
  request: {
    body: createEnquiryBodySchema,
  },
  responses: {
    201: {
      description: 'Enquiry created successfully',
      schema: enquiryCreatedResponseSchema,
    },
    400: {
      description: 'Validation error or invalid coupon/package',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/enquiries/{reference}',
  summary: 'Add details to an enquiry just submitted, using the follow-up token returned when it was created',
  tags: ['Enquiries'],
  request: {
    params: enquiryReferenceParamsSchema,
    body: updateEnquiryFollowUpBodySchema,
  },
  responses: {
    200: {
      description: 'Enquiry updated',
      schema: enquiryFollowUpUpdatedResponseSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Follow-up token is invalid, expired or issued for another enquiry',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Enquiry not found',
      schema: errorEnvelopeSchema,
    },
    409: {
      description: 'Enquiry is confirmed, completed or cancelled',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/callback-requests',
  summary: 'Submit a fast callback request',
  tags: ['Enquiries'],
  request: {
    body: createCallbackRequestBodySchema,
  },
  responses: {
    201: {
      description: 'Callback request received',
      schema: callbackRequestCreatedResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/me/bookings',
  summary: 'List bookings and tour history for signed-in customer',
  tags: ['Customer Bookings'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Customer bookings list',
      schema: customerBookingsListResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/me/bookings/{reference}',
  summary: 'Get details of a specific customer booking',
  tags: ['Customer Bookings'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ reference: z.string() }) },
  responses: {
    200: {
      description: 'Booking detail',
      schema: customerBookingDetailResponseSchema,
    },
    404: {
      description: 'Booking not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/me/bookings/{reference}/voucher',
  summary: 'Download the booking voucher PDF for a confirmed or completed booking',
  tags: ['Customer Bookings'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ reference: z.string() }) },
  responses: {
    200: {
      description: 'Booking voucher PDF, sent as an attachment named krikotrip-voucher-<reference>.pdf',
      binaryMediaType: 'application/pdf',
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Email verification required or account suspended',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Booking not found',
      schema: errorEnvelopeSchema,
    },
    409: {
      description: 'Voucher not available until the booking is confirmed',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/enquiries',
  summary: 'List enquiries and bookings with status facets and filters',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Enquiries list with facets',
      schema: adminEnquiriesListResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/enquiries/{id}',
  summary: 'Get full enquiry details with transitions and history',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Enquiry details',
      schema: adminEnquiryDetailResponseSchema,
    },
    404: {
      description: 'Enquiry not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/enquiries/{id}/vendor-broadcast',
  summary: 'Open the lead to every eligible vendor of its destination, except vendors who cancelled it',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { description: 'Offers opened; sentCount 0 leaves the lead unassigned', schema: vendorBroadcastResponseSchema },
    400: { description: 'The lead has no destination', schema: errorEnvelopeSchema },
    404: { description: 'Enquiry not found', schema: errorEnvelopeSchema },
    409: { description: 'The lead is closed or already owned by a vendor', schema: errorEnvelopeSchema },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/enquiries/{id}/status',
  summary: 'Transition enquiry status with side effects',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  request: {
    body: updateEnquiryStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Updated enquiry detail',
      schema: adminEnquiryDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/enquiries/{id}/pricing',
  summary: 'Set admin quote pricing calculation on enquiry',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  request: {
    body: updateEnquiryPricingBodySchema,
  },
  responses: {
    200: {
      description: 'Updated enquiry with calculated prices',
      schema: adminEnquiryDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/enquiries/{id}/notes',
  summary: 'List operations and vendor notes on an enquiry',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { description: 'Notes, oldest first', schema: z.object({ data: z.array(adminEnquiryNoteSchema) }) },
    404: { description: 'Enquiry not found', schema: errorEnvelopeSchema },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/enquiries/{id}/notes',
  summary: 'Add an operations note; vendor-visible notes notify the assigned vendor',
  tags: ['Admin Enquiries'],
  security: [{ bearerAuth: [] }],
  request: { params: z.object({ id: z.string().uuid() }), body: createEnquiryNoteBodySchema },
  responses: {
    201: { description: 'Note added', schema: z.object({ data: adminEnquiryNoteSchema }) },
    404: { description: 'Enquiry not found', schema: errorEnvelopeSchema },
  },
})
