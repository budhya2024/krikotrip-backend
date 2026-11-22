import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import {
  idColumn,
  softDelete,
  timestamps,
} from './_columns'
import { mediaAssets } from './media'
import { destinations } from './catalog'

export const faqScopeEnum = pgEnum('faq_scope', [
  'general',
  'contact',
])

export const faqCategoryEnum = pgEnum('faq_category', [
  'general',
  'booking_payments',
  'cancellation_refund',
  'permits_guidelines',
])

export const revalidationOutboxStatusEnum = pgEnum('revalidation_outbox_status', [
  'pending',
  'processing',
  'completed',
  'failed',
])

export const homeOffers = pgTable(
  'home_offers',
  {
    id: idColumn(),
    title: text('title').notNull(),
    badgeLabel: text('badge_label'),
    photoMediaId: uuid('photo_media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    linkUrl: text('link_url').notNull(),
    validFrom: date('valid_from'),
    validUntil: date('valid_until'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
    ...softDelete(),
  },
  (table) => [
    index('home_offers_display_order_idx').on(table.displayOrder),
    index('home_offers_is_active_idx').on(table.isActive),
  ],
)

export const trendingVideos = pgTable(
  'trending_videos',
  {
    id: idColumn(),
    title: text('title').notNull(),
    destinationId: uuid('destination_id').references(() => destinations.id, {
      onDelete: 'set null',
    }),
    videoMediaId: uuid('video_media_id').references(() => mediaAssets.id, {
      onDelete: 'set null',
    }),
    videoUrl: text('video_url'),
    thumbnailMediaId: uuid('thumbnail_media_id').references(() => mediaAssets.id, {
      onDelete: 'set null',
    }),
    thumbnailUrl: text('thumbnail_url'),
    durationSeconds: integer('duration_seconds'),
    viewsLabel: text('views_label'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
    ...softDelete(),
  },
  (table) => [
    index('trending_videos_display_order_idx').on(table.displayOrder),
    index('trending_videos_is_active_idx').on(table.isActive),
    index('trending_videos_destination_id_idx').on(table.destinationId),
  ],
)

export const faqs = pgTable(
  'faqs',
  {
    id: idColumn(),
    scope: faqScopeEnum('scope').notNull().default('general'),
    category: faqCategoryEnum('category').notNull().default('general'),
    question: text('question').notNull(),
    answer: text('answer').notNull(),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
    ...softDelete(),
  },
  (table) => [
    index('faqs_scope_idx').on(table.scope),
    index('faqs_category_idx').on(table.category),
    index('faqs_display_order_idx').on(table.displayOrder),
    index('faqs_is_active_idx').on(table.isActive),
  ],
)

export const revalidationOutbox = pgTable(
  'revalidation_outbox',
  {
    id: idColumn(),
    tags: text('tags').array().notNull(),
    status: revalidationOutboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' })
      .defaultNow()
      .notNull(),
    lastError: text('last_error'),
    ...timestamps(),
  },
  (table) => [
    index('revalidation_outbox_status_attempt_idx').on(table.status, table.nextAttemptAt),
  ],
)

export const galleryAspectEnum = pgEnum('gallery_aspect', [
  'landscape',
  'portrait',
  'wide',
])

export const galleryCategories = pgTable(
  'gallery_categories',
  {
    id: idColumn(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    displayOrder: integer('display_order').notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    index('gallery_categories_slug_idx').on(table.slug),
    index('gallery_categories_display_order_idx').on(table.displayOrder),
  ],
)

export const galleryItems = pgTable(
  'gallery_items',
  {
    id: idColumn(),
    title: text('title').notNull(),
    location: text('location'),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => galleryCategories.id, { onDelete: 'restrict' }),
    imageMediaId: uuid('image_media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    aspect: galleryAspectEnum('aspect').notNull().default('landscape'),
    displayOrder: integer('display_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
    ...softDelete(),
  },
  (table) => [
    index('gallery_items_category_id_idx').on(table.categoryId),
    index('gallery_items_display_order_idx').on(table.displayOrder),
    index('gallery_items_is_active_idx').on(table.isActive),
  ],
)

export const blogStatusEnum = pgEnum('blog_status', [
  'draft',
  'scheduled',
  'published',
])

export const blogCategories = pgTable(
  'blog_categories',
  {
    id: idColumn(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    displayOrder: integer('display_order').notNull().default(0),
    ...timestamps(),
  },
  (table) => [
    index('blog_categories_slug_idx').on(table.slug),
    index('blog_categories_display_order_idx').on(table.displayOrder),
  ],
)

export const blogPosts = pgTable(
  'blog_posts',
  {
    id: idColumn(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    excerpt: text('excerpt').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    coverMediaId: uuid('cover_media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    coverAlt: text('cover_alt'),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => blogCategories.id, { onDelete: 'restrict' }),
    destinationId: uuid('destination_id')
      .references(() => destinations.id, { onDelete: 'set null' }),
    locationLabel: text('location_label'),
    badgeLabel: text('badge_label'),
    tags: text('tags').array().notNull().default([]),
    authorName: text('author_name').notNull().default('Admin'),
    authorRole: text('author_role').notNull().default('Editor'),
    authorAvatarMediaId: uuid('author_avatar_media_id')
      .references(() => mediaAssets.id, { onDelete: 'set null' }),
    readTimeMinutes: integer('read_time_minutes').notNull().default(5),
    status: blogStatusEnum('status').notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    viewsCount: bigint('views_count', { mode: 'number' }).notNull().default(0),
    seoTitle: text('seo_title'),
    metaDescription: text('meta_description'),
    canonicalUrl: text('canonical_url'),
    focusKeywords: text('focus_keywords').array().notNull().default([]),
    ...timestamps(),
    ...softDelete(),
  },
  (table) => [
    index('blog_posts_slug_idx').on(table.slug),
    index('blog_posts_category_id_idx').on(table.categoryId),
    index('blog_posts_destination_id_idx').on(table.destinationId),
    index('blog_posts_status_idx').on(table.status),
    index('blog_posts_published_at_idx').on(table.publishedAt),
  ],
)
