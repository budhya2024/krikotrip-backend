import { sql } from 'drizzle-orm'
import {
  boolean,
  customType,
  index,
  inet,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, timestamps } from './_columns'

const citext = customType<{ data: string }>({
  dataType: () => 'citext',
})

export const authAudienceEnum = pgEnum('auth_audience', ['admin', 'customer', 'vendor'])

export const authEmailCodePurposeEnum = pgEnum('auth_email_code_purpose', [
  'sign_in',
  'verify_email',
  'reset_password',
])

export const users = pgTable(
  'users',
  {
    id: idColumn(),
    email: citext('email').notNull(),
    name: text('name').notNull(),
    image: text('image'),
    passwordHash: text('password_hash'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true, mode: 'date' }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true, mode: 'date' }),
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpiresAt: timestamp('ban_expires_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [uniqueIndex('users_email_unique').on(table.email)],
)

export const authRefreshTokens = pgTable(
  'auth_refresh_tokens',
  {
    id: idColumn(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    familyId: uuid('family_id').notNull(),
    audience: authAudienceEnum('audience').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    replacedById: uuid('replaced_by_id'),
    userAgent: text('user_agent'),
    ip: inet('ip'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('auth_refresh_tokens_token_hash_unique').on(table.tokenHash),
    index('auth_refresh_tokens_user_id_idx').on(table.userId),
    index('auth_refresh_tokens_family_id_idx').on(table.familyId),
  ],
)

export const authEmailCodes = pgTable(
  'auth_email_codes',
  {
    id: idColumn(),
    email: citext('email').notNull(),
    purpose: authEmailCodePurposeEnum('purpose').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('auth_email_codes_lookup_idx').on(table.email, table.purpose, table.createdAt),
    index('auth_email_codes_expires_at_idx')
      .on(table.expiresAt)
      .where(sql`${table.consumedAt} is null`),
  ],
)
