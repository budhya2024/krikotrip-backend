import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const couponDiscountTypeValues = ['percent', 'fixed'] as const
export const couponDiscountTypeSchema = z.enum(couponDiscountTypeValues)

export const couponAppliesToValues = ['all', 'selected_packages'] as const
export const couponAppliesToSchema = z.enum(couponAppliesToValues)

export const couponRedemptionStatusValues = ['reserved', 'committed', 'released'] as const
export const couponRedemptionStatusSchema = z.enum(couponRedemptionStatusValues)

export const publicCouponSchema = z.object({
  code: z.string(),
  description: z.string().nullable(),
  discountType: couponDiscountTypeSchema,
  discountValue: z.number(),
  maxDiscountPaise: z.number().int().nullable(),
  minOrderPaise: z.number().int().nullable(),
})

export const validateCouponSchema = z.object({
  code: z.string().trim().min(1).max(50),
  packageSlug: z.string().trim().min(1),
  travellers: z.coerce.number().int().min(1).max(50),
})

export const validatedCouponDataSchema = z.object({
  code: z.string(),
  discountType: couponDiscountTypeSchema,
  discountValue: z.number(),
  discountPaise: z.number().int(),
  originalEstimatePaise: z.number().int(),
  finalEstimatePaise: z.number().int(),
  maxDiscountPaise: z.number().int().nullable(),
  minOrderPaise: z.number().int().nullable(),
})

export const validatedCouponResponseSchema = z.object({
  data: validatedCouponDataSchema,
})

export const couponItemSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  description: z.string().nullable(),
  discountType: couponDiscountTypeSchema,
  discountValue: z.number(),
  maxDiscountPaise: z.number().int().nullable(),
  minOrderPaise: z.number().int().nullable(),
  validFrom: z.string().datetime().nullable(),
  validUntil: z.string().datetime().nullable(),
  usageLimit: z.number().int().nullable(),
  perUserLimit: z.number().int().nullable(),
  usedCount: z.number().int(),
  isPublic: z.boolean(),
  isActive: z.boolean(),
  appliesTo: couponAppliesToSchema,
  packageIds: z.array(z.string().uuid()),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})

export const couponDetailResponseSchema = z.object({
  data: couponItemSchema,
})

export const couponListResponseSchema = z.object({
  data: z.array(couponItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const couponRedemptionItemSchema = z.object({
  id: z.string().uuid(),
  couponId: z.string().uuid(),
  enquiryId: z.string().uuid().nullable(),
  enquiryReference: z.string().nullable(),
  customerName: z.string().nullable(),
  customerUserId: z.string().nullable(),
  discountPaise: z.number().int(),
  status: couponRedemptionStatusSchema,
  createdAt: z.string().datetime(),
})

export const couponRedemptionsResponseSchema = z.object({
  data: z.array(couponRedemptionItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

const couponCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{3,30}$/, 'Use 3–30 letters, digits, hyphens or underscores')

export const createCouponSchema = z.object({
  code: couponCodeSchema,
  description: z.string().trim().max(500).optional().nullable(),
  discountType: couponDiscountTypeSchema,
  discountValue: z.coerce.number().positive(),
  maxDiscountPaise: z.coerce.number().int().positive().nullable().optional(),
  minOrderPaise: z.coerce.number().int().positive().nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  usageLimit: z.coerce.number().int().positive().nullable().optional(),
  perUserLimit: z.coerce.number().int().positive().nullable().optional(),
  isPublic: z.boolean().default(false),
  isActive: z.boolean().default(true),
  appliesTo: couponAppliesToSchema.default('all'),
  packageIds: z.array(z.string().uuid()).default([]),
})

export const updateCouponSchema = z.object({
  code: couponCodeSchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
  discountType: couponDiscountTypeSchema.optional(),
  discountValue: z.coerce.number().positive().optional(),
  maxDiscountPaise: z.coerce.number().int().positive().nullable().optional(),
  minOrderPaise: z.coerce.number().int().positive().nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  usageLimit: z.coerce.number().int().positive().nullable().optional(),
  perUserLimit: z.coerce.number().int().positive().nullable().optional(),
  isPublic: z.boolean().optional(),
  isActive: z.boolean().optional(),
  appliesTo: couponAppliesToSchema.optional(),
  packageIds: z.array(z.string().uuid()).optional(),
})

export const toggleCouponActiveSchema = z.object({
  isActive: z.boolean(),
})

export const listCouponsQuerySchema = z.object({
  q: z.string().trim().optional(),
  isActive: z.enum(['true', 'false', 'all']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const couponIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const genericSuccessResponseSchema = z.object({
  data: z.object({
    success: z.boolean(),
  }),
})

registerRoute({
  method: 'post',
  path: '/coupons/validate',
  tags: ['Coupons'],
  summary: 'Validate coupon code for package estimate',
  request: {
    body: validateCouponSchema,
  },
  responses: {
    200: {
      description: 'Coupon calculation details',
      schema: validatedCouponResponseSchema,
    },
    400: {
      description: 'Invalid or expired coupon',
      schema: errorEnvelopeSchema,
    },
    429: {
      description: 'Rate limit exceeded',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/coupons',
  tags: ['Admin Coupons'],
  summary: 'List all coupons with pagination',
  request: {
    query: listCouponsQuerySchema,
  },
  responses: {
    200: {
      description: 'Coupons list',
      schema: couponListResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/coupons',
  tags: ['Admin Coupons'],
  summary: 'Create a new coupon',
  request: {
    body: createCouponSchema,
  },
  responses: {
    201: {
      description: 'Created coupon',
      schema: couponDetailResponseSchema,
    },
    400: {
      description: 'Validation failed or duplicate code',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/coupons/{id}',
  tags: ['Admin Coupons'],
  summary: 'Get coupon detail',
  request: {
    params: couponIdParamSchema,
  },
  responses: {
    200: {
      description: 'Coupon detail',
      schema: couponDetailResponseSchema,
    },
    404: {
      description: 'Coupon not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'put',
  path: '/admin/coupons/{id}',
  tags: ['Admin Coupons'],
  summary: 'Update coupon details',
  request: {
    params: couponIdParamSchema,
    body: updateCouponSchema,
  },
  responses: {
    200: {
      description: 'Updated coupon',
      schema: couponDetailResponseSchema,
    },
    404: {
      description: 'Coupon not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/coupons/{id}/active',
  tags: ['Admin Coupons'],
  summary: 'Toggle coupon active status',
  request: {
    params: couponIdParamSchema,
    body: toggleCouponActiveSchema,
  },
  responses: {
    200: {
      description: 'Updated coupon active status',
      schema: couponDetailResponseSchema,
    },
    404: {
      description: 'Coupon not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/coupons/{id}',
  tags: ['Admin Coupons'],
  summary: 'Soft-delete a coupon',
  request: {
    params: couponIdParamSchema,
  },
  responses: {
    200: {
      description: 'Coupon deleted',
      schema: genericSuccessResponseSchema,
    },
    404: {
      description: 'Coupon not found',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/coupons/{id}/redemptions',
  tags: ['Admin Coupons'],
  summary: 'List redemptions for a specific coupon',
  request: {
    params: couponIdParamSchema,
  },
  responses: {
    200: {
      description: 'Redemptions list',
      schema: couponRedemptionsResponseSchema,
    },
    404: {
      description: 'Coupon not found',
      schema: errorEnvelopeSchema,
    },
  },
})
