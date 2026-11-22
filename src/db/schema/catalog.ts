import { boolean, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import {
  createdAtColumn,
  idColumn,
  softDelete,
  updatedAtColumn,
} from './_columns'
import { mediaAssets } from './media'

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

export type Destination = typeof destinations.$inferSelect
export type NewDestination = typeof destinations.$inferInsert
export type TravelTheme = typeof travelThemes.$inferSelect
export type NewTravelTheme = typeof travelThemes.$inferInsert
