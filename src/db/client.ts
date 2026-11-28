import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { env } from '@/config/env'
import { withVerifiedSsl } from '@/db/connection-string'
import { logger } from '@/shared/logger'
import * as schema from '@/db/schema'

export const pool = new Pool({
  connectionString: withVerifiedSsl(env.DATABASE_URL),
  max: env.DATABASE_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 30_000,
})

pool.on('error', (error) => {
  logger.error({ err: error }, 'Idle database client error')
})

pool.on('connect', (client) => {
  client.on('error', (error) => {
    logger.warn({ err: error }, 'Database connection dropped; the affected query will fail and the pool will reconnect')
  })
})

export const db = drizzle({ client: pool, schema, casing: 'snake_case' })

export type Database = typeof db

export const pingDatabase = async () => {
  await pool.query('select 1')
}

export type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0]
