import { pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { createdAtColumn, updatedAtColumn } from './_columns'
import { mediaAssets } from './media'

export const adminProfiles = pgTable('admin_profiles', {
  userId: uuid('user_id').primaryKey(),
  phone: text('phone'),
  avatarMediaId: uuid('avatar_media_id').references(() => mediaAssets.id, {
    onDelete: 'restrict',
  }),
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
})
