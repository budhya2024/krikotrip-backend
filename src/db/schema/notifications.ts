import { index, integer, jsonb, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, timestamps } from './_columns'

export const notificationTypeEnum = pgEnum('notification_type', [
  'booking',
  'review',
  'vendor',
  'contact',
])

export const adminNotifications = pgTable(
  'admin_notifications',
  {
    id: idColumn(),
    type: notificationTypeEnum('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    targetTab: text('target_tab'),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAtColumn(),
  },
  (table) => [
    index('admin_notifications_read_at_idx').on(table.readAt),
    index('admin_notifications_created_at_idx').on(table.createdAt),
    index('admin_notifications_type_idx').on(table.type),
  ],
)

export const emailOutboxStatusEnum = pgEnum('email_outbox_status', [
  'pending',
  'sending',
  'sent',
  'failed',
])

export const emailOutbox = pgTable(
  'email_outbox',
  {
    id: idColumn(),
    template: text('template').notNull(),
    toEmail: text('to_email').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: emailOutboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    lastError: text('last_error'),
    providerMessageId: text('provider_message_id'),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    index('email_outbox_status_attempt_idx').on(table.status, table.nextAttemptAt),
    index('email_outbox_created_at_idx').on(table.createdAt),
  ],
)
