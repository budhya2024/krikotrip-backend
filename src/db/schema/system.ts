import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAtColumn, primaryKeyId, timestamps } from './_columns'

export const actorTypeEnum = pgEnum('actor_type', [
  'super_admin',
  'customer',
  'vendor_member',
  'system',
])

export const systemSettings = pgTable(
  'system_settings',
  {
    id: integer('id').primaryKey().default(1),
    superAdminUserId: uuid('super_admin_user_id'),
    agencyName: text('agency_name').notNull().default('KrikoTrip'),
    tagline: text('tagline'),
    contactEmail: text('contact_email').notNull().default('support@krikotrip.com'),
    supportPhone: text('support_phone').notNull().default('+91 98765 43210'),
    whatsappNumber: text('whatsapp_number'),
    address: text('address'),
    mapEmbedUrl: text('map_embed_url'),
    currency: text('currency').notNull().default('INR'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    bookingAutoConfirm: boolean('booking_auto_confirm').notNull().default(false),
    emailNotifications: boolean('email_notifications').notNull().default(true),
    smsAlerts: boolean('sms_alerts').notNull().default(false),
    socialLinks: jsonb('social_links').$type<Record<string, string>>().notNull().default({}),
    homeStats: jsonb('home_stats')
      .$type<Array<{ label: string; value: string; icon?: string | undefined }>>()
      .notNull()
      .default([]),
    loyaltyConfig: jsonb('loyalty_config').$type<Record<string, unknown>>().notNull().default({}),
    reviewConfig: jsonb('review_config')
      .$type<{ autoApproveVerified: boolean }>()
      .notNull()
      .default({ autoApproveVerified: false }),
    vendorResponseHours: integer('vendor_response_hours').notNull().default(24),
    vendorCancelCutoffDays: integer('vendor_cancel_cutoff_days').notNull().default(3),
    updatedByUserId: uuid('updated_by_user_id'),
    ...timestamps(),
  },
  (table) => [
    check('system_settings_single_row_check', sql`${table.id} = 1`),
    check('system_settings_vendor_response_hours_check', sql`${table.vendorResponseHours} > 0`),
    check(
      'system_settings_vendor_cancel_cutoff_days_check',
      sql`${table.vendorCancelCutoffDays} BETWEEN 0 AND 30`,
    ),
  ],
)

export const auditLogs = pgTable(
  'audit_logs',
  {
    ...primaryKeyId(),
    actorUserId: text('actor_user_id'),
    actorType: actorTypeEnum('actor_type').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    changes: jsonb('changes').$type<Record<string, unknown>>(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('audit_logs_entity_idx').on(table.entityType, table.entityId),
    index('audit_logs_actor_idx').on(table.actorType, table.actorUserId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
)

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    ...primaryKeyId(),
    key: text('key').notNull(),
    scope: text('scope').notNull(),
    userId: text('user_id'),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: jsonb('response_body').$type<unknown>(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex('idempotency_keys_scope_key_idx').on(table.scope, table.key),
    index('idempotency_keys_expires_at_idx').on(table.expiresAt),
  ],
)

export type SystemSettings = typeof systemSettings.$inferSelect
export type InsertSystemSettings = typeof systemSettings.$inferInsert
export type AuditLog = typeof auditLogs.$inferSelect
export type InsertAuditLog = typeof auditLogs.$inferInsert
export type IdempotencyKey = typeof idempotencyKeys.$inferSelect
export type InsertIdempotencyKey = typeof idempotencyKeys.$inferInsert
