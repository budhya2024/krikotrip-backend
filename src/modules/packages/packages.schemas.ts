import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { slugSchema } from '@/shared/slug'

export const travelTypeValues = [
  'couple',
  'family',
  'honeymoon',
  'leisure',
  'adventure',
  'group',
] as const

export const packageCategoryValues = [
  'adventure',
  'luxury',
  'honeymoon',
  'family',
  'cultural',
] as const

export const packageStatusValues = ['draft', 'published', 'archived'] as const

export const travelTypeSchema = z.enum(travelTypeValues)
export const packageCategorySchema = z.enum(packageCategoryValues)
export const packageStatusSchema = z.enum(packageStatusValues)

export const tripFactsSchema = z
  .object({
    groupSize: z.string().trim().max(100).optional(),
    languages: z.string().trim().max(100).optional(),
    ageRange: z.string().trim().max(100).optional(),
    bestSeason: z.string().trim().max(100).optional(),
    meals: z.string().trim().max(100).optional(),
    transport: z.string().trim().max(100).optional(),
    departureTime: z.string().trim().max(100).optional(),
    petPolicy: z.string().trim().max(100).optional(),
    startingPoint: z.string().trim().max(200).optional(),
    endingPoint: z.string().trim().max(200).optional(),
  })
  .nullable()
  .optional()

export const itineraryDayMediaSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  sortOrder: z.number().int(),
})

export const itineraryDaySchema = z.object({
  id: z.string().uuid().optional(),
  dayNumber: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10000),
  transport: z.string().trim().max(200).nullable().optional(),
  meals: z.string().trim().max(200).nullable().optional(),
  stay: z.string().trim().max(200).nullable().optional(),
  activities: z.array(z.string().trim().min(1)).default([]),
  media: z.array(itineraryDayMediaSchema).default([]),
})

export const packageFaqSchema = z.object({
  id: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(5000),
  sortOrder: z.number().int().default(0),
})

export const createItineraryDayInputSchema = z.object({
  dayNumber: z.number().int().min(1),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(10000),
  transport: z.string().trim().max(200).nullable().optional(),
  meals: z.string().trim().max(200).nullable().optional(),
  stay: z.string().trim().max(200).nullable().optional(),
  activities: z.array(z.string().trim().min(1)).default([]),
  mediaIds: z.array(z.string().uuid()).default([]),
})

export const createPackageFaqInputSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(5000),
  sortOrder: z.number().int().default(0),
})

export const publicPackageItemSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  locationLabel: z.string(),
  country: z.string(),
  destination: z.object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    region: z.string(),
  }),
  days: z.number().int(),
  nights: z.number().int(),
  travelType: travelTypeSchema,
  category: packageCategorySchema,
  pricePaise: z.number().int(),
  originalPricePaise: z.number().int().nullable(),
  seatsAvailable: z.number().int(),
  isFeatured: z.boolean(),
  featuredRank: z.number().int().nullable(),
  badgeLabel: z.string().nullable(),
  shortDescription: z.string(),
  coverImageUrl: z.string().nullable(),
  photoUrls: z.array(z.string()),
  ratingAvg: z.number(),
  reviewsCount: z.number().int(),
  themes: z.array(
    z.object({
      id: z.string().uuid(),
      slug: z.string(),
      name: z.string(),
    }),
  ),
})

export const publicPackageDetailSchema = publicPackageItemSchema.extend({
  bookedTripsCount: z.number().int(),
  overview: z.string(),
  highlights: z.array(z.string()),
  inclusions: z.array(z.string()),
  exclusions: z.array(z.string()),
  hotel: z.object({
    name: z.string().nullable(),
    stars: z.number().int().nullable(),
    room: z.string().nullable(),
    amenities: z.array(z.string()),
  }),
  tripFacts: tripFactsSchema,
  gallery: z.array(
    z.object({
      id: z.string().uuid(),
      url: z.string(),
      sortOrder: z.number().int(),
    }),
  ),
  itinerary: z.array(itineraryDaySchema),
  faqs: z.array(packageFaqSchema),
  ratingDistribution: z.record(z.string(), z.number().int()),
  seo: z.object({
    title: z.string().nullable(),
    metaDescription: z.string().nullable(),
  }),
})

export const adminPackageDetailSchema = publicPackageDetailSchema.extend({
  status: packageStatusSchema,
  coverMediaId: z.string().uuid().nullable(),
  galleryMediaIds: z.array(z.string().uuid()),
  themeIds: z.array(z.string().uuid()),
  publishedAt: z.string().nullable(),
  createdByUserId: z.string().uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const adminPackageItemSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  destinationId: z.string().uuid(),
  destinationName: z.string(),
  locationLabel: z.string(),
  days: z.number().int(),
  nights: z.number().int(),
  travelType: travelTypeSchema,
  category: packageCategorySchema,
  pricePaise: z.number().int(),
  originalPricePaise: z.number().int().nullable(),
  seatsAvailable: z.number().int(),
  status: packageStatusSchema,
  isFeatured: z.boolean(),
  featuredRank: z.number().int().nullable(),
  badgeLabel: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  ratingAvg: z.number(),
  reviewsCount: z.number().int(),
  themesCount: z.number().int(),
  itineraryDaysCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

export const listPublicPackagesQuerySchema = z.object({
  q: z.string().trim().optional(),
  destination: z.string().trim().optional(),
  theme: z.string().trim().optional(),
  travelType: travelTypeSchema.optional(),
  category: packageCategorySchema.optional(),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().nonnegative().optional(),
  minDays: z.coerce.number().int().min(1).optional(),
  maxDays: z.coerce.number().int().min(1).optional(),
  featured: z.enum(['true', 'false']).optional(),
  sort: z
    .enum(['popular', 'price_asc', 'price_desc', 'duration_desc', 'newest'])
    .default('popular'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const listAdminPackagesQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.enum(['all', 'draft', 'published', 'archived']).default('all'),
  destinationId: z.string().uuid().optional(),
  category: packageCategorySchema.optional(),
  travelType: travelTypeSchema.optional(),
  featured: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

const packageBodyBaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  slug: slugSchema.optional(),
  subtitle: z.string().trim().max(300).nullable().optional(),
  destinationId: z.string().uuid(),
  locationLabel: z.string().trim().min(1).max(200),
  country: z.string().trim().min(1).max(100).default('India'),
  days: z.coerce.number().int().min(1).max(60),
  nights: z.coerce.number().int().min(0).max(60),
  travelType: travelTypeSchema,
  category: packageCategorySchema,
  pricePaise: z.coerce.number().int().nonnegative(),
  originalPricePaise: z.coerce.number().int().nonnegative().nullable().optional(),
  seatsAvailable: z.coerce.number().int().min(0).default(10),
  status: packageStatusSchema.default('draft'),
  isFeatured: z.boolean().default(false),
  featuredRank: z.coerce.number().int().nullable().optional(),
  badgeLabel: z.string().trim().max(100).nullable().optional(),
  shortDescription: z.string().trim().min(1).max(1000),
  overview: z.string().trim().min(1).max(10000),
  highlights: z.array(z.string().trim().min(1)).default([]),
  inclusions: z.array(z.string().trim().min(1)).default([]),
  exclusions: z.array(z.string().trim().min(1)).default([]),
  hotelName: z.string().trim().max(200).nullable().optional(),
  hotelStars: z.coerce.number().int().min(1).max(5).nullable().optional(),
  hotelRoom: z.string().trim().max(200).nullable().optional(),
  hotelAmenities: z.array(z.string().trim().min(1)).default([]),
  tripFacts: tripFactsSchema,
  coverMediaId: z.string().uuid().nullable().optional(),
  themeIds: z.array(z.string().uuid()).default([]),
  galleryMediaIds: z.array(z.string().uuid()).default([]),
  itinerary: z.array(createItineraryDayInputSchema).default([]),
  faqs: z.array(createPackageFaqInputSchema).default([]),
  seoTitle: z.string().trim().max(200).nullable().optional(),
  metaDescription: z.string().trim().max(500).nullable().optional(),
})
  .superRefine((input, context) => {
    if (input.pricePaise <= 0) {
      context.addIssue({ code: 'custom', path: ['pricePaise'], message: 'Price must be greater than zero' })
    }
    if (input.nights > input.days) {
      context.addIssue({ code: 'custom', path: ['nights'], message: 'Nights cannot exceed days' })
    }
    if (input.originalPricePaise && input.originalPricePaise <= input.pricePaise) {
      context.addIssue({
        code: 'custom',
        path: ['originalPricePaise'],
        message: 'Original price must be higher than the selling price',
      })
    }
    if (input.status === 'published' && !input.coverMediaId) {
      context.addIssue({ code: 'custom', path: ['coverMediaId'], message: 'A cover image is required to publish' })
    }
  })

export const createPackageBodySchema = packageBodyBaseSchema

export const updatePackageBodySchema = createPackageBodySchema

export const patchPackageStatusBodySchema = z.object({
  status: packageStatusSchema,
})

export const packageIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const packageSlugParamSchema = z.object({
  slug: z.string().min(1),
})

export const publicPackagesResponseSchema = z.object({
  data: z.array(publicPackageItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const publicPackageDetailResponseSchema = z.object({
  data: publicPackageDetailSchema,
})

export const publicSlugsResponseSchema = z.object({
  data: z.array(z.object({ slug: z.string() })),
})

export const adminPackagesResponseSchema = z.object({
  data: z.array(adminPackageItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
    facets: z.record(z.string(), z.record(z.string(), z.number().int())),
  }),
})

export const adminPackageDetailResponseSchema = z.object({
  data: adminPackageDetailSchema,
})

export type PublicPackageItem = z.infer<typeof publicPackageItemSchema>
export type PublicPackageDetail = z.infer<typeof publicPackageDetailSchema>
export type AdminPackageItem = z.infer<typeof adminPackageItemSchema>
export type AdminPackageDetail = z.infer<typeof adminPackageDetailSchema>
export type CreatePackageInput = z.infer<typeof createPackageBodySchema>
export type UpdatePackageInput = z.infer<typeof updatePackageBodySchema>
export type ListPublicPackagesQuery = z.infer<typeof listPublicPackagesQuerySchema>
export type ListAdminPackagesQuery = z.infer<typeof listAdminPackagesQuerySchema>

registerRoute({
  method: 'get',
  path: '/packages',
  summary: 'List published tour packages with search, filtering and sorting',
  tags: ['Packages'],
  request: {
    query: listPublicPackagesQuerySchema,
  },
  responses: {
    200: {
      description: 'Paginated list of published tour packages',
      schema: publicPackagesResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/packages/slugs',
  summary: 'List all published package slugs for static path generation',
  tags: ['Packages'],
  responses: {
    200: {
      description: 'List of published package slugs',
      schema: publicSlugsResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/packages/{slug}',
  summary: 'Get published tour package detail by slug',
  tags: ['Packages'],
  request: {
    params: packageSlugParamSchema,
  },
  responses: {
    200: {
      description: 'Full tour package details',
      schema: publicPackageDetailResponseSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/packages/{slug}/related',
  summary: 'Get related tour packages for a package',
  tags: ['Packages'],
  request: {
    params: packageSlugParamSchema,
    query: z.object({
      limit: z.coerce.number().int().min(1).max(20).default(8),
    }),
  },
  responses: {
    200: {
      description: 'List of related tour packages',
      schema: z.object({
        data: z.array(publicPackageItemSchema),
      }),
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/packages',
  summary: 'List tour packages for superadmin with facets',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    query: listAdminPackagesQuerySchema,
  },
  responses: {
    200: {
      description: 'List of tour packages with status, destination, and category facets',
      schema: adminPackagesResponseSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/packages',
  summary: 'Create a new tour package',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    body: createPackageBodySchema,
  },
  responses: {
    201: {
      description: 'Created tour package',
      schema: adminPackageDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/packages/{id}',
  summary: 'Get tour package by id for editing',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    params: packageIdParamSchema,
  },
  responses: {
    200: {
      description: 'Tour package detail',
      schema: adminPackageDetailResponseSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/packages/{id}',
  summary: 'Full update of a tour package including nested collections',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    params: packageIdParamSchema,
    body: updatePackageBodySchema,
  },
  responses: {
    200: {
      description: 'Updated tour package detail',
      schema: adminPackageDetailResponseSchema,
    },
    404: {
      description: 'Package not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/packages/{id}/status',
  summary: 'Update tour package status (draft, published, archived)',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    params: packageIdParamSchema,
    body: patchPackageStatusBodySchema,
  },
  responses: {
    200: {
      description: 'Updated tour package detail',
      schema: adminPackageDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/packages/{id}/duplicate',
  summary: 'Duplicate an existing tour package as draft',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    params: packageIdParamSchema,
  },
  responses: {
    201: {
      description: 'Duplicated tour package detail',
      schema: adminPackageDetailResponseSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/packages/{id}',
  summary: 'Soft delete a tour package',
  tags: ['Admin Packages'],
  security: [{ bearerAuth: [] }],
  request: {
    params: packageIdParamSchema,
  },
  responses: {
    204: {
      description: 'Package deleted successfully',
    },
  },
})
