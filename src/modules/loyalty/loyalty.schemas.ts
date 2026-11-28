import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const loyaltyTierValues = [
  'silver_explorer',
  'gold_explorer',
  'platinum_elite',
] as const

export const loyaltyTierSchema = z.enum(loyaltyTierValues)

export const loyaltyEntryTypeValues = [
  'reserve',
  'release',
  'commit',
  'earn',
  'adjust',
  'expire',
] as const

export const loyaltyEntryTypeSchema = z.enum(loyaltyEntryTypeValues)

export const loyaltyTransactionItemSchema = z.object({
  id: z.string().uuid(),
  customerUserId: z.string().uuid(),
  enquiryId: z.string().uuid().nullable(),
  enquiryReference: z.string().nullable(),
  entryType: loyaltyEntryTypeSchema,
  points: z.number().int(),
  balanceAfter: z.number().int(),
  note: z.string().nullable(),
  createdByUserId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
})

export const loyaltyTransactionsResponseSchema = z.object({
  data: z.array(loyaltyTransactionItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const adminCustomerItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  pointsBalance: z.number().int(),
  pointsLifetime: z.number().int(),
  tier: loyaltyTierSchema,
  totalBookings: z.number().int(),
  createdAt: z.string().datetime(),
})

export const adminCustomersResponseSchema = z.object({
  data: z.array(adminCustomerItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const adminCustomerDetailSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  bio: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  marketingOptIn: z.boolean(),
  pointsBalance: z.number().int(),
  pointsLifetime: z.number().int(),
  tier: loyaltyTierSchema,
  totalBookings: z.number().int(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  recentTransactions: z.array(loyaltyTransactionItemSchema),
  recentBookings: z.array(
    z.object({
      id: z.string().uuid(),
      reference: z.string(),
      packageTitle: z.string().nullable(),
      status: z.enum(['new', 'pending', 'in_progress', 'confirmed', 'completed', 'cancelled']),
      finalPricePaise: z.number().int().nullable(),
      estimatePaise: z.number().int().nullable(),
      createdAt: z.string().datetime(),
    }),
  ),
})

export const adminCustomerDetailResponseSchema = z.object({
  data: adminCustomerDetailSchema,
})

export const loyaltyAdjustmentSchema = z.object({
  points: z.coerce
    .number()
    .int()
    .min(-1_000_000)
    .max(1_000_000)
    .refine((points) => points !== 0, 'Enter a non-zero number of points'),
  note: z.string().trim().min(1).max(500),
})

export const listCustomersQuerySchema = z.object({
  q: z.string().trim().optional(),
  tier: z.enum(['all', ...loyaltyTierValues]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const listLoyaltyTransactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const customerUserIdParamSchema = z.object({
  userId: z.string().uuid(),
})

registerRoute({
  method: 'get',
  path: '/me/loyalty/transactions',
  tags: ['Customer Account'],
  summary: 'List customer loyalty points ledger transactions',
  request: {
    query: listLoyaltyTransactionsQuerySchema,
  },
  responses: {
    200: {
      description: 'Loyalty ledger transactions',
      schema: loyaltyTransactionsResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/customers',
  tags: ['Admin Customers'],
  summary: 'List customers with loyalty summaries and search filters',
  request: {
    query: listCustomersQuerySchema,
  },
  responses: {
    200: {
      description: 'Customers list',
      schema: adminCustomersResponseSchema,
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
  path: '/admin/customers/{userId}',
  tags: ['Admin Customers'],
  summary: 'Get customer detail with loyalty ledger history',
  request: {
    params: customerUserIdParamSchema,
  },
  responses: {
    200: {
      description: 'Customer detail',
      schema: adminCustomerDetailResponseSchema,
    },
    404: {
      description: 'Customer not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/customers/{userId}/loyalty-adjustments',
  tags: ['Admin Customers'],
  summary: 'Adjust customer loyalty points balance',
  request: {
    params: customerUserIdParamSchema,
    body: loyaltyAdjustmentSchema,
  },
  responses: {
    200: {
      description: 'Updated customer detail after loyalty adjustment',
      schema: adminCustomerDetailResponseSchema,
    },
    400: {
      description: 'Invalid adjustment amount or negative balance result',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Customer not found',
      schema: errorEnvelopeSchema,
    },
  },
})
