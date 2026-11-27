import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const publicVideoSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  destinationId: z.string().uuid().nullable(),
  destinationName: z.string().nullable(),
  videoUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  durationSeconds: z.number().int().nullable(),
  viewsLabel: z.string().nullable(),
  displayOrder: z.number().int(),
})

export const publicVideosResponseSchema = z.object({
  data: z.array(publicVideoSchema),
})

export const adminVideoSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  destinationId: z.string().uuid().nullable(),
  destinationName: z.string().nullable(),
  videoMediaId: z.string().uuid().nullable(),
  videoUrl: z.string().nullable(),
  thumbnailMediaId: z.string().uuid().nullable(),
  thumbnailUrl: z.string().nullable(),
  durationSeconds: z.number().int().nullable(),
  viewsLabel: z.string().nullable(),
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminVideosResponseSchema = z.object({
  data: z.array(adminVideoSchema),
})

export const adminVideoDetailResponseSchema = z.object({
  data: adminVideoSchema,
})

const httpsMediaUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .url()
  .refine((value) => value.startsWith('https://'), 'Must be an https:// URL')

export const createVideoBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  destinationId: z.string().uuid().nullable().optional(),
  videoMediaId: z.string().uuid().nullable().optional(),
  videoUrl: httpsMediaUrlSchema.nullable().optional(),
  thumbnailMediaId: z.string().uuid().nullable().optional(),
  thumbnailUrl: httpsMediaUrlSchema.nullable().optional(),
  durationSeconds: z.number().int().positive().nullable().optional(),
  viewsLabel: z.string().trim().max(100).nullable().optional(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const updateVideoBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  destinationId: z.string().uuid().nullable().optional(),
  videoMediaId: z.string().uuid().nullable().optional(),
  videoUrl: httpsMediaUrlSchema.nullable().optional(),
  thumbnailMediaId: z.string().uuid().nullable().optional(),
  thumbnailUrl: httpsMediaUrlSchema.nullable().optional(),
  durationSeconds: z.number().int().positive().nullable().optional(),
  viewsLabel: z.string().trim().max(100).nullable().optional(),
  displayOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
})

export const toggleVideoActiveBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderVideosBodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
})

export const videoIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicVideo = z.infer<typeof publicVideoSchema>
export type AdminVideo = z.infer<typeof adminVideoSchema>
export type CreateVideoInput = z.infer<typeof createVideoBodySchema>
export type UpdateVideoInput = z.infer<typeof updateVideoBodySchema>
export type ReorderVideosInput = z.infer<typeof reorderVideosBodySchema>

registerRoute({
  method: 'get',
  path: '/videos',
  summary: 'List active trending travel videos',
  tags: ['Videos'],
  responses: {
    200: {
      description: 'Active trending videos',
      schema: publicVideosResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/videos',
  summary: 'List all trending videos (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'List of trending videos',
      schema: adminVideosResponseSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/videos',
  summary: 'Create trending video (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createVideoBodySchema,
  },
  responses: {
    201: {
      description: 'Video created',
      schema: adminVideoDetailResponseSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/videos/:id',
  summary: 'Get trending video detail (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    params: videoIdParamSchema,
  },
  responses: {
    200: {
      description: 'Video detail',
      schema: adminVideoDetailResponseSchema,
    },
    404: {
      description: 'Video not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/videos/:id',
  summary: 'Update trending video (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    params: videoIdParamSchema,
    body: updateVideoBodySchema,
  },
  responses: {
    200: {
      description: 'Video updated',
      schema: adminVideoDetailResponseSchema,
    },
    404: {
      description: 'Video not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/videos/:id/status',
  summary: 'Toggle video active status (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    params: videoIdParamSchema,
    body: toggleVideoActiveBodySchema,
  },
  responses: {
    200: {
      description: 'Video status updated',
      schema: adminVideoDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/videos/reorder',
  summary: 'Reorder trending videos (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    body: reorderVideosBodySchema,
  },
  responses: {
    200: {
      description: 'Videos reordered',
      schema: adminVideosResponseSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/videos/:id',
  summary: 'Delete trending video (admin)',
  tags: ['Admin Videos'],
  security: [{ bearerAuth: [] }],
  request: {
    params: videoIdParamSchema,
  },
  responses: {
    204: {
      description: 'Video deleted',
    },
  },
})
