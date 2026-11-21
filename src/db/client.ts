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
  connectionTimeoutMillis: 10_000,
})

pool.on('error', (error) => {
  logger.error({ err: error }, 'Idle database client error')
})

export const db = drizzle({ client: pool, schema, casing: 'snake_case' })

export type Database = typeof db

export const pingDatabase = async () => {
  await pool.query('select 1')
}
