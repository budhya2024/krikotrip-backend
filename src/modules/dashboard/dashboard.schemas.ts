import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const dashboardPeriodSchema = z.enum([
  'all',
  'year',
  'month',
  'week',
  'today',
])

export const dashboardSummaryQuerySchema = z.object({
  period: dashboardPeriodSchema.optional().default('month'),
})

export const dashboardSummaryItemSchema = z.object({
  period: dashboardPeriodSchema,
  totalRevenuePaise: z.number().int(),
  totalRevenue: z.number(),
  previousRevenuePaise: z.number().int(),
  revenueChangePercent: z.number(),
  activePackages: z.number().int(),
  newEnquiries: z.number().int(),
  pendingQuotes: z.number().int(),
  activeTravelers: z.number().int(),
  previousActiveTravelers: z.number().int(),
  travelersChangePercent: z.number(),
  collectedPaise: z.number().int(),
  outstandingPaise: z.number().int(),
})

export const dashboardSummaryResponseSchema = z.object({
  data: dashboardSummaryItemSchema,
})

export const dashboardRevenueSeriesQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).optional().default(6),
})

export const dashboardRevenueSeriesItemSchema = z.object({
  month: z.string(),
  revenuePaise: z.number().int(),
  revenue: z.number(),
  bookings: z.number().int(),
  enquiries: z.number().int(),
})

export const dashboardRevenueSeriesResponseSchema = z.object({
  data: z.array(dashboardRevenueSeriesItemSchema),
})

export const dashboardDestinationBookingItemSchema = z.object({
  destinationId: z.string().uuid(),
  destinationName: z.string(),
  name: z.string(),
  bookings: z.number().int(),
  share: z.number(),
})

export const dashboardDestinationBookingsResponseSchema = z.object({
  data: z.array(dashboardDestinationBookingItemSchema),
})

export const dashboardLeadRatioQuerySchema = z.object({
  destinationId: z.string().uuid().optional(),
})

export const dashboardLeadRatioResponseItemSchema = z.object({
  destinationId: z.string().uuid().nullable(),
  destinationName: z.string(),
  label: z.string(),
  totalLeads: z.number().int(),
  confirmedBookings: z.number().int(),
  inProgressLeads: z.number().int(),
  pendingLeads: z.number().int(),
  newLeads: z.number().int(),
  cancelledLeads: z.number().int(),
  revenuePaise: z.number().int(),
  revenue: z.number(),
  bookingRatioPercent: z.number(),
  insight: z.string(),
})

export const dashboardLeadRatioResponseSchema = z.object({
  data: dashboardLeadRatioResponseItemSchema,
})

export const adminAuditLogQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  actorUserId: z.string().optional(),
  actorType: z
    .enum(['super_admin', 'customer', 'vendor_member', 'system'])
    .optional(),
})

export const adminAuditLogItemSchema = z.object({
  id: z.string().uuid(),
  actorUserId: z.string().nullable(),
  actorType: z.enum(['super_admin', 'customer', 'vendor_member', 'system']),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  changes: z.record(z.string(), z.unknown()).nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
  createdAt: z.string(),
})

export const adminAuditLogsResponseSchema = z.object({
  data: z.object({
    items: z.array(adminAuditLogItemSchema),
    total: z.number().int(),
    page: z.number().int(),
    limit: z.number().int(),
    totalPages: z.number().int(),
    entityTypes: z.array(z.string()),
  }),
})

export type DashboardPeriod = z.infer<typeof dashboardPeriodSchema>
export type DashboardSummaryQuery = z.infer<typeof dashboardSummaryQuerySchema>
export type DashboardSummaryItem = z.infer<typeof dashboardSummaryItemSchema>
export type DashboardRevenueSeriesQuery = z.infer<
  typeof dashboardRevenueSeriesQuerySchema
>
export type DashboardRevenueSeriesItem = z.infer<
  typeof dashboardRevenueSeriesItemSchema
>
export type DashboardDestinationBookingItem = z.infer<
  typeof dashboardDestinationBookingItemSchema
>
export type DashboardLeadRatioQuery = z.infer<
  typeof dashboardLeadRatioQuerySchema
>
export type DashboardLeadRatioResponseItem = z.infer<
  typeof dashboardLeadRatioResponseItemSchema
>
export type AdminAuditLogQuery = z.infer<typeof adminAuditLogQuerySchema>
export type AdminAuditLogItem = z.infer<typeof adminAuditLogItemSchema>

registerRoute({
  method: 'get',
  path: '/admin/dashboard/summary',
  summary: 'Get dashboard KPI summary with change percentages',
  tags: ['Admin Dashboard'],
  security: [{ bearerAuth: [] }],
  request: {
    query: dashboardSummaryQuerySchema,
  },
  responses: {
    200: {
      description: 'Dashboard KPI summary',
      schema: dashboardSummaryResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Super admin access required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/dashboard/revenue-series',
  summary: 'Get monthly revenue and bookings series',
  tags: ['Admin Dashboard'],
  security: [{ bearerAuth: [] }],
  request: {
    query: dashboardRevenueSeriesQuerySchema,
  },
  responses: {
    200: {
      description: 'Monthly revenue and bookings series',
      schema: dashboardRevenueSeriesResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Super admin access required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/dashboard/destination-bookings',
  summary: 'Get top destination bookings volume and share percentages',
  tags: ['Admin Dashboard'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Destination bookings distribution',
      schema: dashboardDestinationBookingsResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Super admin access required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/dashboard/lead-ratio',
  summary: 'Get lead to confirmed booking conversion ratio by destination',
  tags: ['Admin Dashboard'],
  security: [{ bearerAuth: [] }],
  request: {
    query: dashboardLeadRatioQuerySchema,
  },
  responses: {
    200: {
      description: 'Lead conversion ratio and insights',
      schema: dashboardLeadRatioResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Super admin access required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/audit-logs',
  summary: 'List paginated audit logs',
  tags: ['Admin Audit Logs'],
  security: [{ bearerAuth: [] }],
  request: {
    query: adminAuditLogQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated audit logs',
      schema: adminAuditLogsResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Super admin access required',
      schema: errorEnvelopeSchema,
    },
  },
})
