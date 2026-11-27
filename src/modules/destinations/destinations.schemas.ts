import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { slugSchema } from '@/shared/slug'

export const publicDestinationSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  region: z.string(),
  country: z.string(),
  continent: z.string(),
  summary: z.string().nullable(),
  heroImageUrl: z.string().nullable(),
  activitiesLabel: z.string().nullable(),
  isFeatured: z.boolean(),
  displayOrder: z.number().int(),
  packageCount: z.number().int(),
})

export const publicDestinationsResponseSchema = z.object({
  data: z.array(publicDestinationSchema),
})

export const listPublicDestinationsQuerySchema = z.object({
  featured: z.enum(['true', 'false']).optional(),
})

export const adminDestinationSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  region: z.string(),
  country: z.string(),
  continent: z.string(),
  summary: z.string().nullable(),
  heroMediaId: z.string().uuid().nullable(),
  heroImageUrl: z.string().nullable(),
  activitiesLabel: z.string().nullable(),
  isFeatured: z.boolean(),
  isVendorTerritory: z.boolean(),
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminDestinationsResponseSchema = z.object({
  data: z.array(adminDestinationSchema),
})

export const adminDestinationDetailResponseSchema = z.object({
  data: adminDestinationSchema,
})

export const createDestinationBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  region: z.string().trim().min(1).max(100),
  country: z.string().trim().min(1).max(100).default('India'),
  continent: z.string().trim().min(1).max(100).default('Asia'),
  summary: z.string().trim().max(1000).nullable().optional(),
  heroMediaId: z.string().uuid().nullable().optional(),
  activitiesLabel: z.string().trim().max(100).nullable().optional(),
  isFeatured: z.boolean().default(false),
  isVendorTerritory: z.boolean().default(false),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const updateDestinationBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  region: z.string().trim().min(1).max(100),
  country: z.string().trim().min(1).max(100).default('India'),
  continent: z.string().trim().min(1).max(100).default('Asia'),
  summary: z.string().trim().max(1000).nullable().optional(),
  heroMediaId: z.string().uuid().nullable().optional(),
  activitiesLabel: z.string().trim().max(100).nullable().optional(),
  isFeatured: z.boolean().default(false),
  isVendorTerritory: z.boolean().default(false),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const toggleDestinationActiveBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderDestinationsBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int(),
      }),
    )
    .min(1),
})

export const destinationIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicDestination = z.infer<typeof publicDestinationSchema>
export type AdminDestination = z.infer<typeof adminDestinationSchema>
export type CreateDestinationInput = z.infer<typeof createDestinationBodySchema>
export type UpdateDestinationInput = z.infer<typeof updateDestinationBodySchema>
export type ToggleDestinationActiveInput = z.infer<typeof toggleDestinationActiveBodySchema>
export type ReorderDestinationsInput = z.infer<typeof reorderDestinationsBodySchema>

registerRoute({
  method: 'get',
  path: '/destinations',
  summary: 'List active destinations for customer site',
  tags: ['Destinations'],
  request: {
    query: listPublicDestinationsQuerySchema,
  },
  responses: {
    200: {
      description: 'List of active destinations',
      schema: publicDestinationsResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/destinations',
  summary: 'List all destinations for admin',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'List of destinations',
      schema: adminDestinationsResponseSchema,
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
  method: 'post',
  path: '/admin/destinations',
  summary: 'Create a new destination',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createDestinationBodySchema,
  },
  responses: {
    201: {
      description: 'Destination created',
      schema: adminDestinationDetailResponseSchema,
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
  path: '/admin/destinations/{id}',
  summary: 'Get destination by id',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    params: destinationIdParamSchema,
  },
  responses: {
    200: {
      description: 'Destination detail',
      schema: adminDestinationDetailResponseSchema,
    },
    404: {
      description: 'Destination not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/destinations/{id}',
  summary: 'Update destination',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    params: destinationIdParamSchema,
    body: updateDestinationBodySchema,
  },
  responses: {
    200: {
      description: 'Destination updated',
      schema: adminDestinationDetailResponseSchema,
    },
    404: {
      description: 'Destination not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/destinations/{id}',
  summary: 'Soft delete destination',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    params: destinationIdParamSchema,
  },
  responses: {
    200: {
      description: 'Destination deleted',
    },
    404: {
      description: 'Destination not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/destinations/{id}/active',
  summary: 'Toggle destination active state',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    params: destinationIdParamSchema,
    body: toggleDestinationActiveBodySchema,
  },
  responses: {
    200: {
      description: 'Destination active state updated',
      schema: adminDestinationDetailResponseSchema,
    },
    404: {
      description: 'Destination not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/destinations/order',
  summary: 'Reorder destinations',
  tags: ['Admin Destinations'],
  security: [{ bearerAuth: [] }],
  request: {
    body: reorderDestinationsBodySchema,
  },
  responses: {
    200: {
      description: 'Destinations reordered',
    },
  },
})
