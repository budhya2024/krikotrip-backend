import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { httpsUrlSchema } from '@/shared/link-url'
import { slugSchema } from '@/shared/slug'

export const blogStatusValues = ['draft', 'scheduled', 'published'] as const
export const blogStatusSchema = z.enum(blogStatusValues)

export const publicBlogCategorySchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  displayOrder: z.number().int(),
  postCount: z.number().int().optional(),
})

export const publicBlogCategoriesResponseSchema = z.object({
  data: z.array(publicBlogCategorySchema),
})

export const adminBlogCategorySchema = publicBlogCategorySchema.extend({
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminBlogCategoriesResponseSchema = z.object({
  data: z.array(adminBlogCategorySchema),
})

export const createBlogCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  displayOrder: z.number().int().default(0),
})

export const updateBlogCategoryBodySchema = createBlogCategoryBodySchema

export const reorderBlogCategoriesBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int(),
      }),
    )
    .min(1),
})

export const blogAuthorSchema = z.object({
  name: z.string(),
  role: z.string(),
  avatarUrl: z.string().nullable(),
})

export const publicBlogListItemSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  excerpt: z.string(),
  coverUrl: z.string(),
  coverAlt: z.string().nullable(),
  category: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
  }),
  destination: z
    .object({
      id: z.string().uuid(),
      slug: z.string(),
      name: z.string(),
    })
    .nullable(),
  locationLabel: z.string().nullable(),
  badgeLabel: z.string().nullable(),
  tags: z.array(z.string()),
  author: blogAuthorSchema,
  readTimeMinutes: z.number().int(),
  publishedAt: z.string().nullable(),
  viewsCount: z.number().int(),
})

export const publicBlogDetailSchema = publicBlogListItemSchema.extend({
  contentMarkdown: z.string(),
  seoTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
  canonicalUrl: z.string().nullable(),
  focusKeywords: z.array(z.string()),
})

export const publicBlogsResponseSchema = z.object({
  data: z.array(publicBlogListItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const publicBlogDetailResponseSchema = z.object({
  data: publicBlogDetailSchema,
  related: z.array(publicBlogListItemSchema),
  recent: z.array(publicBlogListItemSchema),
})

export const blogViewPingResponseSchema = z.object({
  data: z.object({
    success: z.boolean(),
    viewsCount: z.number().int(),
  }),
})

export const listPublicBlogsQuerySchema = z.object({
  category: z.string().trim().optional(),
  tag: z.string().trim().optional(),
  destinationId: z.string().uuid().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(8),
})

export const blogSlugParamSchema = z.object({
  slug: z.string().trim().min(1),
})

export const blogIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const adminBlogListItemSchema = publicBlogListItemSchema.extend({
  status: blogStatusSchema,
  categoryId: z.string().uuid(),
  destinationId: z.string().uuid().nullable(),
  coverMediaId: z.string().uuid(),
  authorAvatarMediaId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminBlogDetailSchema = publicBlogDetailSchema.extend({
  status: blogStatusSchema,
  categoryId: z.string().uuid(),
  destinationId: z.string().uuid().nullable(),
  coverMediaId: z.string().uuid(),
  authorAvatarMediaId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminBlogsResponseSchema = z.object({
  data: z.array(adminBlogListItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const adminBlogDetailResponseSchema = z.object({
  data: adminBlogDetailSchema,
})

export const listAdminBlogsQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: blogStatusSchema.optional(),
  categoryId: z.string().uuid().optional(),
  destinationId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
})

export const createBlogPostBodySchema = z.object({
  title: z.string().trim().min(1).max(300),
  slug: slugSchema.optional(),
  excerpt: z.string().trim().min(1).max(1000),
  contentMarkdown: z.string().trim().min(1),
  coverMediaId: z.string().uuid(),
  coverAlt: z.string().trim().max(200).nullable().optional(),
  categoryId: z.string().uuid(),
  destinationId: z.string().uuid().nullable().optional(),
  locationLabel: z.string().trim().max(200).nullable().optional(),
  badgeLabel: z.string().trim().max(100).nullable().optional(),
  tags: z.array(z.string().trim().max(50)).max(20).default([]),
  authorName: z.string().trim().min(1).max(100).default('Admin'),
  authorRole: z.string().trim().min(1).max(100).default('Editor'),
  authorAvatarMediaId: z.string().uuid().nullable().optional(),
  status: blogStatusSchema.default('draft'),
  publishedAt: z.string().datetime().nullable().optional(),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  metaDescription: z.string().trim().max(500).nullable().optional(),
  canonicalUrl: httpsUrlSchema.nullable().optional(),
  focusKeywords: z.array(z.string().trim().max(100)).max(20).default([]),
})

export const updateBlogPostBodySchema = createBlogPostBodySchema

export const patchBlogStatusBodySchema = z.object({
  status: blogStatusSchema,
  publishedAt: z.string().datetime().nullable().optional(),
})

export type BlogStatus = z.infer<typeof blogStatusSchema>
export type PublicBlogCategory = z.infer<typeof publicBlogCategorySchema>
export type AdminBlogCategory = z.infer<typeof adminBlogCategorySchema>
export type CreateBlogCategoryInput = z.infer<typeof createBlogCategoryBodySchema>
export type UpdateBlogCategoryInput = z.infer<typeof updateBlogCategoryBodySchema>
export type ReorderBlogCategoriesInput = z.infer<typeof reorderBlogCategoriesBodySchema>

export type PublicBlogListItem = z.infer<typeof publicBlogListItemSchema>
export type PublicBlogDetail = z.infer<typeof publicBlogDetailSchema>
export type AdminBlogListItem = z.infer<typeof adminBlogListItemSchema>
export type AdminBlogDetail = z.infer<typeof adminBlogDetailSchema>
export type CreateBlogPostInput = z.infer<typeof createBlogPostBodySchema>
export type UpdateBlogPostInput = z.infer<typeof updateBlogPostBodySchema>
export type PatchBlogStatusInput = z.infer<typeof patchBlogStatusBodySchema>
export type ListPublicBlogsQuery = z.infer<typeof listPublicBlogsQuerySchema>
export type ListAdminBlogsQuery = z.infer<typeof listAdminBlogsQuerySchema>

registerRoute({
  method: 'get',
  path: '/blogs',
  summary: 'List published blog articles for customer site',
  tags: ['Blogs'],
  request: {
    query: listPublicBlogsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of published blog articles',
      schema: publicBlogsResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/blogs/categories',
  summary: 'List blog categories for customer site',
  tags: ['Blogs'],
  responses: {
    200: {
      description: 'Blog categories ordered by display order',
      schema: publicBlogCategoriesResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/blogs/{slug}',
  summary: 'Get single published blog article detail by slug',
  tags: ['Blogs'],
  request: {
    params: blogSlugParamSchema,
  },
  responses: {
    200: {
      description: 'Blog article detail with related and recent posts',
      schema: publicBlogDetailResponseSchema,
    },
    404: {
      description: 'Blog article not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/blogs/{slug}/views',
  summary: 'Increment blog view counter',
  tags: ['Blogs'],
  request: {
    params: blogSlugParamSchema,
  },
  responses: {
    200: {
      description: 'Blog view counter incremented',
      schema: blogViewPingResponseSchema,
    },
    404: {
      description: 'Blog article not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/blogs',
  summary: 'List all blog articles (admin)',
  tags: ['Admin Blogs'],
  request: {
    query: listAdminBlogsQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of blog articles',
      schema: adminBlogsResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/blogs',
  summary: 'Create blog article (admin)',
  tags: ['Admin Blogs'],
  request: {
    body: createBlogPostBodySchema,
  },
  responses: {
    201: {
      description: 'Blog article created',
      schema: adminBlogDetailResponseSchema,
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
  path: '/admin/blogs/{id}',
  summary: 'Get blog article detail (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
  },
  responses: {
    200: {
      description: 'Blog article detail',
      schema: adminBlogDetailResponseSchema,
    },
    404: {
      description: 'Blog article not found',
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
  path: '/admin/blogs/{id}',
  summary: 'Update blog article (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
    body: updateBlogPostBodySchema,
  },
  responses: {
    200: {
      description: 'Blog article updated',
      schema: adminBlogDetailResponseSchema,
    },
    404: {
      description: 'Blog article not found',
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
  path: '/admin/blogs/{id}/status',
  summary: 'Update blog article status (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
    body: patchBlogStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Blog article status updated',
      schema: adminBlogDetailResponseSchema,
    },
    404: {
      description: 'Blog article not found',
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
  path: '/admin/blogs/{id}',
  summary: 'Delete blog article (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
  },
  responses: {
    204: {
      description: 'Blog article deleted',
    },
    404: {
      description: 'Blog article not found',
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
  path: '/admin/blog-categories',
  summary: 'List all blog categories (admin)',
  tags: ['Admin Blogs'],
  responses: {
    200: {
      description: 'List of blog categories',
      schema: adminBlogCategoriesResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/blog-categories',
  summary: 'Create blog category (admin)',
  tags: ['Admin Blogs'],
  request: {
    body: createBlogCategoryBodySchema,
  },
  responses: {
    201: {
      description: 'Blog category created',
      schema: z.object({ data: adminBlogCategorySchema }),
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
  path: '/admin/blog-categories/reorder',
  summary: 'Reorder blog categories (admin)',
  tags: ['Admin Blogs'],
  request: {
    body: reorderBlogCategoriesBodySchema,
  },
  responses: {
    200: {
      description: 'Blog categories reordered',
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
  path: '/admin/blog-categories/{id}',
  summary: 'Update blog category (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
    body: updateBlogCategoryBodySchema,
  },
  responses: {
    200: {
      description: 'Blog category updated',
      schema: z.object({ data: adminBlogCategorySchema }),
    },
    404: {
      description: 'Blog category not found',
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
  path: '/admin/blog-categories/{id}',
  summary: 'Delete blog category (admin)',
  tags: ['Admin Blogs'],
  request: {
    params: blogIdParamSchema,
  },
  responses: {
    204: {
      description: 'Blog category deleted',
    },
    400: {
      description: 'Cannot delete category with associated blog articles',
      schema: errorEnvelopeSchema,
    },
    404: {
      description: 'Blog category not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
  },
})
