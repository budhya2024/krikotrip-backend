import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { slugSchema } from '@/shared/slug'

export const galleryAspectValues = ['landscape', 'portrait', 'wide'] as const
export const galleryAspectSchema = z.enum(galleryAspectValues)

export const publicGalleryCategorySchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  displayOrder: z.number().int(),
})

export const publicGalleryCategoriesResponseSchema = z.object({
  data: z.array(publicGalleryCategorySchema),
})

export const adminGalleryCategorySchema = publicGalleryCategorySchema.extend({
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminGalleryCategoriesResponseSchema = z.object({
  data: z.array(adminGalleryCategorySchema),
})

export const createGalleryCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  displayOrder: z.number().int().default(0),
})

export const updateGalleryCategoryBodySchema = createGalleryCategoryBodySchema

export const reorderGalleryCategoriesBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int(),
      }),
    )
    .min(1),
})

export const publicGalleryItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  location: z.string().nullable(),
  category: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
  }),
  imageMediaId: z.string().uuid(),
  imageUrl: z.string(),
  aspect: galleryAspectSchema,
  displayOrder: z.number().int(),
})

export const publicGalleryResponseSchema = z.object({
  data: z.array(publicGalleryItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const adminGalleryItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  location: z.string().nullable(),
  categoryId: z.string().uuid(),
  category: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
  }),
  imageMediaId: z.string().uuid(),
  imageUrl: z.string(),
  aspect: galleryAspectSchema,
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminGalleryResponseSchema = z.object({
  data: z.array(adminGalleryItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const adminGalleryDetailResponseSchema = z.object({
  data: adminGalleryItemSchema,
})

export const listPublicGalleryQuerySchema = z.object({
  category: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
})

export const listAdminGalleryQuerySchema = z.object({
  q: z.string().trim().optional(),
  categoryId: z.string().uuid().optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const createGalleryItemBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  location: z.string().trim().max(200).nullable().optional(),
  categoryId: z.string().uuid(),
  imageMediaId: z.string().uuid(),
  aspect: galleryAspectSchema.default('landscape'),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const updateGalleryItemBodySchema = createGalleryItemBodySchema

export const patchGalleryItemStatusBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderGalleryItemsBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int(),
      }),
    )
    .min(1),
})

export const galleryIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicGalleryCategory = z.infer<typeof publicGalleryCategorySchema>
export type AdminGalleryCategory = z.infer<typeof adminGalleryCategorySchema>
export type CreateGalleryCategoryInput = z.infer<typeof createGalleryCategoryBodySchema>
export type UpdateGalleryCategoryInput = z.infer<typeof updateGalleryCategoryBodySchema>
export type ReorderGalleryCategoriesInput = z.infer<typeof reorderGalleryCategoriesBodySchema>

export type PublicGalleryItem = z.infer<typeof publicGalleryItemSchema>
export type AdminGalleryItem = z.infer<typeof adminGalleryItemSchema>
export type CreateGalleryItemInput = z.infer<typeof createGalleryItemBodySchema>
export type UpdateGalleryItemInput = z.infer<typeof updateGalleryItemBodySchema>
export type ListPublicGalleryQuery = z.infer<typeof listPublicGalleryQuerySchema>
export type ListAdminGalleryQuery = z.infer<typeof listAdminGalleryQuerySchema>
export type ReorderGalleryItemsInput = z.infer<typeof reorderGalleryItemsBodySchema>

registerRoute({
  method: 'get',
  path: '/gallery',
  summary: 'List active gallery photos for customer site',
  tags: ['Gallery'],
  request: {
    query: listPublicGalleryQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated active gallery photos',
      schema: publicGalleryResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/gallery/categories',
  summary: 'List gallery categories for customer site',
  tags: ['Gallery'],
  responses: {
    200: {
      description: 'Gallery categories ordered by display order',
      schema: publicGalleryCategoriesResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/gallery/categories',
  summary: 'List all gallery categories (admin)',
  tags: ['Admin Gallery'],
  responses: {
    200: {
      description: 'List of gallery categories',
      schema: adminGalleryCategoriesResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/gallery/categories',
  summary: 'Create gallery category (admin)',
  tags: ['Admin Gallery'],
  request: {
    body: createGalleryCategoryBodySchema,
  },
  responses: {
    201: {
      description: 'Gallery category created',
      schema: z.object({ data: adminGalleryCategorySchema }),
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
  method: 'put',
  path: '/admin/gallery/categories/reorder',
  summary: 'Reorder gallery categories (admin)',
  tags: ['Admin Gallery'],
  request: {
    body: reorderGalleryCategoriesBodySchema,
  },
  responses: {
    200: {
      description: 'Gallery categories reordered',
      schema: z.object({ data: z.object({ success: z.boolean() }) }),
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/gallery/categories/{id}',
  summary: 'Update gallery category (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
    body: updateGalleryCategoryBodySchema,
  },
  responses: {
    200: {
      description: 'Gallery category updated',
      schema: z.object({ data: adminGalleryCategorySchema }),
    },
    404: {
      description: 'Gallery category not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/gallery/categories/{id}',
  summary: 'Delete gallery category (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
  },
  responses: {
    204: {
      description: 'Gallery category deleted',
    },
    404: {
      description: 'Gallery category not found',
      schema: errorEnvelopeSchema,
    },
    400: {
      description: 'Cannot delete category with associated items',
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
  path: '/admin/gallery',
  summary: 'List all gallery photos (admin)',
  tags: ['Admin Gallery'],
  request: {
    query: listAdminGalleryQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated gallery photos',
      schema: adminGalleryResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/gallery',
  summary: 'Create gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: {
    body: createGalleryItemBodySchema,
  },
  responses: {
    201: {
      description: 'Gallery photo created',
      schema: adminGalleryDetailResponseSchema,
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
  method: 'put',
  path: '/admin/gallery/reorder',
  summary: 'Reorder gallery photos (admin)',
  tags: ['Admin Gallery'],
  request: {
    body: reorderGalleryItemsBodySchema,
  },
  responses: {
    200: {
      description: 'Gallery photos reordered',
      schema: z.object({ data: z.object({ success: z.boolean() }) }),
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/gallery/{id}',
  summary: 'Get gallery photo detail (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
  },
  responses: {
    200: {
      description: 'Gallery photo detail',
      schema: adminGalleryDetailResponseSchema,
    },
    404: {
      description: 'Gallery photo not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/gallery/{id}',
  summary: 'Update gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
    body: updateGalleryItemBodySchema,
  },
  responses: {
    200: {
      description: 'Gallery photo updated',
      schema: adminGalleryDetailResponseSchema,
    },
    404: {
      description: 'Gallery photo not found',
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
  path: '/admin/gallery/{id}/status',
  summary: 'Toggle gallery photo active status (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
    body: patchGalleryItemStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Gallery photo status updated',
      schema: adminGalleryDetailResponseSchema,
    },
    404: {
      description: 'Gallery photo not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/gallery/{id}',
  summary: 'Delete gallery photo (admin)',
  tags: ['Admin Gallery'],
  request: {
    params: galleryIdParamSchema,
  },
  responses: {
    204: {
      description: 'Gallery photo deleted',
    },
    404: {
      description: 'Gallery photo not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})
