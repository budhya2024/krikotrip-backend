import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, primaryKeyId, softDelete, timestamps } from './_columns'
import { tourPackages } from './catalog'
import { enquiries } from './enquiries'
import { mediaAssets } from './media'

export const reviewStatusEnum = pgEnum('review_status', [
  'pending',
  'approved',
  'hidden',
])

export const reviewTripTypeEnum = pgEnum('review_trip_type', [
  'couple',
  'family',
  'friends',
  'solo',
])

export const reviewCreatedByEnum = pgEnum('review_created_by', [
  'customer',
  'admin',
])

export const reviews = pgTable(
  'reviews',
  {
    ...primaryKeyId(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    customerUserId: uuid('customer_user_id'),
    enquiryId: uuid('enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    authorLocation: text('author_location'),
    authorAvatarMediaId: uuid('author_avatar_media_id').references(() => mediaAssets.id, {
      onDelete: 'set null',
    }),
    authorAvatarUrl: text('author_avatar_url'),
    tripType: reviewTripTypeEnum('trip_type'),
    title: text('title'),
    comment: text('comment').notNull(),
    rating: smallint('rating').notNull(),
    status: reviewStatusEnum('status').notNull().default('pending'),
    showOnPackage: boolean('show_on_package').notNull().default(false),
    showOnHome: boolean('show_on_home').notNull().default(false),
    verifiedBooking: boolean('verified_booking').notNull().default(false),
    adminReply: text('admin_reply'),
    adminRepliedAt: timestamp('admin_replied_at', { withTimezone: true, mode: 'date' }),
    helpfulCount: integer('helpful_count').notNull().default(0),
    createdBy: reviewCreatedByEnum('created_by').notNull().default('customer'),
    ...softDelete(),
    ...timestamps(),
  },
  (table) => [
    check('review_rating_range', sql`${table.rating} >= 1 AND ${table.rating} <= 5`),
    check(
      'review_visibility_approved_check',
      sql`(${table.showOnPackage} = false AND ${table.showOnHome} = false) OR ${table.status} = 'approved'`,
    ),
    uniqueIndex('reviews_customer_package_unique_idx')
      .on(table.customerUserId, table.packageId)
      .where(sql`${table.deletedAt} IS NULL AND ${table.customerUserId} IS NOT NULL`),
    index('reviews_package_status_idx').on(table.packageId, table.status),
    index('reviews_show_on_home_idx').on(table.showOnHome, table.status),
    index('reviews_created_at_idx').on(table.createdAt),
  ],
)

export const reviewHelpfulVotes = pgTable(
  'review_helpful_votes',
  {
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    voterUserId: uuid('voter_user_id').notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.reviewId, table.voterUserId] }),
    index('review_helpful_votes_review_idx').on(table.reviewId),
  ],
)

export const reviewMedia = pgTable(
  'review_media',
  {
    reviewId: uuid('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAtColumn(),
  },
  (table) => [
    primaryKey({ columns: [table.reviewId, table.mediaId] }),
  ],
)
