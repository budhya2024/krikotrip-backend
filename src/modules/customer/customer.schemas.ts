import { z } from 'zod'
import {
  indianMobileIssue,
  isValidPhoneForCountry,
  personNameSchema,
  phoneCountryCodeSchema,
  phoneNumberSchema,
} from '@/shared/validation'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const customerLoyaltySchema = z.object({
  pointsBalance: z.number().int().min(0),
  pointsLifetime: z.number().int().min(0),
  tier: z.enum(['silver_explorer', 'gold_explorer', 'platinum_elite']),
})

export const customerProfileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  emailVerified: z.boolean(),
  avatarUrl: z.string().nullable(),
  phoneCountryCode: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  bio: z.string().nullable(),
  marketingOptIn: z.boolean(),
  loyalty: customerLoyaltySchema,
  profileComplete: z.boolean(),
  profileCompletedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})

export const customerProfileEnvelopeSchema = z.object({
  data: customerProfileSchema,
})

export const updateCustomerProfileSchema = z
  .object({
    name: personNameSchema.optional(),
    phoneCountryCode: phoneCountryCodeSchema.optional().nullable(),
    phone: phoneNumberSchema.optional().nullable(),
    location: z.string().trim().max(100).optional().nullable(),
    bio: z.string().trim().max(500).optional().nullable(),
    marketingOptIn: z.boolean().optional(),
  })
  .refine((input) => isValidPhoneForCountry(input.phoneCountryCode, input.phone), indianMobileIssue)

export type CustomerProfile = z.infer<typeof customerProfileSchema>
export type UpdateCustomerProfileInput = z.infer<typeof updateCustomerProfileSchema>

registerRoute({
  method: 'get',
  path: '/me',
  summary: 'Get current customer profile with lazy provisioning',
  tags: ['Customer'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Customer profile',
      schema: customerProfileEnvelopeSchema,
    },
    401: {
      description: 'Authentication required',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden or email verification required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/me',
  summary: 'Update current customer profile',
  tags: ['Customer'],
  security: [{ bearerAuth: [] }],
  request: {
    body: updateCustomerProfileSchema,
  },
  responses: {
    200: {
      description: 'Updated customer profile',
      schema: customerProfileEnvelopeSchema,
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
      description: 'Forbidden or email verification required',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/me/avatar',
  summary: 'Upload and update customer avatar',
  tags: ['Customer'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Avatar updated',
    },
    400: {
      description: 'Invalid avatar file',
      schema: errorEnvelopeSchema,
    },
    413: {
      description: 'Avatar file too large (max 5MB)',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/me/avatar',
  summary: 'Remove customer avatar',
  tags: ['Customer'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Avatar removed',
    },
  },
})
