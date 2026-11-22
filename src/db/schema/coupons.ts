import { boolean, index, integer, numeric, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, softDelete, timestamps } from './_columns'
import { tourPackages } from './catalog'

export const couponDiscountTypeEnum = pgEnum('coupon_discount_type', ['percent', 'fixed'])

export const couponAppliesToEnum = pgEnum('coupon_applies_to', ['all', 'selected_packages'])

export const couponRedemptionStatusEnum = pgEnum('coupon_redemption_status', [
  'reserved',
  'committed',
  'released',
])

export const coupons = pgTable(
  'coupons',
  {
    id: idColumn(),
    code: text('code').notNull(),
    description: text('description'),
    discountType: couponDiscountTypeEnum('discount_type').notNull(),
    discountValue: numeric('discount_value', { precision: 10, scale: 2 }).notNull(),
    maxDiscountPaise: integer('max_discount_paise'),
    minOrderPaise: integer('min_order_paise'),
    validFrom: timestamp('valid_from', { withTimezone: true, mode: 'date' }),
    validUntil: timestamp('valid_until', { withTimezone: true, mode: 'date' }),
    usageLimit: integer('usage_limit'),
    perUserLimit: integer('per_user_limit'),
    usedCount: integer('used_count').default(0).notNull(),
    isPublic: boolean('is_public').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    appliesTo: couponAppliesToEnum('applies_to').default('all').notNull(),
    ...softDelete(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('coupons_code_idx').on(table.code),
    index('coupons_is_active_idx').on(table.isActive),
    index('coupons_is_public_idx').on(table.isPublic),
    index('coupons_deleted_at_idx').on(table.deletedAt),
  ],
)

export const couponPackages = pgTable(
  'coupon_packages',
  {
    id: idColumn(),
    couponId: uuid('coupon_id')
      .notNull()
      .references(() => coupons.id, { onDelete: 'cascade' }),
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('coupon_packages_coupon_pkg_idx').on(table.couponId, table.packageId),
  ],
)

export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: idColumn(),
    couponId: uuid('coupon_id')
      .notNull()
      .references(() => coupons.id, { onDelete: 'restrict' }),
    enquiryId: uuid('enquiry_id'),
    customerUserId: text('customer_user_id'),
    discountPaise: integer('discount_paise').notNull(),
    status: couponRedemptionStatusEnum('status').default('reserved').notNull(),
    ...timestamps(),
  },
  (table) => [
    index('coupon_redemptions_coupon_id_idx').on(table.couponId),
    index('coupon_redemptions_customer_id_idx').on(table.customerUserId),
  ],
)

export type Coupon = typeof coupons.$inferSelect
export type InsertCoupon = typeof coupons.$inferInsert

export type CouponPackage = typeof couponPackages.$inferSelect
export type InsertCouponPackage = typeof couponPackages.$inferInsert

export type CouponRedemption = typeof couponRedemptions.$inferSelect
export type InsertCouponRedemption = typeof couponRedemptions.$inferInsert
