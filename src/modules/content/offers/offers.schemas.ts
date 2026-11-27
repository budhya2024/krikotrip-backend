import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { env } from '@/config/env'
import { safeLinkUrlSchema } from '@/shared/link-url'

export const publicOfferSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  badgeLabel: z.string().nullable(),
  photoUrl: z.string().nullable(),
  photoMediaId: z.string().uuid(),
  linkUrl: z.string(),
  validFrom: z.string().nullable(),
  validUntil: z.string().nullable(),
  displayOrder: z.number().int(),
})

export const publicOffersResponseSchema = z.object({
  data: z.array(publicOfferSchema),
})

export const adminOfferSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  badgeLabel: z.string().nullable(),
  photoMediaId: z.string().uuid(),
  photoUrl: z.string().nullable(),
  linkUrl: z.string(),
  validFrom: z.string().nullable(),
  validUntil: z.string().nullable(),
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminOffersResponseSchema = z.object({
  data: z.array(adminOfferSchema),
})

export const adminOfferDetailResponseSchema = z.object({
  data: adminOfferSchema,
})

const offerLinkUrlSchema = safeLinkUrlSchema(new Set(env.SAFE_LINK_HOSTS))

const validDateRange = (input: { validFrom?: string | null | undefined; validUntil?: string | null | undefined }) =>
  !input.validFrom || !input.validUntil || input.validUntil >= input.validFrom

const dateRangeIssue = { message: 'Valid until must be on or after valid from', path: ['validUntil'] }

export const createOfferBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  badgeLabel: z.string().trim().max(100).nullable().optional(),
  photoMediaId: z.string().uuid(),
  linkUrl: offerLinkUrlSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
}).refine(validDateRange, dateRangeIssue)


export const updateOfferBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  badgeLabel: z.string().trim().max(100).nullable().optional(),
  photoMediaId: z.string().uuid().optional(),
  linkUrl: offerLinkUrlSchema.optional(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  displayOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
}).refine(validDateRange, dateRangeIssue)


export const toggleOfferActiveBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderOffersBodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
})

export const offerIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicOffer = z.infer<typeof publicOfferSchema>
export type AdminOffer = z.infer<typeof adminOfferSchema>
export type CreateOfferInput = z.infer<typeof createOfferBodySchema>
export type UpdateOfferInput = z.infer<typeof updateOfferBodySchema>
export type ReorderOffersInput = z.infer<typeof reorderOffersBodySchema>

registerRoute({
  method: 'get',
  path: '/offers',
  summary: 'List active promotional offers for customer site',
  tags: ['Offers'],
  responses: {
    200: {
      description: 'Active offers within validity window',
      schema: publicOffersResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/offers',
  summary: 'List all promotional offers (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'List of offers',
      schema: adminOffersResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/offers',
  summary: 'Create promotional offer (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createOfferBodySchema,
  },
  responses: {
    201: {
      description: 'Offer created',
      schema: adminOfferDetailResponseSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/offers/:id',
  summary: 'Get offer detail (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    params: offerIdParamSchema,
  },
  responses: {
    200: {
      description: 'Offer detail',
      schema: adminOfferDetailResponseSchema,
    },
    404: {
      description: 'Offer not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/offers/:id',
  summary: 'Update offer (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    params: offerIdParamSchema,
    body: updateOfferBodySchema,
  },
  responses: {
    200: {
      description: 'Offer updated',
      schema: adminOfferDetailResponseSchema,
    },
    404: {
      description: 'Offer not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/offers/:id/status',
  summary: 'Toggle offer active status (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    params: offerIdParamSchema,
    body: toggleOfferActiveBodySchema,
  },
  responses: {
    200: {
      description: 'Offer status updated',
      schema: adminOfferDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/offers/reorder',
  summary: 'Reorder offers (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    body: reorderOffersBodySchema,
  },
  responses: {
    200: {
      description: 'Offers reordered',
      schema: adminOffersResponseSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/offers/:id',
  summary: 'Delete offer (admin)',
  tags: ['Admin Offers'],
  security: [{ bearerAuth: [] }],
  request: {
    params: offerIdParamSchema,
  },
  responses: {
    204: {
      description: 'Offer deleted',
    },
  },
})
