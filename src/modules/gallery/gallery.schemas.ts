import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

const optionalTextSchema = z.string().trim().max(200).nullable().optional()

const paginationMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
})

export const publicGalleryItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string().nullable(),
  location: z.string().nullable(),
  imageMediaId: z.string().uuid(),
  imageUrl: z.string(),
})

export const publicGalleryResponseSchema = z.object({
  data: z.array(publicGalleryItemSchema),
  meta: paginationMetaSchema,
})

export const adminGalleryItemSchema = publicGalleryItemSchema.extend({
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminGalleryResponseSchema = z.object({
  data: z.array(adminGalleryItemSchema),
  meta: paginationMetaSchema,
})

export const adminGalleryDetailResponseSchema = z.object({
  data: adminGalleryItemSchema,
})

export const listPublicGalleryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
})

export const listAdminGalleryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
})

export const saveGalleryItemBodySchema = z.object({
  imageMediaId: z.string().uuid(),
  title: optionalTextSchema,
  location: optionalTextSchema,
  isActive: z.boolean().default(true),
})

export const patchGalleryItemStatusBodySchema = z.object({
  isActive: z.boolean(),
})

export const galleryIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicGalleryItem = z.infer<typeof publicGalleryItemSchema>
export type AdminGalleryItem = z.infer<typeof adminGalleryItemSchema>
export type SaveGalleryItemInput = z.infer<typeof saveGalleryItemBodySchema>
export type ListPublicGalleryQuery = z.infer<typeof listPublicGalleryQuerySchema>
export type ListAdminGalleryQuery = z.infer<typeof listAdminGalleryQuerySchema>

const unauthorized = { description: 'Unauthorized', schema: errorEnvelopeSchema }
const notFound = { description: 'Gallery photo not found', schema: errorEnvelopeSchema }

registerRoute({
  method: 'get',
  path: '/gallery',
  summary: 'List visible gallery photos for the customer site, newest first',
  tags: ['Gallery'],
  request: { query: listPublicGalleryQuerySchema },
  responses: {
    200: { description: 'Paginated visible gallery photos', schema: publicGalleryResponseSchema },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/gallery',
  summary: 'List gallery photos (admin), newest first',
  tags: ['Admin Gallery'],
  request: { query: listAdminGalleryQuerySchema },
  responses: {
    200: { description: 'Paginated gallery photos', schema: adminGalleryResponseSchema },
    401: unauthorized,
  },
})

registerRoute({
  method: 'post',
  path: '/admin/gallery',
  summary: 'Add a gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: { body: saveGalleryItemBodySchema },
  responses: {
    201: { description: 'Gallery photo added', schema: adminGalleryDetailResponseSchema },
    400: { description: 'Validation error', schema: errorEnvelopeSchema },
    401: unauthorized,
  },
})

registerRoute({
  method: 'get',
  path: '/admin/gallery/{id}',
  summary: 'Get a gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: { params: galleryIdParamSchema },
  responses: {
    200: { description: 'Gallery photo', schema: adminGalleryDetailResponseSchema },
    401: unauthorized,
    404: notFound,
  },
})

registerRoute({
  method: 'put',
  path: '/admin/gallery/{id}',
  summary: 'Update a gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: { params: galleryIdParamSchema, body: saveGalleryItemBodySchema },
  responses: {
    200: { description: 'Gallery photo updated', schema: adminGalleryDetailResponseSchema },
    401: unauthorized,
    404: notFound,
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/gallery/{id}/status',
  summary: 'Show or hide a gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: { params: galleryIdParamSchema, body: patchGalleryItemStatusBodySchema },
  responses: {
    200: { description: 'Gallery photo visibility updated', schema: adminGalleryDetailResponseSchema },
    401: unauthorized,
    404: notFound,
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/gallery/{id}',
  summary: 'Delete a gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: { params: galleryIdParamSchema },
  responses: {
    204: { description: 'Gallery photo deleted' },
    401: unauthorized,
    404: notFound,
  },
})
