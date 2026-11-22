import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const faqScopeSchema = z.enum(['general', 'contact'])
export const faqCategorySchema = z.enum([
  'general',
  'booking_payments',
  'cancellation_refund',
  'permits_guidelines',
])

export const publicFaqSchema = z.object({
  id: z.string().uuid(),
  scope: faqScopeSchema,
  category: faqCategorySchema,
  question: z.string(),
  answer: z.string(),
  displayOrder: z.number().int(),
})

export const publicFaqsResponseSchema = z.object({
  data: z.array(publicFaqSchema),
})

export const listPublicFaqsQuerySchema = z.object({
  scope: faqScopeSchema.optional().default('general'),
  category: faqCategorySchema.optional(),
})

export const adminFaqSchema = z.object({
  id: z.string().uuid(),
  scope: faqScopeSchema,
  category: faqCategorySchema,
  question: z.string(),
  answer: z.string(),
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminFaqsResponseSchema = z.object({
  data: z.array(adminFaqSchema),
})

export const adminFaqDetailResponseSchema = z.object({
  data: adminFaqSchema,
})

export const listAdminFaqsQuerySchema = z.object({
  q: z.string().optional(),
  scope: faqScopeSchema.optional(),
  category: faqCategorySchema.optional(),
  isActive: z.enum(['true', 'false']).optional(),
})

export const createFaqBodySchema = z.object({
  scope: faqScopeSchema.default('general'),
  category: faqCategorySchema.default('general'),
  question: z.string().trim().min(3).max(500),
  answer: z.string().trim().min(3).max(5000),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const updateFaqBodySchema = z.object({
  scope: faqScopeSchema.optional(),
  category: faqCategorySchema.optional(),
  question: z.string().trim().min(3).max(500).optional(),
  answer: z.string().trim().min(3).max(5000).optional(),
  displayOrder: z.number().int().optional(),
  isActive: z.boolean().optional(),
})

export const toggleFaqActiveBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderFaqsBodySchema = z.object({
  ids: z.array(z.string().uuid()).min(1),
})

export const faqIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicFaq = z.infer<typeof publicFaqSchema>
export type AdminFaq = z.infer<typeof adminFaqSchema>
export type FaqScope = z.infer<typeof faqScopeSchema>
export type FaqCategory = z.infer<typeof faqCategorySchema>
export type CreateFaqInput = z.infer<typeof createFaqBodySchema>
export type UpdateFaqInput = z.infer<typeof updateFaqBodySchema>
export type ReorderFaqsInput = z.infer<typeof reorderFaqsBodySchema>

registerRoute({
  method: 'get',
  path: '/faqs',
  summary: 'List active FAQs for customer site',
  tags: ['FAQs'],
  request: {
    query: listPublicFaqsQuerySchema,
  },
  responses: {
    200: {
      description: 'Active FAQs matching scope and category',
      schema: publicFaqsResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/faqs',
  summary: 'List FAQs (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    query: listAdminFaqsQuerySchema,
  },
  responses: {
    200: {
      description: 'List of FAQs',
      schema: adminFaqsResponseSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/faqs',
  summary: 'Create FAQ (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createFaqBodySchema,
  },
  responses: {
    201: {
      description: 'FAQ created',
      schema: adminFaqDetailResponseSchema,
    },
    400: {
      description: 'Validation error',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/faqs/:id',
  summary: 'Get FAQ detail (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    params: faqIdParamSchema,
  },
  responses: {
    200: {
      description: 'FAQ detail',
      schema: adminFaqDetailResponseSchema,
    },
    404: {
      description: 'FAQ not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/faqs/:id',
  summary: 'Update FAQ (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    params: faqIdParamSchema,
    body: updateFaqBodySchema,
  },
  responses: {
    200: {
      description: 'FAQ updated',
      schema: adminFaqDetailResponseSchema,
    },
    404: {
      description: 'FAQ not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/faqs/:id/status',
  summary: 'Toggle FAQ active status (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    params: faqIdParamSchema,
    body: toggleFaqActiveBodySchema,
  },
  responses: {
    200: {
      description: 'FAQ status updated',
      schema: adminFaqDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/faqs/reorder',
  summary: 'Reorder FAQs (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    body: reorderFaqsBodySchema,
  },
  responses: {
    200: {
      description: 'FAQs reordered',
      schema: adminFaqsResponseSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/faqs/:id',
  summary: 'Delete FAQ (admin)',
  tags: ['Admin FAQs'],
  security: [{ bearerAuth: [] }],
  request: {
    params: faqIdParamSchema,
  },
  responses: {
    204: {
      description: 'FAQ deleted',
    },
  },
})
