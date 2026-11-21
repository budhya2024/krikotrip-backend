import readline from 'readline'
import { Client } from 'pg'
import { uuidv7 } from 'uuidv7'

const email = process.env.SUPER_ADMIN_EMAIL?.trim()
const name = process.env.SUPER_ADMIN_NAME?.trim()
const unpooledUrl = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL
const authBaseUrl = process.env.NEON_AUTH_BASE_URL

if (!email || !name) {
  process.stderr.write('SUPER_ADMIN_EMAIL and SUPER_ADMIN_NAME must be set in environment.\n')
  process.exit(1)
}

if (!unpooledUrl || !authBaseUrl) {
  process.stderr.write('DATABASE_URL_UNPOOLED and NEON_AUTH_BASE_URL must be set.\n')
  process.exit(1)
}

const isReplaceMode = process.argv.includes('--replace')

const promptHidden = async (query: string): Promise<string> => {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    })

    const stdin = process.stdin
    process.stdout.write(query)

    if (stdin.isTTY) {
      stdin.setRawMode(true)
      let input = ''
      const onData = (charBuffer: Buffer) => {
        const char = charBuffer.toString()
        if (char === '\n' || char === '\r' || char === '\u0004') {
          stdin.setRawMode(false)
          stdin.removeListener('data', onData)
          rl.close()
          process.stdout.write('\n')
          resolve(input)
        } else if (char === '\u0003') {
          process.exit(1)
        } else if (char === '\u0008' || char === '\x7f') {
          if (input.length > 0) {
            input = input.slice(0, -1)
            process.stdout.write('\b \b')
          }
        } else {
          input += char
          process.stdout.write('*')
        }
      }
      stdin.on('data', onData)
    } else {
      rl.question('', (answer) => {
        rl.close()
        resolve(answer.trim())
      })
    }
  })
}

const promptLine = async (query: string): Promise<string> => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  return new Promise((resolve) => {
    rl.question(query, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })
}

const validatePasswordStrength = (password: string): string | null => {
  if (password.length < 14) {
    return 'Password must be at least 14 characters long'
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must contain at least one lowercase letter'
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must contain at least one uppercase letter'
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number'
  }
  if (!/[^a-zA-Z0-9]/.test(password)) {
    return 'Password must contain at least one special character'
  }
  return null
}

const promptValidPassword = async (): Promise<string> => {
  while (true) {
    const password = await promptHidden('Enter super admin password (min 14 chars, mixed classes): ')
    const validationError = validatePasswordStrength(password)
    if (validationError) {
      process.stderr.write(`Weak password: ${validationError}\n`)
      continue
    }
    const confirmPassword = await promptHidden('Confirm super admin password: ')
    if (password !== confirmPassword) {
      process.stderr.write('Passwords do not match. Please try again.\n')
      continue
    }
    return password
  }
}

const runBootstrap = async () => {
  const client = new Client({ connectionString: unpooledUrl })
  await client.connect()

  const existingRes = await client.query<{ id: number; super_admin_user_id: string | null }>(
    'SELECT id, super_admin_user_id FROM system_settings WHERE id = 1 LIMIT 1;',
  )
  const existingSettings = existingRes.rows[0]

  let previousAdminId: string | null = null

  if (existingSettings?.super_admin_user_id) {
    previousAdminId = existingSettings.super_admin_user_id
    if (!isReplaceMode) {
      process.stderr.write(
        `A super admin already exists (ID: ${previousAdminId}). Pass --replace to replace the super admin.\n`,
      )
      await client.end()
      process.exit(1)
    }

    const confirmation = await promptLine(
      'Type "REPLACE_SUPER_ADMIN" to confirm replacing the existing super admin: ',
    )
    if (confirmation !== 'REPLACE_SUPER_ADMIN') {
      process.stderr.write('Confirmation mismatch. Aborting bootstrap.\n')
      await client.end()
      process.exit(1)
    }
  }

  process.stdout.write(`\nBootstrapping Super Admin for ${name} <${email}>\n`)

  const password = await promptValidPassword()

  process.stdout.write('\nCreating user via Neon Auth sign-up...\n')
  const signUpRes = await fetch(`${authBaseUrl}/sign-up/email`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:5173',
    },
    body: JSON.stringify({
      email,
      password,
      name,
    }),
  })

  let userId: string | null = null

  if (signUpRes.ok) {
    const data = (await signUpRes.json()) as { user?: { id?: string } }
    userId = data.user?.id ?? null
  } else {
    const errorBody = (await signUpRes.json().catch(() => ({}))) as { message?: string }
    const userRes = await client.query<{ id: string }>(
      'SELECT id FROM neon_auth."user" WHERE email = $1 LIMIT 1;',
      [email],
    )
    const existingUser = userRes.rows[0]
    if (existingUser?.id) {
      userId = existingUser.id
    } else {
      process.stderr.write(
        `Failed to create auth user: ${signUpRes.status} ${errorBody.message || 'Unknown error'}\n`,
      )
      await client.end()
      process.exit(1)
    }
  }

  if (!userId) {
    process.stderr.write('Could not obtain user ID for super admin.\n')
    await client.end()
    process.exit(1)
  }

  process.stdout.write(`Setting admin role and email verification for user ${userId}...\n`)

  await client.query('BEGIN;')

  try {
    if (previousAdminId && previousAdminId !== userId) {
      await client.query('UPDATE neon_auth."user" SET role = $1 WHERE id = $2;', ['user', previousAdminId])
    }

    await client.query(
      'UPDATE neon_auth."user" SET role = $1, "emailVerified" = true, name = $2 WHERE id = $3;',
      ['admin', name, userId],
    )

    await client.query(
      `INSERT INTO system_settings (id, super_admin_user_id, contact_email)
       VALUES (1, $1, $2)
       ON CONFLICT (id) DO UPDATE
       SET super_admin_user_id = EXCLUDED.super_admin_user_id,
           updated_at = now();`,
      [userId, email],
    )

    await client.query(
      'INSERT INTO admin_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING;',
      [userId],
    )

    const auditId = uuidv7()
    await client.query(
      `INSERT INTO audit_logs (id, actor_user_id, actor_type, action, entity_type, entity_id, changes)
       VALUES ($1, $2, 'super_admin', 'super_admin.bootstrapped', 'system_settings', '1', $3);`,
      [auditId, userId, JSON.stringify({ superAdminUserId: userId, email, isReplace: Boolean(previousAdminId) })],
    )

    await client.query('COMMIT;')
  } catch (err) {
    await client.query('ROLLBACK;')
    throw err
  } finally {
    await client.end()
  }

  process.stdout.write(
    `\nSuper admin successfully bootstrapped!\nEmail: ${email}\nUser ID: ${userId}\nRole: admin\nEmail Verified: true\n`,
  )
}

runBootstrap().catch((error) => {
  process.stderr.write(`Bootstrap failed: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
