import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SQL } from 'bun'

const sourceUrl = process.env.NEON_SOURCE_DATABASE_URL
const targetUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL

if (!sourceUrl || !targetUrl) {
  process.stderr.write('NEON_SOURCE_DATABASE_URL and DATABASE_URL must be set.\n')
  process.exit(1)
}

if (new URL(targetUrl).hostname.endsWith('neon.tech')) {
  process.stderr.write('Refusing to import into a Neon database. DATABASE_URL must be the self-hosted target.\n')
  process.exit(1)
}

interface NeonAuthUser {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image: string | null
  banned: boolean | null
  banReason: string | null
  banExpires: Date | null
  createdAt: Date
  updatedAt: Date
}

const source = new SQL(sourceUrl)
const target = new SQL(targetUrl)

const listPublicTables = async (database: SQL): Promise<string[]> => {
  const rows: { name: string }[] = await database`
    select table_name as name from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
    order by table_name`
  return rows.map((row) => row.name)
}

const listPublicSequences = async (database: SQL): Promise<string[]> => {
  const rows: { name: string }[] = await database`
    select sequence_name as name from information_schema.sequences
    where sequence_schema = 'public'
    order by sequence_name`
  return rows.map((row) => row.name)
}

const listSourceOnlyRelations = async (): Promise<string[]> => {
  const [sourceTables, sourceSequences, targetTables, targetSequences] = await Promise.all([
    listPublicTables(source),
    listPublicSequences(source),
    listPublicTables(target),
    listPublicSequences(target),
  ])
  const targetRelations = new Set([...targetTables, ...targetSequences])
  return [...sourceTables, ...sourceSequences].filter((name) => !targetRelations.has(name))
}

const countRows = async (database: SQL, table: string): Promise<number> => {
  const [row]: { n: number }[] = await database.unsafe(`select count(*)::int as n from public."${table}"`)
  return row?.n ?? 0
}

const assertTargetIsEmpty = async (tables: string[]) => {
  for (const table of tables) {
    if ((await countRows(target, table)) > 0) {
      throw new Error(`Target table "${table}" already has rows. Import only into a freshly migrated database.`)
    }
  }
}

const runCommand = (command: string[]) => {
  const result = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'pipe' })
  if (result.exitCode !== 0) {
    throw new Error(`${command[0]} failed: ${result.stderr.toString()}`)
  }
}

const copyPublicData = (dumpFile: string, skippedTables: string[]) => {
  runCommand([
    'pg_dump',
    ...skippedTables.map((table) => `--exclude-table=public."${table}"`),
    '--data-only',
    '--schema=public',
    '--no-owner',
    '--no-privileges',
    '--disable-triggers',
    `--file=${dumpFile}`,
    `--dbname=${sourceUrl}`,
  ])
  runCommand(['psql', '--quiet', '--single-transaction', '-v', 'ON_ERROR_STOP=1', `--file=${dumpFile}`, `--dbname=${targetUrl}`])
}

const copyAuthUsers = async (): Promise<number> => {
  const authUsers: NeonAuthUser[] = await source`
    select id, name, email, "emailVerified", image, banned, "banReason", "banExpires", "createdAt", "updatedAt"
    from neon_auth."user"`

  await target.begin(async (transaction) => {
    for (const user of authUsers) {
      await transaction`
        insert into users (id, email, name, image, email_verified_at, banned, ban_reason, ban_expires_at, created_at, updated_at)
        values (
          ${user.id}, ${user.email}, ${user.name}, ${user.image},
          ${user.emailVerified ? user.updatedAt : null},
          ${user.banned ?? false}, ${user.banReason}, ${user.banExpires},
          ${user.createdAt}, ${user.updatedAt}
        )`
    }
  })
  return authUsers.length
}

const reportCounts = async (tables: string[]) => {
  const sourceTables = new Set(await listPublicTables(source))
  let mismatches = 0
  for (const table of tables) {
    const targetCount = await countRows(target, table)
    const sourceCount = sourceTables.has(table) ? await countRows(source, table) : null
    const matches = sourceCount === null || sourceCount === targetCount
    if (!matches) mismatches += 1
    process.stdout.write(`${matches ? 'ok  ' : 'DIFF'} ${table.padEnd(32)} source=${sourceCount ?? '-'} target=${targetCount}\n`)
  }
  return mismatches
}

const workDir = mkdtempSync(join(tmpdir(), 'krikotrip-import-'))
try {
  const tables = await listPublicTables(target)
  await assertTargetIsEmpty(tables)

  const skippedTables = await listSourceOnlyRelations()
  for (const relation of skippedTables) {
    process.stdout.write(`Skipping source-only relation "${relation}".\n`)
  }

  copyPublicData(join(workDir, 'public-data.sql'), skippedTables)
  process.stdout.write('Copied public schema data.\n')

  const userCount = await copyAuthUsers()
  process.stdout.write(`Copied ${userCount} users from neon_auth.user.\n`)

  const mismatches = await reportCounts(tables)
  process.stdout.write(mismatches === 0 ? 'Import complete: all row counts match.\n' : `Import finished with ${mismatches} mismatched tables.\n`)
  process.exitCode = mismatches === 0 ? 0 : 1
} finally {
  rmSync(workDir, { recursive: true, force: true })
  await source.close()
  await target.close()
}
