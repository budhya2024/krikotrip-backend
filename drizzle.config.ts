import { defineConfig } from 'drizzle-kit'
import { withVerifiedSsl } from './src/db/connection-string'

const migrationUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL

if (!migrationUrl) {
  throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set to run drizzle-kit')
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: withVerifiedSsl(migrationUrl) },
  schemaFilter: ['public'],
  casing: 'snake_case',
  strict: true,
  verbose: true,
})
