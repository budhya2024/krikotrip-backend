import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const reviewStatusSchema = z.enum(['pending', 'approved', 'hidden'])

export const reviewTripTypeSchema = z.enum(['couple', 'family', 'friends', 'solo'])

export const reviewCreatedBySchema = z.enum(['customer', 'admin'])

export const createReviewBodySchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(10, 'Write at least 10 characters').max(4000),
  title: z.string().trim().max(200).optional().nullable(),
  tripType: reviewTripTypeSchema.optional().nullable(),
  authorLocation: z.string().trim().max(150).optional().nullable(),
})

export const packageReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  rating: z.coerce.number().int().min(1).max(5).optional(),
})

export const testimonialsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(30).default(10),
})

export const adminReviewsQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  destinationId: z.string().uuid().optional(),
  packageId: z.string().uuid().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  status: reviewStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const adminCreateReviewBodySchema = z.object({
  packageId: z.string().uuid(),
  authorName: z.string().min(1).max(150),
  authorLocation: z.string().max(150).optional().nullable(),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().min(5).max(4000),
  title: z.string().max(200).optional().nullable(),
  tripType: reviewTripTypeSchema.optional().nullable(),
  status: reviewStatusSchema.default('approved'),
  showOnPackage: z.boolean().default(true),
  showOnHome: z.boolean().default(false),
  verifiedBooking: z.boolean().default(false),
})

export const updateReviewStatusBodySchema = z.object({
  status: reviewStatusSchema,
  showOnPackage: z.boolean().optional(),
  showOnHome: z.boolean().optional(),
})

export const replyReviewBodySchema = z.object({
  reply: z.string().max(4000),
})

export const publicReviewItemSchema = z.object({
  id: z.string().uuid(),
  packageId: z.string().uuid(),
  authorName: z.string(),
  authorLocation: z.string().nullable(),
  authorAvatarUrl: z.string().nullable(),
  tripType: reviewTripTypeSchema.nullable(),
  title: z.string().nullable(),
  comment: z.string(),
  rating: z.number().int(),
  helpfulCount: z.number().int(),
  verifiedBooking: z.boolean(),
  adminReply: z.string().nullable(),
  adminRepliedAt: z.string().nullable(),
  createdAt: z.string(),
  hasVotedHelpful: z.boolean().optional(),
})

export const packageReviewsSummarySchema = z.object({
  ratingAvg: z.string(),
  reviewsCount: z.number().int(),
  ratingDistribution: z.record(z.string(), z.number()),
})

export const packageReviewsResponseSchema = z.object({
  data: z.array(publicReviewItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
  summary: packageReviewsSummarySchema,
})

export const testimonialItemSchema = z.object({
  id: z.string().uuid(),
  packageId: z.string().uuid(),
  packageTitle: z.string(),
  packageSlug: z.string(),
  destinationName: z.string().nullable(),
  authorName: z.string(),
  authorLocation: z.string().nullable(),
  authorAvatarUrl: z.string().nullable(),
  rating: z.number().int(),
  comment: z.string(),
  title: z.string().nullable(),
  tripType: reviewTripTypeSchema.nullable(),
  verifiedBooking: z.boolean(),
  createdAt: z.string(),
})

export const testimonialsResponseSchema = z.object({
  data: z.array(testimonialItemSchema),
})

export const reviewHelpfulResponseSchema = z.object({
  data: z.object({
    helpful: z.boolean(),
    helpfulCount: z.number().int(),
  }),
})

export const reviewCreatedResponseSchema = z.object({
  data: publicReviewItemSchema,
  status: reviewStatusSchema,
  message: z.string(),
})

export const adminReviewItemSchema = z.object({
  id: z.string().uuid(),
  packageId: z.string().uuid(),
  packageTitle: z.string(),
  packageSlug: z.string(),
  destinationName: z.string().nullable(),
  customerUserId: z.string().uuid().nullable(),
  enquiryId: z.string().uuid().nullable(),
  authorName: z.string(),
  authorLocation: z.string().nullable(),
  authorAvatarUrl: z.string().nullable(),
  tripType: reviewTripTypeSchema.nullable(),
  title: z.string().nullable(),
  comment: z.string(),
  rating: z.number().int(),
  status: reviewStatusSchema,
  showOnPackage: z.boolean(),
  showOnHome: z.boolean(),
  verifiedBooking: z.boolean(),
  adminReply: z.string().nullable(),
  adminRepliedAt: z.string().nullable(),
  helpfulCount: z.number().int(),
  createdBy: reviewCreatedBySchema,
  allowedTransitions: z.array(reviewStatusSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminReviewsListResponseSchema = z.object({
  data: z.array(adminReviewItemSchema),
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

export const adminReviewDetailResponseSchema = z.object({
  data: adminReviewItemSchema,
})

registerRoute({
  method: 'get',
  path: '/packages/{slug}/reviews',
  summary: 'List approved reviews and aggregate summary for a tour package',
  tags: ['Reviews'],
  request: {
    params: z.object({
      slug: z.string(),
    }),
    query: z.object({
      page: z.coerce.number().int().min(1).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      rating: z.coerce.number().int().min(1).max(5).optional(),
    }),
  },
  responses: {
    200: {
      description: 'Package reviews with rating summary',
      schema: packageReviewsResponseSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/packages/{slug}/reviews',
  summary: 'Submit a new customer review for a tour package',
  tags: ['Reviews'],
  request: {
    params: z.object({
      slug: z.string(),
    }),
    body: createReviewBodySchema,
  },
  responses: {
    201: {
      description: 'Review submitted successfully',
      schema: reviewCreatedResponseSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
    409: {
      description: 'Duplicate review for package',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/reviews/{id}/helpful',
  summary: 'Toggle helpful vote on a review',
  tags: ['Reviews'],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: 'Helpful vote toggled',
      schema: reviewHelpfulResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Review not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/testimonials',
  summary: 'List featured testimonials for home page',
  tags: ['Reviews'],
  request: {
    query: z.object({
      limit: z.coerce.number().int().min(1).max(50).optional(),
    }),
  },
  responses: {
    200: {
      description: 'Testimonials list',
      schema: testimonialsResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/reviews',
  summary: 'List reviews with filters and facets for super admin',
  tags: ['Reviews'],
  request: {
    query: z.object({
      q: z.string().optional(),
      destinationId: z.string().uuid().optional(),
      packageId: z.string().uuid().optional(),
      rating: z.coerce.number().int().min(1).max(5).optional(),
      status: reviewStatusSchema.optional(),
      page: z.coerce.number().int().min(1).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    }),
  },
  responses: {
    200: {
      description: 'Admin reviews list',
      schema: adminReviewsListResponseSchema,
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
  path: '/admin/reviews/{id}',
  summary: 'Get review detail for super admin',
  tags: ['Reviews'],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: 'Admin review detail',
      schema: adminReviewDetailResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Review not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/reviews',
  summary: 'Create a review as super admin',
  tags: ['Reviews'],
  request: {
    body: adminCreateReviewBodySchema,
  },
  responses: {
    201: {
      description: 'Review created',
      schema: adminReviewDetailResponseSchema,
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
  method: 'patch',
  path: '/admin/reviews/{id}/status',
  summary: 'Update review moderation status and display settings',
  tags: ['Reviews'],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
    body: updateReviewStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Review status updated',
      schema: adminReviewDetailResponseSchema,
    },
    400: {
      description: 'Validation error or invalid status transition',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Review not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/reviews/{id}/reply',
  summary: 'Set or update admin reply on a review',
  tags: ['Reviews'],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
    body: replyReviewBodySchema,
  },
  responses: {
    200: {
      description: 'Admin reply saved',
      schema: adminReviewDetailResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Review not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/reviews/{id}',
  summary: 'Soft delete a review',
  tags: ['Reviews'],
  request: {
    params: z.object({
      id: z.string().uuid(),
    }),
  },
  responses: {
    200: {
      description: 'Review deleted',
      schema: z.object({ success: z.boolean() }),
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Review not found',
      schema: errorEnvelopeSchema,
    },
  },
})
