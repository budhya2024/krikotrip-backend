import { eq } from 'drizzle-orm'
import { db, pool } from '@/db/client'
import { adminProfiles, systemSettings, users } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { normalizeEmail } from '@/modules/auth/auth.policy'
import { setPasswordByEmail } from '@/modules/auth/auth.service'
import { promptHidden, promptLine } from './prompt'

const ADMIN_PASSWORD_MIN_LENGTH = 14

interface CliOptions {
  email: string
  name: string | null
  makeSuperAdmin: boolean
  replace: boolean
}

const readFlagValue = (args: string[], flag: string): string | null => {
  const inline = args.find((arg) => arg.startsWith(`${flag}=`))
  if (inline) return inline.slice(flag.length + 1)
  const index = args.indexOf(flag)
  return index >= 0 ? (args[index + 1] ?? null) : null
}

const parseOptions = (args: string[]): CliOptions => {
  const email = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--name')
  if (!email) {
    process.stderr.write('Usage: bun run admin:set-password <email> [--name "Full Name"] [--super-admin] [--replace]\n')
    process.exit(1)
  }
  return {
    email: normalizeEmail(email),
    name: readFlagValue(args, '--name'),
    makeSuperAdmin: args.includes('--super-admin'),
    replace: args.includes('--replace'),
  }
}

const passwordProblem = (password: string): string | null => {
  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) return `use at least ${ADMIN_PASSWORD_MIN_LENGTH} characters`
  if (!/[a-z]/.test(password)) return 'add a lowercase letter'
  if (!/[A-Z]/.test(password)) return 'add an uppercase letter'
  if (!/[0-9]/.test(password)) return 'add a number'
  if (!/[^a-zA-Z0-9]/.test(password)) return 'add a special character'
  return null
}

const promptNewPassword = async (): Promise<string> => {
  while (true) {
    const password = await promptHidden(`New password (min ${ADMIN_PASSWORD_MIN_LENGTH} chars, mixed case, number, symbol): `)
    const problem = passwordProblem(password)
    if (problem) {
      process.stderr.write(`Password too weak: ${problem}.\n`)
      continue
    }
    if ((await promptHidden('Confirm password: ')) !== password) {
      process.stderr.write('Passwords do not match.\n')
      continue
    }
    return password
  }
}

const ensureUser = async (options: CliOptions) => {
  const [existing] = await db.select().from(users).where(eq(users.email, options.email)).limit(1)
  if (existing) return existing
  const name = options.name ?? (await promptLine(`No account for ${options.email}. Full name to create it: `))
  if (!name.trim()) {
    process.stderr.write('A name is required to create the account.\n')
    process.exit(1)
  }
  const [created] = await db
    .insert(users)
    .values({ email: options.email, name: name.trim(), emailVerifiedAt: new Date() })
    .returning()
  if (!created) throw new Error('Failed to create the account')
  process.stdout.write(`Created account for ${options.email}.\n`)
  return created
}

const assignSuperAdmin = async (userId: string, email: string, replace: boolean) => {
  const [settings] = await db.select({ superAdminUserId: systemSettings.superAdminUserId }).from(systemSettings).limit(1)
  const currentAdminId = settings?.superAdminUserId ?? null
  if (currentAdminId === userId) return

  if (currentAdminId && !replace) {
    process.stderr.write('Another account is already super admin. Pass --replace to hand over super admin access.\n')
    process.exit(1)
  }
  if (currentAdminId && (await promptLine('Type REPLACE_SUPER_ADMIN to confirm: ')) !== 'REPLACE_SUPER_ADMIN') {
    process.stderr.write('Confirmation did not match. Super admin unchanged.\n')
    process.exit(1)
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(systemSettings)
      .values({ id: 1, superAdminUserId: userId, contactEmail: email })
      .onConflictDoUpdate({ target: systemSettings.id, set: { superAdminUserId: userId } })
    await tx.insert(adminProfiles).values({ userId }).onConflictDoNothing()
    await auditLog(tx, {
      actorUserId: userId,
      actorType: 'system',
      action: 'super_admin.assigned',
      entityType: 'system_settings',
      entityId: '1',
      changes: { superAdminUserId: userId, previousSuperAdminUserId: currentAdminId },
    })
  })
  process.stdout.write('Super admin access assigned.\n')
}

const run = async () => {
  const options = parseOptions(process.argv.slice(2))
  const user = await ensureUser(options)
  const password = await promptNewPassword()
  await setPasswordByEmail(user.email, password)
  process.stdout.write(`Password set for ${user.email}. Existing sessions were signed out.\n`)
  if (options.makeSuperAdmin) {
    await assignSuperAdmin(user.id, user.email, options.replace)
  }
}

try {
  await run()
} catch (error) {
  process.stderr.write(`Failed: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
} finally {
  await pool.end()
}
