import {
  bigint,
  boolean,
  customType,
  index,
  integer,
  jsonb,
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
import { sql } from 'drizzle-orm'
import {
  createdAtColumn,
  idColumn,
  softDelete,
  updatedAtColumn,
} from './_columns'
import { mediaAssets } from './media'

export const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector'
  },
})

export const travelTypeEnum = pgEnum('travel_type', [
  'couple',
  'family',
  'honeymoon',
  'leisure',
  'adventure',
  'group',
])

export const packageCategoryEnum = pgEnum('package_category', [
  'adventure',
  'luxury',
  'honeymoon',
  'family',
  'cultural',
])

export const packageStatusEnum = pgEnum('package_status', [
  'draft',
  'published',
  'archived',
])

export interface TripFacts {
  groupSize?: string | undefined
  languages?: string | undefined
  ageRange?: string | undefined
  bestSeason?: string | undefined
  meals?: string | undefined
  transport?: string | undefined
  departureTime?: string | undefined
  petPolicy?: string | undefined
  startingPoint?: string | undefined
  endingPoint?: string | undefined
}

export const destinations = pgTable('destinations', {
  id: idColumn(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  region: text('region').notNull(),
  country: text('country').notNull().default('India'),
  continent: text('continent').notNull().default('Asia'),
  summary: text('summary'),
  heroMediaId: uuid('hero_media_id').references(() => mediaAssets.id, { onDelete: 'restrict' }),
  activitiesLabel: text('activities_label'),
  isFeatured: boolean('is_featured').notNull().default(false),
  isVendorTerritory: boolean('is_vendor_territory').notNull().default(false),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  ...softDelete(),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
})

export const travelThemes = pgTable('travel_themes', {
  id: idColumn(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  photoMediaId: uuid('photo_media_id').references(() => mediaAssets.id, { onDelete: 'restrict' }),
  linkUrl: text('link_url'),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
})

export const tourPackages = pgTable(
  'tour_packages',
  {
    id: idColumn(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id, { onDelete: 'restrict' }),
    locationLabel: text('location_label').notNull(),
    country: text('country').notNull().default('India'),
    days: integer('days').notNull(),
    nights: integer('nights').notNull(),
    travelType: travelTypeEnum('travel_type').notNull(),
    category: packageCategoryEnum('category').notNull(),
    pricePaise: bigint('price_paise', { mode: 'bigint' }).notNull(),
    originalPricePaise: bigint('original_price_paise', { mode: 'bigint' }),
    seatsAvailable: integer('seats_available').notNull().default(10),
    status: packageStatusEnum('status').notNull().default('draft'),
    isFeatured: boolean('is_featured').notNull().default(false),
    featuredRank: integer('featured_rank'),
    badgeLabel: text('badge_label'),
    shortDescription: text('short_description').notNull(),
    overview: text('overview').notNull(),
    highlights: text('highlights').array().notNull().default(sql`'{}'::text[]`),
    inclusions: text('inclusions').array().notNull().default(sql`'{}'::text[]`),
    exclusions: text('exclusions').array().notNull().default(sql`'{}'::text[]`),
    hotelName: text('hotel_name'),
    hotelStars: smallint('hotel_stars'),
    hotelRoom: text('hotel_room'),
    hotelAmenities: text('hotel_amenities').array().notNull().default(sql`'{}'::text[]`),
    tripFacts: jsonb('trip_facts').$type<TripFacts>(),
    coverMediaId: uuid('cover_media_id').references(() => mediaAssets.id, { onDelete: 'restrict' }),
    ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
    reviewsCount: integer('reviews_count').notNull().default(0),
    ratingDistribution: jsonb('rating_distribution')
      .notNull()
      .default({ '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }),
    popularityScore: numeric('popularity_score', { precision: 10, scale: 2 }).generatedAlwaysAs(
      sql`rating_avg * reviews_count`
    ),
    seoTitle: text('seo_title'),
    metaDescription: text('meta_description'),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce("location_label", '')), 'B') || setweight(to_tsvector('english', coalesce("short_description", '')), 'C')`
    ),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }),
    createdByUserId: uuid('created_by_user_id'),
    ...softDelete(),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index('tour_packages_status_dest_idx').on(table.status, table.destinationId),
    index('tour_packages_status_type_idx').on(table.status, table.travelType),
    index('tour_packages_status_price_idx').on(table.status, table.pricePaise),
    index('tour_packages_status_featured_idx').on(table.status, table.isFeatured, table.featuredRank),
    index('tour_packages_search_vector_idx').using('gin', table.searchVector),
    index('tour_packages_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
  ],
)

export const packageThemes = pgTable(
  'package_themes',
  {
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    themeId: uuid('theme_id')
      .notNull()
      .references(() => travelThemes.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.packageId, table.themeId] }),
  ],
)

export const packageMedia = pgTable(
  'package_media',
  {
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.packageId, table.mediaId] }),
  ],
)

export const itineraryDays = pgTable(
  'itinerary_days',
  {
    id: idColumn(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    dayNumber: integer('day_number').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    transport: text('transport'),
    meals: text('meals'),
    stay: text('stay'),
    activities: text('activities').array().notNull().default(sql`'{}'::text[]`),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex('itinerary_days_package_day_idx').on(table.packageId, table.dayNumber),
  ],
)

export const itineraryDayMedia = pgTable(
  'itinerary_day_media',
  {
    id: idColumn(),
    itineraryDayId: uuid('itinerary_day_id')
      .notNull()
      .references(() => itineraryDays.id, { onDelete: 'cascade' }),
    mediaId: uuid('media_id')
      .notNull()
      .references(() => mediaAssets.id, { onDelete: 'restrict' }),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAtColumn(),
  },
)

export const packageFaqs = pgTable(
  'package_faqs',
  {
    id: idColumn(),
    packageId: uuid('package_id')
      .notNull()
      .references(() => tourPackages.id, { onDelete: 'cascade' }),
    question: text('question').notNull(),
    answer: text('answer').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
)

export type Destination = typeof destinations.$inferSelect
export type NewDestination = typeof destinations.$inferInsert
export type TravelTheme = typeof travelThemes.$inferSelect
export type NewTravelTheme = typeof travelThemes.$inferInsert
export type TourPackage = typeof tourPackages.$inferSelect
export type NewTourPackage = typeof tourPackages.$inferInsert
export type PackageTheme = typeof packageThemes.$inferSelect
export type NewPackageTheme = typeof packageThemes.$inferInsert
export type PackageMedia = typeof packageMedia.$inferSelect
export type NewPackageMedia = typeof packageMedia.$inferInsert
export type ItineraryDay = typeof itineraryDays.$inferSelect
export type NewItineraryDay = typeof itineraryDays.$inferInsert
export type ItineraryDayMedia = typeof itineraryDayMedia.$inferSelect
export type NewItineraryDayMedia = typeof itineraryDayMedia.$inferInsert
export type PackageFaq = typeof packageFaqs.$inferSelect
export type NewPackageFaq = typeof packageFaqs.$inferInsert
