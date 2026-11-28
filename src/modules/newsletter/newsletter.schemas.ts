import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const subscribeNewsletterSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  source: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,50}$/, 'Source must be lowercase letters, digits or underscores')
    .optional(),
  honeypot: z.string().optional(),
})

export const unsubscribeNewsletterSchema = z.object({
  token: z.string().trim().regex(/^[a-f0-9]{48}$/, 'Invalid unsubscribe link'),
})

export const newsletterSubscriberStatusValues = ['subscribed', 'unsubscribed'] as const
export const newsletterSubscriberStatusSchema = z.enum(newsletterSubscriberStatusValues)

export const newsletterSubscriberItemSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  status: newsletterSubscriberStatusSchema,
  source: z.string().nullable(),
  subscribedAt: z.string().datetime(),
  unsubscribedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})

export const listNewsletterSubscribersQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.enum([...newsletterSubscriberStatusValues, 'all']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export type NewsletterStatusFilter = z.infer<typeof listNewsletterSubscribersQuerySchema>['status']

export const exportNewsletterCsvQuerySchema = z.object({
  status: z.enum([...newsletterSubscriberStatusValues, 'all']).optional(),
})

export const newsletterSuccessResponseSchema = z.object({
  data: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
})

export const newsletterSubscriberListResponseSchema = z.object({
  data: z.array(newsletterSubscriberItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

registerRoute({
  method: 'post',
  path: '/newsletter/subscriptions',
  tags: ['Newsletter'],
  summary: 'Subscribe to newsletter from public site',
  request: {
    body: subscribeNewsletterSchema,
  },
  responses: {
    200: {
      description: 'Subscription acknowledged',
      schema: newsletterSuccessResponseSchema,
    },
    400: {
      description: 'Validation failed',
      schema: errorEnvelopeSchema,
    },
    429: {
      description: 'Rate limit exceeded',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/newsletter/unsubscribe',
  tags: ['Newsletter'],
  summary: 'Unsubscribe from newsletter',
  request: {
    body: unsubscribeNewsletterSchema,
  },
  responses: {
    200: {
      description: 'Unsubscription acknowledged',
      schema: newsletterSuccessResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/newsletter-subscribers',
  tags: ['Admin Newsletter'],
  summary: 'List newsletter subscribers',
  request: {
    query: listNewsletterSubscribersQuerySchema,
  },
  responses: {
    200: {
      description: 'Newsletter subscribers list',
      schema: newsletterSubscriberListResponseSchema,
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
  path: '/admin/newsletter-subscribers/export.csv',
  tags: ['Admin Newsletter'],
  summary: 'Export subscribers as CSV',
  request: {
    query: exportNewsletterCsvQuerySchema,
  },
  responses: {
    200: {
      description: 'CSV file download',
      schema: z.object({
        data: z.string(),
      }),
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
