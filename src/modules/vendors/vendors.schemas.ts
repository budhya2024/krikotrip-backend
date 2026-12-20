import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const vendorCategorySchema = z.enum([
  'tour_operator',
  'resort_hotel',
  'transport_fleet',
  'adventure_guide',
])

export const vendorStatusSchema = z.enum([
  'pending_approval',
  'active',
  'suspended',
])

export const vendorPortalRoleSchema = z.enum([
  'vendor_admin',
  'vendor_manager',
  'staff',
])

export const vendorMemberStatusSchema = z.enum([
  'invited',
  'active',
  'disabled',
])

export const vendorPayoutStatusSchema = z.enum([
  'pending',
  'processing',
  'paid',
  'failed',
  'cancelled',
])

export const gstNumberSchema = z.string().trim().max(20)

export const maxActiveBookingsSchema = z.number().int().min(1).max(10000)

export const vendorTerritoryDestinationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  region: z.string().nullable().optional(),
})

export const adminVendorItemSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  registrationId: z.string(),
  businessName: z.string(),
  contactPerson: z.string(),
  email: z.string().email(),
  phone: z.string(),
  category: vendorCategorySchema,
  location: z.string(),
  commissionPercent: z.number(),
  status: vendorStatusSchema,
  portalAccess: z.boolean(),
  ratingAvg: z.number(),
  notes: z.string().nullable(),
  gstNumber: z.string().nullable(),
  maxActiveBookings: z.number().int().nullable(),
  availability: z.enum(['available', 'unavailable']),
  territories: z.array(vendorTerritoryDestinationSchema),
  assignedDestinations: z.array(z.string()),
  toursCompleted: z.number().int(),
  totalPayoutDisbursed: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const listAdminVendorsQuerySchema = z.object({
  search: z.string().optional(),
  status: vendorStatusSchema.optional(),
  category: vendorCategorySchema.optional(),
  destinationId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const listAdminVendorsResponseSchema = z.object({
  items: z.array(adminVendorItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
  totalPages: z.number().int(),
  facets: z.object({
    byStatus: z.record(vendorStatusSchema, z.number().int()),
    byCategory: z.record(vendorCategorySchema, z.number().int()),
  }),
  stats: z.object({
    totalVendors: z.number().int(),
    activeCount: z.number().int(),
    pendingApprovalsCount: z.number().int(),
    portalAccessCount: z.number().int(),
  }),
})

export const createAdminVendorBodySchema = z.object({
  businessName: z.string().min(1).max(200),
  contactPerson: z.string().min(1).max(150),
  email: z.string().email(),
  phone: z.string().min(5).max(30),
  category: vendorCategorySchema,
  location: z.string().min(1).max(150),
  commissionPercent: z.coerce.number().min(0).max(100).default(0),
  status: z.enum(['pending_approval', 'active']).default('pending_approval'),
  portalAccess: z.boolean().default(false),
  portalRole: vendorPortalRoleSchema.default('vendor_admin'),
  destinationIds: z.array(z.string().uuid()).optional().default([]),
  notes: z.string().max(4000).optional().nullable(),
  gstNumber: gstNumberSchema.optional().nullable(),
  maxActiveBookings: maxActiveBookingsSchema.optional().nullable(),
})

export const updateAdminVendorBodySchema = z.object({
  businessName: z.string().min(1).max(200).optional(),
  contactPerson: z.string().min(1).max(150).optional(),
  email: z.string().email().optional(),
  phone: z.string().min(5).max(30).optional(),
  category: vendorCategorySchema.optional(),
  location: z.string().min(1).max(150).optional(),
  commissionPercent: z.coerce.number().min(0).max(100).optional(),
  notes: z.string().max(4000).optional().nullable(),
  gstNumber: gstNumberSchema.optional().nullable(),
  maxActiveBookings: maxActiveBookingsSchema.optional().nullable(),
})

export const updateAdminVendorStatusBodySchema = z.object({
  status: vendorStatusSchema,
})

export const updateAdminVendorPortalAccessBodySchema = z.object({
  portalAccess: z.boolean(),
})

export const updateAdminVendorTerritoriesBodySchema = z.object({
  destinationIds: z.array(z.string().uuid()),
})

export const vendorMemberSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: vendorPortalRoleSchema,
  status: vendorMemberStatusSchema,
  invitePending: z.boolean(),
  inviteExpiresAt: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
})

export const vendorPayoutItemSchema = z.object({
  id: z.string().uuid(),
  vendorId: z.string().uuid(),
  enquiryId: z.string().uuid().nullable(),
  amountPaise: z.number().int(),
  status: vendorPayoutStatusSchema,
  reference: z.string().nullable(),
  paidAt: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

const MAX_PAYOUT_PAISE = 1_000_000_000

export const createVendorPayoutBodySchema = z.object({
  enquiryId: z.string().uuid().optional().nullable(),
  amountPaise: z.coerce.number().int().min(1).max(MAX_PAYOUT_PAISE),
  status: z.enum(['pending', 'processing', 'paid']).default('pending'),
  reference: z.string().max(100).optional().nullable(),
  paidAt: z.string().datetime({ offset: true }).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
})

export const updateVendorPayoutBodySchema = z.object({
  amountPaise: z.coerce.number().int().min(1).max(MAX_PAYOUT_PAISE).optional(),
  status: vendorPayoutStatusSchema.optional(),
  reference: z.string().max(100).optional().nullable(),
  paidAt: z.string().datetime({ offset: true }).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
})

export const vendorCompletedTourItemSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  customerName: z.string(),
  destinationName: z.string().nullable(),
  travelDate: z.string().nullable(),
  travellers: z.number().int(),
  finalPricePaise: z.number().int().nullable(),
  vendorPayoutPaise: z.number().int().nullable(),
  completedAt: z.string().nullable(),
  rating: z.number().int().nullable(),
  feedback: z.string().nullable(),
  payoutStatus: vendorPayoutStatusSchema.nullable(),
  payoutAmountPaise: z.number().int().nullable(),
})

export const adminVendorDetailSchema = adminVendorItemSchema.extend({
  allowedTransitions: z.array(vendorStatusSchema),
  members: z.array(vendorMemberSchema.extend({ portalRole: vendorPortalRoleSchema })),
  recentPayouts: z.array(vendorPayoutItemSchema),
  completedTours: z.array(vendorCompletedTourItemSchema),
})

export const vendorPortalLoginSchema = z.object({
  vendor: adminVendorDetailSchema,
  owner: z.object({
    member: vendorMemberSchema,
    inviteUrl: z.string().nullable(),
    emailSent: z.boolean(),
  }),
})

export const assignVendorLeadBodySchema = z.object({
  vendorId: z.string().uuid().nullable(),
  note: z.string().max(2000).optional().nullable(),
})

export const recordVendorLeadResponseBodySchema = z.object({
  decision: z.enum(['accepted', 'declined']),
  note: z.string().max(2000).optional().nullable(),
})

export const recordVendorTourFeedbackBodySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  feedback: z.string().max(4000).optional().nullable(),
})

registerRoute({
  method: 'get',
  path: '/admin/vendors',
  summary: 'List vendors with pagination, search, status, and category facets',
  tags: ['Vendors'],
  request: {
    query: listAdminVendorsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated vendors list',
      schema: z.object({ data: listAdminVendorsResponseSchema }),
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/vendors',
  summary: 'Register a new vendor and create an initial invited member',
  tags: ['Vendors'],
  request: {
    body: createAdminVendorBodySchema,
  },
  responses: {
    201: {
      description: 'Vendor created',
      schema: adminVendorDetailSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/vendors/{id}',
  summary: 'Get vendor details by ID',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      description: 'Vendor details',
      schema: adminVendorDetailSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/vendors/{id}',
  summary: 'Update vendor profile details',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: updateAdminVendorBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor updated',
      schema: adminVendorDetailSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/vendors/{id}/status',
  summary: 'Update vendor status',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: updateAdminVendorStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor status updated',
      schema: adminVendorDetailSchema,
    },
    400: {
      description: 'Invalid status transition',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/vendors/{id}/portal-access',
  summary: 'Toggle vendor portal access',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: updateAdminVendorPortalAccessBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor portal access updated',
      schema: adminVendorDetailSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/vendors/{id}/portal-login',
  summary: 'Approve the vendor, turn on portal login and invite the contact person',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      description: 'Vendor ready for portal login, with the owner invite link when they have not joined yet',
      schema: vendorPortalLoginSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/vendors/{id}/territories',
  summary: 'Update assigned vendor destination territories',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: updateAdminVendorTerritoriesBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor territories updated',
      schema: adminVendorDetailSchema,
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/vendors/{id}',
  summary: 'Soft delete a vendor',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      description: 'Vendor deleted',
      schema: z.object({ data: z.object({ success: z.boolean() }) }),
    },
    404: {
      description: 'Vendor not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/vendors/{id}/payouts',
  summary: 'List payouts recorded for a vendor',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      description: 'Vendor payouts list',
      schema: z.array(vendorPayoutItemSchema),
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/vendors/{id}/payouts',
  summary: 'Record a new payout for a vendor',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: createVendorPayoutBodySchema,
  },
  responses: {
    201: {
      description: 'Payout recorded',
      schema: vendorPayoutItemSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/vendors/{id}/payouts/{payoutId}',
  summary: 'Update a vendor payout',
  tags: ['Vendors'],
  request: {
    params: z.object({
      id: z.string().uuid(),
      payoutId: z.string().uuid(),
    }),
    body: updateVendorPayoutBodySchema,
  },
  responses: {
    200: {
      description: 'Payout updated',
      schema: vendorPayoutItemSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/vendors/{id}/completed-tours',
  summary: 'Get completed tours for a vendor',
  tags: ['Vendors'],
  request: {
    params: z.object({ id: z.string().uuid() }),
  },
  responses: {
    200: {
      description: 'Completed tours list',
      schema: z.array(vendorCompletedTourItemSchema),
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/enquiries/{id}/vendor-assignment',
  summary: 'Assign or reassign an enquiry to a vendor',
  tags: ['Enquiries'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: assignVendorLeadBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor assigned',
      schema: z.object({
        id: z.string().uuid(),
        assignedVendorId: z.string().uuid().nullable(),
        vendorLeadStatus: z.string(),
      }),
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/enquiries/{id}/vendor-response',
  summary: 'Record vendor lead response (on behalf of vendor or direct)',
  tags: ['Enquiries'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: recordVendorLeadResponseBodySchema,
  },
  responses: {
    200: {
      description: 'Vendor lead response recorded',
      schema: z.object({
        id: z.string().uuid(),
        status: z.string(),
        vendorLeadStatus: z.string(),
        vendorRespondedAt: z.string().nullable(),
      }),
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/enquiries/{id}/vendor-feedback',
  summary: 'Record tour rating and feedback for completed tour',
  tags: ['Enquiries'],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: recordVendorTourFeedbackBodySchema,
  },
  responses: {
    200: {
      description: 'Tour feedback recorded',
      schema: z.object({
        id: z.string().uuid(),
        vendorId: z.string().uuid(),
        enquiryId: z.string().uuid(),
        rating: z.number().int(),
        feedback: z.string().nullable(),
      }),
    },
  },
})
