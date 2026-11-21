import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const sessionPrincipalSchema = z.object({
  userId: z.string(),
  email: z.string().nullable(),
  emailVerified: z.boolean(),
})

export const sessionResponseSchema = z.object({
  data: sessionPrincipalSchema,
})

export type SessionPrincipal = z.infer<typeof sessionPrincipalSchema>
export type SessionResponse = z.infer<typeof sessionResponseSchema>

registerRoute({
  method: 'get',
  path: '/session',
  summary: 'Get current authenticated session',
  tags: ['Session'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Current session principal',
      schema: sessionResponseSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
  },
})
