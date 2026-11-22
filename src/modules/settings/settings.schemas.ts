import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const homeStatItemSchema = z.object({
  id: z.string().optional(),
  label: z.string().min(1),
  value: z.string().min(1),
  number: z.string().optional(),
  icon: z.string().optional(),
})

export const loyaltyDisplaySchema = z.object({
  pointValuePaise: z.number().int().nonnegative(),
  earnPercent: z.number().nonnegative(),
})

export const publicSettingsSchema = z.object({
  agencyName: z.string(),
  tagline: z.string().nullable(),
  contactEmail: z.string(),
  supportPhone: z.string(),
  whatsappNumber: z.string().nullable(),
  address: z.string().nullable(),
  mapEmbedUrl: z.string().nullable(),
  currency: z.string(),
  timezone: z.string(),
  socialLinks: z.record(z.string(), z.string()),
  homeStats: z.array(homeStatItemSchema),
  publicCoupons: z.array(z.unknown()),
  loyaltyDisplay: loyaltyDisplaySchema,
})

export const publicSettingsResponseSchema = z.object({
  data: publicSettingsSchema,
})

export const adminSettingsSchema = z.object({
  id: z.number().int(),
  superAdminUserId: z.string().uuid().nullable(),
  agencyName: z.string(),
  tagline: z.string().nullable(),
  contactEmail: z.string(),
  supportPhone: z.string(),
  whatsappNumber: z.string().nullable(),
  address: z.string().nullable(),
  mapEmbedUrl: z.string().nullable(),
  currency: z.string(),
  timezone: z.string(),
  bookingAutoConfirm: z.boolean(),
  emailNotifications: z.boolean(),
  smsAlerts: z.boolean(),
  socialLinks: z.record(z.string(), z.string()),
  homeStats: z.array(homeStatItemSchema),
  loyaltyConfig: z.record(z.string(), z.unknown()),
  reviewConfig: z.object({
    autoApproveVerified: z.boolean(),
  }),
  updatedByUserId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminSettingsResponseSchema = z.object({
  data: adminSettingsSchema,
})

export const updateAdminSettingsBodySchema = z.object({
  agencyName: z.string().min(2).max(100).optional(),
  tagline: z.string().max(200).nullable().optional(),
  contactEmail: z.string().email().optional(),
  supportPhone: z.string().min(5).max(30).optional(),
  whatsappNumber: z.string().max(30).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  mapEmbedUrl: z.string().url().nullable().optional(),
  currency: z.string().min(1).max(20).optional(),
  timezone: z.string().min(1).max(50).optional(),
  bookingAutoConfirm: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  smsAlerts: z.boolean().optional(),
  socialLinks: z.record(z.string(), z.string()).optional(),
  homeStats: z.array(homeStatItemSchema).optional(),
  loyaltyConfig: z.record(z.string(), z.unknown()).optional(),
  reviewConfig: z.object({
    autoApproveVerified: z.boolean(),
  }).optional(),
})

export type HomeStatItem = z.infer<typeof homeStatItemSchema>
export type PublicSettings = z.infer<typeof publicSettingsSchema>
export type AdminSettings = z.infer<typeof adminSettingsSchema>
export type UpdateAdminSettingsInput = z.infer<typeof updateAdminSettingsBodySchema>

registerRoute({
  method: 'get',
  path: '/site/settings',
  summary: 'Get public site settings',
  tags: ['Settings'],
  responses: {
    200: {
      description: 'Public agency settings and site metadata',
      schema: publicSettingsResponseSchema,
    },
    500: {
      description: 'Internal server error',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/settings',
  summary: 'Get system settings (Super Admin)',
  tags: ['Admin Settings'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'System settings',
      schema: adminSettingsResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden - requires super admin',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/settings',
  summary: 'Update system settings (Super Admin)',
  tags: ['Admin Settings'],
  security: [{ bearerAuth: [] }],
  request: {
    body: updateAdminSettingsBodySchema,
  },
  responses: {
    200: {
      description: 'Updated system settings',
      schema: adminSettingsResponseSchema,
    },
    400: {
      description: 'Invalid settings payload',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden - requires super admin',
      schema: errorEnvelopeSchema,
    },
  },
})
