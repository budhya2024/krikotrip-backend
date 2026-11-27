import { z } from 'zod'
import { paginationQuerySchema } from '@/shared/pagination'

export const adminImagePurposeSchema = z.enum([
  'package',
  'itinerary',
  'blog_cover',
  'blog_author',
  'gallery',
  'offer',
  'theme',
  'destination',
  'video_thumbnail',
  'review',
  'avatar',
])

export const uploadAdminImageBodySchema = z.object({
  purpose: adminImagePurposeSchema,
  altText: z.string().trim().max(500).optional(),
})

export const presignVideoBodySchema = z.object({
  contentType: z.enum(['video/mp4', 'video/webm']),
  sizeBytes: z.number().int().positive().max(200 * 1024 * 1024),
  purpose: z.enum(['video', 'package']).default('video'),
  altText: z.string().trim().max(500).optional(),
})

export const mediaIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const listMediaQuerySchema = paginationQuerySchema.extend({
  purpose: adminImagePurposeSchema.optional(),
  kind: z.enum(['image', 'video', 'document']).optional(),
  status: z.enum(['pending', 'ready', 'failed']).optional(),
})

export type UploadAdminImageBody = z.infer<typeof uploadAdminImageBodySchema>
export type PresignVideoBody = z.infer<typeof presignVideoBodySchema>
export type ListMediaQuery = z.infer<typeof listMediaQuerySchema>
