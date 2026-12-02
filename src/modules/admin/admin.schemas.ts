import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const adminUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string(),
  role: z.literal('super_admin'),
  phone: z.string().nullable(),
  avatarUrl: z.string().nullable(),
})

export const adminSessionResponseSchema = z.object({
  data: z.object({
    user: adminUserSchema,
  }),
})

export const updateAdminProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().max(20).optional().nullable(),
  avatarMediaId: z.string().uuid().optional().nullable(),
})

export type AdminUser = z.infer<typeof adminUserSchema>
export type AdminSessionResponse = z.infer<typeof adminSessionResponseSchema>
export type UpdateAdminProfileInput = z.infer<typeof updateAdminProfileSchema>

registerRoute({
  method: 'get',
  path: '/admin/session',
  summary: 'Get current super admin session and profile',
  tags: ['Admin'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Super admin session',
      schema: adminSessionResponseSchema,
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
  method: 'patch',
  path: '/admin/profile',
  summary: 'Update super admin profile',
  tags: ['Admin'],
  security: [{ bearerAuth: [] }],
  request: {
    body: updateAdminProfileSchema,
  },
  responses: {
    200: {
      description: 'Updated super admin session',
      schema: adminSessionResponseSchema,
    },
    400: {
      description: 'Invalid input data',
      schema: errorEnvelopeSchema,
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
