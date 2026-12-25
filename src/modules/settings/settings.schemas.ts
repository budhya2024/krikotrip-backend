import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { publicCouponSchema } from '@/modules/coupons/coupons.schemas'
import { httpsUrlSchema } from '@/shared/link-url'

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
  redeemMaxPercentOfOrder: z.number().positive().max(100),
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
  publicCoupons: z.array(publicCouponSchema),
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
  vendorCancelCutoffDays: z.number().int(),
  updatedByUserId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminSettingsResponseSchema = z.object({
  data: adminSettingsSchema,
})

const displayPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{5,19}$/, 'Use digits, spaces or hyphens, optionally starting with +')

const socialLinksSchema = z
  .record(z.string().trim().min(1).max(30), z.string().trim())
  .refine(
    (links) => Object.values(links).every((link) => link === '' || httpsUrlSchema.safeParse(link).success),
    'Social links must be https:// URLs',
  )

const homeStatInputSchema = z.object({
  id: z.string().max(50).optional(),
  label: z.string().trim().min(1, 'Stat label is required').max(40),
  value: z.string().trim().min(1, 'Stat value is required').max(20),
  number: z.string().max(20).optional(),
  icon: z.string().max(50).optional(),
})

const loyaltyTierConfigSchema = z.object({
  tier: z.enum(['silver_explorer', 'gold_explorer', 'platinum_elite']),
  minLifetimePoints: z.number().int().min(0),
})

export const loyaltyConfigInputSchema = z.object({
  pointValuePaise: z.number().int().min(1).max(100_000),
  earnPercent: z.number().min(0).max(100),
  redeemMaxPercentOfOrder: z.number().min(0).max(100),
  tiers: z
    .array(loyaltyTierConfigSchema)
    .length(3)
    .refine(
      (tiers) => tiers.every((tier, index) => index === 0 || tier.minLifetimePoints > (tiers[index - 1]?.minLifetimePoints ?? -1)),
      'Tier thresholds must increase from Silver to Platinum',
    ),
  signupBonusPoints: z.number().int().min(0).max(100_000),
})

export const updateAdminSettingsBodySchema = z.object({
  agencyName: z.string().trim().min(2).max(100).optional(),
  tagline: z.string().trim().max(200).nullable().optional(),
  contactEmail: z.string().trim().email().optional(),
  supportPhone: displayPhoneSchema.optional(),
  whatsappNumber: displayPhoneSchema.nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  mapEmbedUrl: httpsUrlSchema.nullable().optional(),
  currency: z.string().min(1).max(20).optional(),
  timezone: z.string().min(1).max(50).optional(),
  bookingAutoConfirm: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
  smsAlerts: z.boolean().optional(),
  socialLinks: socialLinksSchema.optional(),
  homeStats: z.array(homeStatInputSchema).max(4).optional(),
  loyaltyConfig: loyaltyConfigInputSchema.optional(),
  reviewConfig: z.object({
    autoApproveVerified: z.boolean(),
  }).optional(),
  vendorCancelCutoffDays: z.number().int().min(0).max(30).optional(),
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
