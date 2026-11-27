import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'
import { withVerifiedSsl } from '@/db/connection-string'

const resolveMigrationUrl = (): string => {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL
  if (!url) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set to run migrations')
  }
  return url
}

const runMigrations = async () => {
  const pool = new Pool({ connectionString: withVerifiedSsl(resolveMigrationUrl()), max: 1 })
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: new URL('../../drizzle', import.meta.url).pathname,
    })
    process.stdout.write('Database migrations applied\n')
  } finally {
    await pool.end()
  }
}

await runMigrations()
