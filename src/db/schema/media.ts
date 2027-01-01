import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core'
import {
  createdAtColumn,
  idColumn,
  softDelete,
  updatedAtColumn,
} from './_columns'

export const mediaSourceEnum = pgEnum('media_source', ['storage', 'external'])
export const mediaKindEnum = pgEnum('media_kind', ['image', 'video', 'document'])
export const mediaStatusEnum = pgEnum('media_status', ['pending', 'ready', 'failed'])
export const mediaPurposeEnum = pgEnum('media_purpose', [
  'package',
  'itinerary',
  'blog_cover',
  'blog_author',
  'gallery',
  'offer',
  'theme',
  'destination',
  'video',
  'video_thumbnail',
  'avatar',
  'review',
  'vendor_document',
])

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: idColumn(),
    source: mediaSourceEnum('source').notNull(),
    bucket: text('bucket'),
    objectKey: text('object_key').unique(),
    externalUrl: text('external_url'),
    kind: mediaKindEnum('kind').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    width: integer('width'),
    height: integer('height'),
    durationSeconds: integer('duration_seconds'),
    altText: text('alt_text'),
    purpose: mediaPurposeEnum('purpose').notNull(),
    status: mediaStatusEnum('status').notNull().default('ready'),
    uploadedByUserId: text('uploaded_by_user_id'),
    unusedSince: timestamp('unused_since', { withTimezone: true, mode: 'date' }),
    ...softDelete(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    check(
      'media_assets_source_valid_check',
      sql`(${table.source} = 'storage' AND ${table.objectKey} IS NOT NULL) OR (${table.source} = 'external' AND ${table.externalUrl} IS NOT NULL)`,
    ),
  ],
)

export type MediaAsset = typeof mediaAssets.$inferSelect
export type NewMediaAsset = typeof mediaAssets.$inferInsert
