import { index, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAtColumn, idColumn, softDelete, timestamps } from './_columns'
import { emailOutbox } from './notifications'

export const contactMessageStatusEnum = pgEnum('contact_message_status', [
  'unread',
  'read',
  'replied',
  'archived',
])

export const newsletterSubscriberStatusEnum = pgEnum('newsletter_subscriber_status', [
  'subscribed',
  'unsubscribed',
])

export const contactMessages = pgTable(
  'contact_messages',
  {
    id: idColumn(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    phoneCountryCode: text('phone_country_code').default('+91').notNull(),
    phone: text('phone').notNull(),
    subject: text('subject').notNull(),
    message: text('message').notNull(),
    consentAt: timestamp('consent_at', { withTimezone: true, mode: 'date' }).notNull(),
    status: contactMessageStatusEnum('status').default('unread').notNull(),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'date' }),
    lastRepliedAt: timestamp('last_replied_at', { withTimezone: true, mode: 'date' }),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    ...softDelete(),
    ...timestamps(),
  },
  (table) => [
    index('contact_messages_status_idx').on(table.status),
    index('contact_messages_created_at_idx').on(table.createdAt),
    index('contact_messages_deleted_at_idx').on(table.deletedAt),
  ],
)

export const contactReplies = pgTable(
  'contact_replies',
  {
    id: idColumn(),
    contactMessageId: uuid('contact_message_id')
      .notNull()
      .references(() => contactMessages.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    sentByUserId: text('sent_by_user_id').notNull(),
    emailOutboxId: uuid('email_outbox_id').references(() => emailOutbox.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAtColumn(),
  },
  (table) => [index('contact_replies_message_id_idx').on(table.contactMessageId)],
)

export const newsletterSubscribers = pgTable(
  'newsletter_subscribers',
  {
    id: idColumn(),
    email: text('email').notNull().unique(),
    status: newsletterSubscriberStatusEnum('status').default('subscribed').notNull(),
    source: text('source'),
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    subscribedAt: timestamp('subscribed_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true, mode: 'date' }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex('newsletter_subscribers_email_idx').on(table.email),
    index('newsletter_subscribers_status_idx').on(table.status),
  ],
)

export type ContactMessage = typeof contactMessages.$inferSelect
export type InsertContactMessage = typeof contactMessages.$inferInsert

export type ContactReply = typeof contactReplies.$inferSelect
export type InsertContactReply = typeof contactReplies.$inferInsert

export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect
export type InsertNewsletterSubscriber = typeof newsletterSubscribers.$inferInsert
