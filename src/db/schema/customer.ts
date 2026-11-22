import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, softDelete, updatedAtColumn } from './_columns'
import { mediaAssets } from './media'

export const loyaltyTierEnum = pgEnum('loyalty_tier', [
  'silver_explorer',
  'gold_explorer',
  'platinum_elite',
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
