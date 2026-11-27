import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { slugSchema } from '@/shared/slug'
import { env } from '@/config/env'
import { safeLinkUrlSchema } from '@/shared/link-url'

export const publicThemeSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  photoUrl: z.string().nullable(),
  linkUrl: z.string(),
  displayOrder: z.number().int(),
  packageCount: z.number().int(),
})

export const publicThemesResponseSchema = z.object({
  data: z.array(publicThemeSchema),
})

export const adminThemeSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  photoMediaId: z.string().uuid().nullable(),
  photoUrl: z.string().nullable(),
  linkUrl: z.string().nullable(),
  effectiveLinkUrl: z.string(),
  displayOrder: z.number().int(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminThemesResponseSchema = z.object({
  data: z.array(adminThemeSchema),
})

export const adminThemeDetailResponseSchema = z.object({
  data: adminThemeSchema,
})

const themeLinkUrlSchema = safeLinkUrlSchema(new Set(env.SAFE_LINK_HOSTS))

export const createThemeBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  photoMediaId: z.string().uuid().nullable().optional(),
  linkUrl: themeLinkUrlSchema.nullable().optional(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const updateThemeBodySchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: slugSchema.optional(),
  photoMediaId: z.string().uuid().nullable().optional(),
  linkUrl: themeLinkUrlSchema.nullable().optional(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
})

export const toggleThemeActiveBodySchema = z.object({
  isActive: z.boolean(),
})

export const reorderThemesBodySchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int(),
      }),
    )
    .min(1),
})

export const themeIdParamSchema = z.object({
  id: z.string().uuid(),
})

export type PublicTheme = z.infer<typeof publicThemeSchema>
export type AdminTheme = z.infer<typeof adminThemeSchema>
export type CreateThemeInput = z.infer<typeof createThemeBodySchema>
export type UpdateThemeInput = z.infer<typeof updateThemeBodySchema>
export type ToggleThemeActiveInput = z.infer<typeof toggleThemeActiveBodySchema>
export type ReorderThemesInput = z.infer<typeof reorderThemesBodySchema>

registerRoute({
  method: 'get',
  path: '/themes',
  summary: 'List active travel themes for customer site',
  tags: ['Themes'],
  responses: {
    200: {
      description: 'List of active themes',
      schema: publicThemesResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/themes',
  summary: 'List all travel themes for admin',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'List of themes',
      schema: adminThemesResponseSchema,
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
  method: 'post',
  path: '/admin/themes',
  summary: 'Create travel theme',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createThemeBodySchema,
  },
  responses: {
    201: {
      description: 'Theme created',
      schema: adminThemeDetailResponseSchema,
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
  method: 'get',
  path: '/admin/themes/{id}',
  summary: 'Get travel theme by id',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    params: themeIdParamSchema,
  },
  responses: {
    200: {
      description: 'Theme detail',
      schema: adminThemeDetailResponseSchema,
    },
    404: {
      description: 'Theme not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/themes/{id}',
  summary: 'Update travel theme',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    params: themeIdParamSchema,
    body: updateThemeBodySchema,
  },
  responses: {
    200: {
      description: 'Theme updated',
      schema: adminThemeDetailResponseSchema,
    },
    404: {
      description: 'Theme not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/themes/{id}',
  summary: 'Delete travel theme',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    params: themeIdParamSchema,
  },
  responses: {
    200: {
      description: 'Theme deleted',
    },
    404: {
      description: 'Theme not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/themes/{id}/active',
  summary: 'Toggle theme active state',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    params: themeIdParamSchema,
    body: toggleThemeActiveBodySchema,
  },
  responses: {
    200: {
      description: 'Theme active state updated',
      schema: adminThemeDetailResponseSchema,
    },
    404: {
      description: 'Theme not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/themes/order',
  summary: 'Reorder travel themes',
  tags: ['Admin Themes'],
  security: [{ bearerAuth: [] }],
  request: {
    body: reorderThemesBodySchema,
  },
  responses: {
    200: {
      description: 'Themes reordered',
    },
  },
})
