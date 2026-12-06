import { z } from 'zod'

const commaSeparatedOrigins = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(z.array(z.url()).min(1))

const optionalUrl = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined)
  .pipe(z.url().optional())

const commaSeparatedHosts = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter((host) => host.length > 0),
  )
  .pipe(z.array(z.string().regex(/^[a-z0-9.-]+$/)))

const commaSeparatedEntries = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
  )

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  CORS_ALLOWED_ORIGINS: commaSeparatedOrigins,
  JSON_BODY_LIMIT: z.string().default('100kb'),
  DATABASE_URL: z.url(),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  JWT_SECRET: z.string().min(32),
  AUTH_COOKIE_DOMAIN: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  AWS_ACCESS_KEY_ID: z.string().min(1),
  AWS_SECRET_ACCESS_KEY: z.string().min(1),
  AWS_ENDPOINT_URL_S3: z.url(),
  AWS_REGION: z.string().min(1),
  STORAGE_PUBLIC_BUCKET: z.string().min(3),
  STORAGE_PRIVATE_BUCKET: z.string().min(3),
  PUBLIC_MEDIA_BASE_URL: optionalUrl,
  SAFE_LINK_HOSTS: commaSeparatedHosts.default(['krikotrip.com', 'www.krikotrip.com']),
  ADMIN_IP_ALLOWLIST: commaSeparatedEntries.optional(),
  SITE_URL: z.url().default('http://localhost:3000'),
  VENDOR_PORTAL_URL: z.url().default('http://localhost:5175'),
  REVALIDATE_SECRET: z.string().min(16).default('development-revalidate-secret-krikotrip-2026'),
  EXPOSE_OPENAPI: z
    .string()
    .optional()
    .transform((value) => value === 'true' || value === '1')
    .default(false),
  JOBS_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === undefined || value === 'true' || value === '1')
    .default(true),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('KrikoTrip <no-reply@krikotrip.com>'),
  MAILER_ADAPTER: z.enum(['resend', 'log']).default('log'),
}).refine((config) => config.MAILER_ADAPTER !== 'resend' || config.RESEND_API_KEY, {
  path: ['RESEND_API_KEY'],
  message: 'RESEND_API_KEY is required when MAILER_ADAPTER is resend',
})

export type Env = z.infer<typeof envSchema>

if (process.env.NODE_ENV === 'test') {
  process.env.CORS_ALLOWED_ORIGINS ??= 'http://localhost:3000'
  process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/test'
  process.env.JWT_SECRET ??= 'test-jwt-secret-that-is-at-least-32-characters'
  process.env.AWS_ACCESS_KEY_ID ??= 'test'
  process.env.AWS_SECRET_ACCESS_KEY ??= 'test'
  process.env.AWS_ENDPOINT_URL_S3 ??= 'https://s3.example.com'
  process.env.AWS_REGION ??= 'us-east-2'
  process.env.STORAGE_PUBLIC_BUCKET ??= 'test-public'
  process.env.STORAGE_PRIVATE_BUCKET ??= 'test-private'
  process.env.SITE_URL ??= 'http://localhost:3000'
  process.env.REVALIDATE_SECRET ??= 'test-revalidate-secret-32-chars-long!'
  process.env.MAILER_ADAPTER ??= 'log'
  process.env.EMAIL_FROM ??= 'KrikoTrip <no-reply@krikotrip.com>'
}

const parsedEnv = envSchema.safeParse(process.env)

if (!parsedEnv.success) {
  throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsedEnv.error)}`)
}

export const env: Env = parsedEnv.data
export const isProduction = env.NODE_ENV === 'production'
