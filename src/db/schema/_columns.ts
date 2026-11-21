import { sql } from 'drizzle-orm'
import { timestamp, uuid } from 'drizzle-orm/pg-core'

export const idColumn = () => uuid('id').primaryKey().default(sql`uuidv7()`)

export const createdAtColumn = () =>
  timestamp('created_at', { withTimezone: true, mode: 'date' }).defaultNow().notNull()

export const updatedAtColumn = () =>
  timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date())

export const deletedAtColumn = () =>
  timestamp('deleted_at', { withTimezone: true, mode: 'date' })

export const primaryKeyId = () => ({
  id: idColumn(),
})

export const timestamps = () => ({
  createdAt: createdAtColumn(),
  updatedAt: updatedAtColumn(),
})

export const softDelete = () => ({
  deletedAt: deletedAtColumn(),
})
