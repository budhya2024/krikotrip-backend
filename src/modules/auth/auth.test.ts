import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, eq, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { env } from '@/config/env'
import { db } from '@/db/client'
import { authEmailCodes, authRefreshTokens, customerProfiles, systemSettings, users } from '@/db/schema'
import { invalidateAccountCache } from '@/integrations/auth/account'
import { AppError } from '@/shared/errors'
import { createTestApp } from '@/testing/app'
import { EMAIL_CODE_MAX_ATTEMPTS, EMAIL_CODE_TTL_MS, hashEmailCode } from './auth.policy'
import { consumeEmailCode } from './auth.service'

const { request } = createTestApp()
const origin = 'http://localhost:3000'
const runId = uuidv7().slice(-8)
const customerEmail = `auth.customer.${runId}@example.com`
const adminEmail = `auth.admin.${runId}@example.com`
const password = 'Sunrise-Trek-2026'

const cookiesFrom = (response: { headers: Record<string, unknown> }): Map<string, string> => {
  const header = response.headers['set-cookie']
  const lines = Array.isArray(header) ? header.map(String) : []
  const cookies = new Map<string, string>()
  for (const line of lines) {
    const [pair] = line.split(';')
    const separator = pair?.indexOf('=') ?? -1
    if (pair && separator > 0) cookies.set(pair.slice(0, separator), pair.slice(separator + 1))
  }
  return cookies
}

const cookieHeader = (cookies: Map<string, string>, names: string[]): string =>
  names.map((name) => `${name}=${cookies.get(name) ?? ''}`).join('; ')

const rawSetCookie = (response: { headers: Record<string, unknown> }): string[] => {
  const header = response.headers['set-cookie']
  return Array.isArray(header) ? header.map(String) : []
}

describe('self-hosted auth (M18-B1)', () => {
  let previousSuperAdminId: string | null = null
  const createdEmails = [customerEmail, adminEmail]

  beforeAll(async () => {
    const [settings] = await db.select({ id: systemSettings.superAdminUserId }).from(systemSettings).limit(1)
    previousSuperAdminId = settings?.id ?? null
  })

  afterAll(async () => {
    const created = await db.select({ id: users.id }).from(users).where(inArray(users.email, createdEmails))
    const ids = created.map((user) => user.id)
    if (ids.length > 0) {
      await db.delete(customerProfiles).where(inArray(customerProfiles.userId, ids))
      await db.delete(users).where(inArray(users.id, ids))
    }
    await db
      .insert(systemSettings)
      .values({ id: 1, superAdminUserId: previousSuperAdminId })
      .onConflictDoUpdate({ target: systemSettings.id, set: { superAdminUserId: previousSuperAdminId } })
    invalidateAccountCache()
  })

  it('reports email codes as unavailable while email delivery is off', async () => {
    const res = await request.get('/api/v1/auth/config')
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ passwordSignIn: true, customerSignUp: true, emailCodes: false, google: false })
  })

  it('signs up a customer with httpOnly cookies and treats the email as verified while delivery is off', async () => {
    const res = await request
      .post('/api/v1/auth/customer/sign-up')
      .set('Origin', origin)
      .send({ name: 'Asha Rao', email: customerEmail, password })
    expect(res.status).toBe(201)
    expect(res.body.data.user.email).toBe(customerEmail)
    expect(res.body.data.user.emailVerified).toBe(true)
    expect(res.body.data.user.hasPassword).toBe(true)

    const setCookie = rawSetCookie(res)
    const accessLine = setCookie.find((line) => line.startsWith('kt_access='))
    const refreshLine = setCookie.find((line) => line.startsWith('kt_refresh='))
    expect(accessLine).toContain('HttpOnly')
    expect(accessLine).toContain('SameSite=Lax')
    expect(refreshLine).toContain('Path=/api/v1/auth')

    const [stored] = await db.select().from(users).where(eq(users.email, customerEmail))
    expect(stored?.passwordHash?.startsWith('$argon2id$')).toBe(true)
  })

  it('rejects a duplicate sign-up and a wrong password', async () => {
    const duplicate = await request
      .post('/api/v1/auth/customer/sign-up')
      .send({ name: 'Asha Rao', email: customerEmail.toUpperCase(), password })
    expect(duplicate.status).toBe(409)

    const wrong = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password: 'not-it' })
    expect(wrong.status).toBe(401)
    expect(wrong.body.error.message).toBe('Incorrect email or password')
  })

  it('authenticates customer routes with the access cookie and keeps admin routes separate', async () => {
    const signIn = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password })
    expect(signIn.status).toBe(200)
    const cookies = cookiesFrom(signIn)

    const me = await request.get('/api/v1/me').set('Cookie', cookieHeader(cookies, ['kt_access']))
    expect(me.status).toBe(200)
    expect(me.body.data.email).toBe(customerEmail)

    const adminSession = await request.get('/api/v1/admin/session').set('Cookie', cookieHeader(cookies, ['kt_access']))
    expect(adminSession.status).toBe(401)

    const adminSignIn = await request.post('/api/v1/auth/admin/sign-in').send({ email: customerEmail, password })
    expect(adminSignIn.status).toBe(403)
  })

  it('rejects cookie-authenticated writes from an untrusted origin', async () => {
    const signIn = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password })
    const cookies = cookiesFrom(signIn)
    const res = await request
      .patch('/api/v1/me')
      .set('Cookie', cookieHeader(cookies, ['kt_access']))
      .set('Origin', 'https://evil.example')
      .send({ location: 'Somewhere' })
    expect(res.status).toBe(403)
  })

  it('rotates refresh tokens and revokes the family when an old token is reused', async () => {
    const signIn = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password })
    const first = cookiesFrom(signIn)

    const refreshed = await request
      .post('/api/v1/auth/customer/refresh')
      .set('Cookie', cookieHeader(first, ['kt_refresh']))
    expect(refreshed.status).toBe(200)
    const second = cookiesFrom(refreshed)
    expect(second.get('kt_refresh')).not.toBe(first.get('kt_refresh'))

    const reused = await request.post('/api/v1/auth/customer/refresh').set('Cookie', cookieHeader(first, ['kt_refresh']))
    expect(reused.status).toBe(401)

    const afterReuse = await request
      .post('/api/v1/auth/customer/refresh')
      .set('Cookie', cookieHeader(second, ['kt_refresh']))
    expect(afterReuse.status).toBe(401)
  })

  it('signs out by revoking the session and clearing cookies', async () => {
    const signIn = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password })
    const cookies = cookiesFrom(signIn)
    const signOut = await request.post('/api/v1/auth/customer/sign-out').set('Cookie', cookieHeader(cookies, ['kt_refresh']))
    expect(signOut.status).toBe(202)
    expect(rawSetCookie(signOut).some((line) => line.startsWith('kt_access=;'))).toBe(true)

    const refresh = await request.post('/api/v1/auth/customer/refresh').set('Cookie', cookieHeader(cookies, ['kt_refresh']))
    expect(refresh.status).toBe(401)
  })

  it('changes the password only with the current one and signs out other sessions', async () => {
    const signIn = await request.post('/api/v1/auth/customer/sign-in').send({ email: customerEmail, password })
    const cookies = cookiesFrom(signIn)

    const wrong = await request
      .post('/api/v1/auth/customer/password')
      .set('Cookie', cookieHeader(cookies, ['kt_access']))
      .send({ currentPassword: 'nope', newPassword: 'Monsoon-Coast-2027' })
    expect(wrong.status).toBe(401)

    const changed = await request
      .post('/api/v1/auth/customer/password')
      .set('Cookie', cookieHeader(cookies, ['kt_access']))
      .send({ currentPassword: password, newPassword: 'Monsoon-Coast-2027' })
    expect(changed.status).toBe(200)

    const oldRefresh = await request.post('/api/v1/auth/customer/refresh').set('Cookie', cookieHeader(cookies, ['kt_refresh']))
    expect(oldRefresh.status).toBe(401)

    const newPasswordSignIn = await request
      .post('/api/v1/auth/customer/sign-in')
      .send({ email: customerEmail, password: 'Monsoon-Coast-2027' })
    expect(newPasswordSignIn.status).toBe(200)
  })

  it('lets only the super admin open an admin session', async () => {
    const signUp = await request
      .post('/api/v1/auth/customer/sign-up')
      .send({ name: 'Ravi Admin', email: adminEmail, password })
    const adminId: string = signUp.body.data.user.id
    await db
      .insert(systemSettings)
      .values({ id: 1, superAdminUserId: adminId })
      .onConflictDoUpdate({ target: systemSettings.id, set: { superAdminUserId: adminId } })
    invalidateAccountCache()

    const signIn = await request.post('/api/v1/auth/admin/sign-in').send({ email: adminEmail, password })
    expect(signIn.status).toBe(200)
    const cookies = cookiesFrom(signIn)
    expect(cookies.has('kt_admin_access')).toBe(true)

    const session = await request.get('/api/v1/admin/session').set('Cookie', cookieHeader(cookies, ['kt_admin_access']))
    expect(session.status).toBe(200)

    const adminSessions = await db
      .select({ id: authRefreshTokens.id })
      .from(authRefreshTokens)
      .where(and(eq(authRefreshTokens.userId, adminId), eq(authRefreshTokens.audience, 'admin')))
    expect(adminSessions).toHaveLength(1)
  })

  it('blocks banned users and refuses email codes while delivery is off', async () => {
    await db.update(users).set({ banned: true }).where(eq(users.email, customerEmail))
    const banned = await request
      .post('/api/v1/auth/customer/sign-in')
      .send({ email: customerEmail, password: 'Monsoon-Coast-2027' })
    expect(banned.status).toBe(403)

    const code = await request.post('/api/v1/auth/customer/email-code').send({ email: customerEmail })
    expect(code.status).toBe(403)

    const forgot = await request.post('/api/v1/auth/password/forgot').send({ email: customerEmail })
    expect(forgot.status).toBe(403)

    const adminSignIn = await request.post('/api/v1/auth/admin/sign-in').send({ email: adminEmail, password })
    const emailChange = await request
      .post('/api/v1/auth/admin/email/change')
      .set('Cookie', cookieHeader(cookiesFrom(adminSignIn), ['kt_admin_access']))
      .send({ newEmail: `changed.${runId}@example.com` })
    expect(emailChange.status).toBe(403)
  })
})

describe('email code attempts', () => {
  const codeEmail = `auth.code.${runId}@example.com`
  const correctCode = '482915'

  const insertSignInCode = async () => {
    const [created] = await db
      .insert(authEmailCodes)
      .values({
        email: codeEmail,
        purpose: 'sign_in',
        codeHash: hashEmailCode(env.JWT_SECRET, { email: codeEmail, purpose: 'sign_in', code: correctCode }),
        expiresAt: new Date(Date.now() + EMAIL_CODE_TTL_MS),
      })
      .returning({ id: authEmailCodes.id })
    if (!created) throw new Error('Failed to insert email code')
    return created.id
  }

  const guess = async (code: string): Promise<'accepted' | 'rejected'> => {
    try {
      await consumeEmailCode({ email: codeEmail.toUpperCase(), purpose: 'sign_in', code })
      return 'accepted'
    } catch (error) {
      if (error instanceof AppError && error.code === 'UNAUTHENTICATED') return 'rejected'
      throw error
    }
  }

  afterAll(async () => {
    await db.delete(authEmailCodes).where(eq(authEmailCodes.email, codeEmail))
  })

  const expectExhausted = async (codeId: string) => {
    const [stored] = await db.select().from(authEmailCodes).where(eq(authEmailCodes.id, codeId))
    expect(stored?.attempts).toBe(EMAIL_CODE_MAX_ATTEMPTS)
    expect(stored?.consumedAt).toBeNull()
    expect(await guess(correctCode)).toBe('rejected')
    const [afterCorrect] = await db.select().from(authEmailCodes).where(eq(authEmailCodes.id, codeId))
    expect(afterCorrect?.attempts).toBe(EMAIL_CODE_MAX_ATTEMPTS)
    expect(afterCorrect?.consumedAt).toBeNull()
  }

  const guessWrongInParallel = async (count: number, offset: number) => {
    const results = await Promise.all(Array.from({ length: count }, (_, index) => guess(String(offset + index))))
    expect(results.every((result) => result === 'rejected')).toBe(true)
  }

  it('counts every parallel wrong guess so none is lost', async () => {
    const codeId = await insertSignInCode()
    await guessWrongInParallel(EMAIL_CODE_MAX_ATTEMPTS, 100000)
    await expectExhausted(codeId)
  })

  it('checks at most the maximum attempts when many wrong guesses race', async () => {
    await db.delete(authEmailCodes).where(eq(authEmailCodes.email, codeEmail))
    const codeId = await insertSignInCode()
    await guessWrongInParallel(EMAIL_CODE_MAX_ATTEMPTS * 4, 300000)
    await expectExhausted(codeId)
  })

  it('accepts the right code once while attempts remain', async () => {
    await db.delete(authEmailCodes).where(eq(authEmailCodes.email, codeEmail))
    const codeId = await insertSignInCode()
    const wrongGuesses = Array.from({ length: EMAIL_CODE_MAX_ATTEMPTS - 1 }, (_, index) => guess(String(200000 + index)))
    expect((await Promise.all(wrongGuesses)).every((result) => result === 'rejected')).toBe(true)

    expect(await guess(correctCode)).toBe('accepted')
    expect(await guess(correctCode)).toBe('rejected')
    const [stored] = await db.select().from(authEmailCodes).where(eq(authEmailCodes.id, codeId))
    expect(stored?.consumedAt).not.toBeNull()
  })
})
