import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, softDelete, timestamps } from './_columns'
import { users } from './auth'
import { destinations } from './catalog'
import { enquiries } from './enquiries'

export const vendorCategoryEnum = pgEnum('vendor_category', [
  'tour_operator',
  'resort_hotel',
  'transport_fleet',
  'adventure_guide',
])

export const vendorStatusEnum = pgEnum('vendor_status', [
  'pending_approval',
  'active',
  'suspended',
])

export const vendorPortalRoleEnum = pgEnum('vendor_portal_role', [
  'vendor_admin',
  'vendor_manager',
  'staff',
])

export const vendorMemberStatusEnum = pgEnum('vendor_member_status', [
  'invited',
  'active',
  'disabled',
])

export const vendorPayoutStatusEnum = pgEnum('vendor_payout_status', [
  'pending',
  'processing',
  'paid',
  'failed',
  'cancelled',
])

export const vendorAvailabilityEnum = pgEnum('vendor_availability', [
  'available',
  'unavailable',
])

export const vendorNotificationCategoryEnum = pgEnum('vendor_notification_category', [
  'lead',
  'booking',
  'payment',
  'vendor',
  'system',
])

export const vendors = pgTable(
  'vendors',
  {
    id: idColumn(),
    code: text('code').notNull(),
    registrationId: text('registration_id').notNull(),
    businessName: text('business_name').notNull(),
    contactPerson: text('contact_person').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    category: vendorCategoryEnum('category').notNull(),
    location: text('location').notNull(),
    commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 })
      .default('0')
      .notNull(),
    status: vendorStatusEnum('status').default('pending_approval').notNull(),
    portalAccess: boolean('portal_access').default(false).notNull(),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 })
      .default('0')
      .notNull(),
    notes: text('notes'),
    gstNumber: text('gst_number'),
    maxActiveBookings: integer('max_active_bookings'),
    availability: vendorAvailabilityEnum('availability').default('available').notNull(),
    ...softDelete(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('vendors_code_idx').on(table.code),
    uniqueIndex('vendors_registration_id_idx').on(table.registrationId),
    index('vendors_status_idx').on(table.status),
    index('vendors_category_idx').on(table.category),
    index('vendors_created_at_idx').on(table.createdAt),
    index('vendors_deleted_at_idx').on(table.deletedAt),
    check(
      'vendors_max_active_bookings_check',
      sql`${table.maxActiveBookings} IS NULL OR ${table.maxActiveBookings} > 0`,
    ),
  ],
)

export const vendorTerritories = pgTable(
  'vendor_territories',
  {
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.vendorId, table.destinationId] }),
    index('vendor_territories_vendor_id_idx').on(table.vendorId),
    index('vendor_territories_destination_id_idx').on(table.destinationId),
  ],
)

export const vendorMembers = pgTable(
  'vendor_members',
  {
    id: idColumn(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    name: text('name').notNull(),
    portalRole: vendorPortalRoleEnum('portal_role').default('staff').notNull(),
    status: vendorMemberStatusEnum('status').default('invited').notNull(),
    inviteTokenHash: text('invite_token_hash'),
    inviteExpiresAt: timestamp('invite_expires_at', {
      withTimezone: true,
      mode: 'date',
    }),
    lastSeenAt: timestamp('last_seen_at', {
      withTimezone: true,
      mode: 'date',
    }),
    ...timestamps(),
  },
  (table) => [
    index('vendor_members_vendor_id_idx').on(table.vendorId),
    uniqueIndex('vendor_members_vendor_email_idx').on(
      table.vendorId,
      sql`lower(${table.email})`,
    ),
    index('vendor_members_user_id_idx').on(table.userId),
    uniqueIndex('vendor_members_active_user_idx')
      .on(table.userId)
      .where(sql`${table.status} = 'active'`),
    uniqueIndex('vendor_members_invite_token_hash_idx').on(table.inviteTokenHash),
  ],
)

export const vendorPayouts = pgTable(
  'vendor_payouts',
  {
    id: idColumn(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, {
      onDelete: 'set null',
    }),
    amountPaise: integer('amount_paise').notNull(),
    status: vendorPayoutStatusEnum('status').default('pending').notNull(),
    reference: text('reference'),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    notes: text('notes'),
    ...timestamps(),
  },
  (table) => [
    index('vendor_payouts_vendor_id_idx').on(table.vendorId),
    index('vendor_payouts_enquiry_id_idx').on(table.enquiryId),
    index('vendor_payouts_status_idx').on(table.status),
    index('vendor_payouts_created_at_idx').on(table.createdAt),
  ],
)

export const vendorTourFeedback = pgTable(
  'vendor_tour_feedback',
  {
    id: idColumn(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    enquiryId: uuid('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    rating: smallint('rating').notNull(),
    feedback: text('feedback'),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('vendor_tour_feedback_enquiry_id_idx').on(table.enquiryId),
    index('vendor_tour_feedback_vendor_id_idx').on(table.vendorId),
    check(
      'vendor_tour_feedback_rating_check',
      sql`${table.rating} >= 1 AND ${table.rating} <= 5`,
    ),
  ],
)

export const vendorNotifications = pgTable(
  'vendor_notifications',
  {
    id: idColumn(),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => vendors.id, { onDelete: 'cascade' }),
    category: vendorNotificationCategoryEnum('category').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('vendor_notifications_vendor_id_created_at_idx').on(table.vendorId, table.createdAt.desc()),
  ],
)

export type Vendor = typeof vendors.$inferSelect
export type InsertVendor = typeof vendors.$inferInsert
export type VendorCategory = (typeof vendorCategoryEnum.enumValues)[number]
export type VendorStatus = (typeof vendorStatusEnum.enumValues)[number]
export type VendorPortalRole = (typeof vendorPortalRoleEnum.enumValues)[number]
export type VendorMemberStatus = (typeof vendorMemberStatusEnum.enumValues)[number]
export type VendorPayoutStatus = (typeof vendorPayoutStatusEnum.enumValues)[number]
export type VendorAvailabilitySetting = (typeof vendorAvailabilityEnum.enumValues)[number]
export type VendorNotificationCategory = (typeof vendorNotificationCategoryEnum.enumValues)[number]
export type VendorNotification = typeof vendorNotifications.$inferSelect
export type InsertVendorNotification = typeof vendorNotifications.$inferInsert

export type VendorTerritory = typeof vendorTerritories.$inferSelect
export type InsertVendorTerritory = typeof vendorTerritories.$inferInsert

export type VendorMember = typeof vendorMembers.$inferSelect
export type InsertVendorMember = typeof vendorMembers.$inferInsert

export type VendorPayout = typeof vendorPayouts.$inferSelect
export type InsertVendorPayout = typeof vendorPayouts.$inferInsert

export type VendorTourFeedback = typeof vendorTourFeedback.$inferSelect
export type InsertVendorTourFeedback = typeof vendorTourFeedback.$inferInsert
