import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, primaryKeyId, softDelete, updatedAtColumn } from './_columns'
import { mediaAssets } from './media'

export const loyaltyTierEnum = pgEnum('loyalty_tier', [
  'silver_explorer',
  'gold_explorer',
  'platinum_elite',
])

export const loyaltyEntryTypeEnum = pgEnum('loyalty_entry_type', [
  'reserve',
  'release',
  'commit',
  'earn',
  'adjust',
  'expire',
])

export const customerProfiles = pgTable(
  'customer_profiles',
  {
    userId: uuid('user_id').primaryKey(),
    fullName: text('full_name'),
    phoneCountryCode: text('phone_country_code'),
    phone: text('phone'),
    phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true, mode: 'date' }),
    location: text('location'),
    bio: text('bio'),
    avatarMediaId: uuid('avatar_media_id').references(() => mediaAssets.id, {
      onDelete: 'restrict',
    }),
    loyaltyPointsBalance: integer('loyalty_points_balance').notNull().default(0),
    loyaltyPointsLifetime: integer('loyalty_points_lifetime').notNull().default(0),
    tier: loyaltyTierEnum('tier').notNull().default('silver_explorer'),
    profileCompletedAt: timestamp('profile_completed_at', { withTimezone: true, mode: 'date' }),
    marketingOptIn: boolean('marketing_opt_in').notNull().default(false),
    ...softDelete(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      'customer_profiles_loyalty_balance_check',
      sql`${table.loyaltyPointsBalance} >= 0`,
    ),
  ],
)

export const loyaltyLedger = pgTable(
  'loyalty_ledger',
  {
    ...primaryKeyId(),
    customerUserId: uuid('customer_user_id')
      .notNull()
      .references(() => customerProfiles.userId, { onDelete: 'cascade' }),
    enquiryId: uuid('enquiry_id'),
    entryType: loyaltyEntryTypeEnum('entry_type').notNull(),
    points: integer('points').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    note: text('note'),
    createdByUserId: uuid('created_by_user_id'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('loyalty_ledger_customer_idx').on(table.customerUserId, table.createdAt),
    index('loyalty_ledger_enquiry_idx').on(table.enquiryId),
  ],
)

export type CustomerProfile = typeof customerProfiles.$inferSelect
export type InsertCustomerProfile = typeof customerProfiles.$inferInsert
export type LoyaltyLedgerEntry = typeof loyaltyLedger.$inferSelect
export type InsertLoyaltyLedgerEntry = typeof loyaltyLedger.$inferInsert
