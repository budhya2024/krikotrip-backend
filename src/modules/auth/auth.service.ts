import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { env } from '@/config/env'
import { db, type DbTransaction } from '@/db/client'
import { authEmailCodes, authRefreshTokens, systemSettings, users } from '@/db/schema'
import { signAccessToken } from '@/integrations/auth/access-token'
import { invalidateAccountCache } from '@/integrations/auth/account'
import {
  decideVendorMembershipForUser,
  recordVendorMemberVisit,
  resolveVendorMembership,
} from '@/integrations/auth/vendor-membership'
import type { AuthAudience } from '@/integrations/auth/principal'
import { getMailer, renderEmailTemplate } from '@/integrations/mailer'
import { AppError } from '@/shared/errors'
import { logger } from '@/shared/logger'
import {
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_CODE_TTL_MS,
  type EmailCodePurpose,
  emailCodeMatches,
  generateEmailCode,
  generateRefreshToken,
  hashEmailCode,
  hashRefreshToken,
  isEmailDeliveryEnabled,
  isWithinResendCooldown,
  normalizeEmail,
} from './auth.policy'
import type {
  AuthConfig,
  AuthUser,
  ChangePasswordInput,
  ConfirmEmailChangeInput,
  CustomerSignUpInput,
  EmailCodeSignInInput,
  PasswordSignInInput,
  ResetPasswordInput,
} from './auth.schemas'

type UserRecord = typeof users.$inferSelect
type Executor = typeof db | DbTransaction

export interface RequestContext {
  ip: string | null
  userAgent: string | null
}

export interface IssuedSession {
  user: AuthUser
  accessToken: string
  refreshToken: string
}

const invalidCredentials = () => new AppError('UNAUTHENTICATED', 'Incorrect email or password')
const invalidCode = () => new AppError('UNAUTHENTICATED', 'The code is incorrect or has expired')
const dummyPasswordHash = await Bun.password.hash('krikotrip-timing-equalizer', 'argon2id')

export const emailDeliveryEnabled = (): boolean => isEmailDeliveryEnabled(env.MAILER_ADAPTER)

export const getAuthConfig = (): AuthConfig => ({
  passwordSignIn: true,
  customerSignUp: true,
  emailCodes: emailDeliveryEnabled(),
  google: false,
})

const toAuthUser = (user: UserRecord): AuthUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  image: user.image,
  emailVerified: user.emailVerifiedAt !== null,
  hasPassword: user.passwordHash !== null,
})

export const findUserByEmail = async (email: string): Promise<UserRecord | null> => {
  const [user] = await db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1)
  return user ?? null
}

const findUserById = async (userId: string): Promise<UserRecord> => {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!user) {
    throw new AppError('UNAUTHENTICATED', 'User account not found')
  }
  return user
}

export const isBanned = (user: UserRecord, now: Date): boolean =>
  user.banned && (!user.banExpiresAt || user.banExpiresAt > now)

const isSuperAdmin = async (userId: string): Promise<boolean> => {
  const [settings] = await db
    .select({ superAdminUserId: systemSettings.superAdminUserId })
    .from(systemSettings)
    .limit(1)
  return settings?.superAdminUserId === userId
}

const assertMayStartSession = async (user: UserRecord, audience: AuthAudience) => {
  if (isBanned(user, new Date())) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  if (audience === 'admin' && !(await isSuperAdmin(user.id))) {
    throw new AppError('FORBIDDEN', 'Super admin access required')
  }
  if (audience === 'vendor') {
    const membership = await resolveVendorMembership(user.id)
    await recordVendorMemberVisit(membership.memberId)
  }
}

const mayRequestSignInCode = async (user: UserRecord, audience: AuthAudience): Promise<boolean> => {
  if (isBanned(user, new Date())) return false
  if (audience === 'admin') return isSuperAdmin(user.id)
  if (audience === 'vendor') return (await decideVendorMembershipForUser(user.id)).allowed
  return true
}

export const hashPassword = (password: string): Promise<string> => Bun.password.hash(password, 'argon2id')

export const verifyUserPassword = async (user: UserRecord | null, password: string): Promise<boolean> => {
  const matches = await Bun.password.verify(password, user?.passwordHash ?? dummyPasswordHash)
  return Boolean(user?.passwordHash) && matches
}

const refreshExpiry = (now: Date): Date =>
  new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000)

const insertRefreshToken = async (
  executor: Executor,
  input: { userId: string; audience: AuthAudience; familyId: string; context: RequestContext },
) => {
  const refreshToken = generateRefreshToken()
  const [created] = await executor
    .insert(authRefreshTokens)
    .values({
      userId: input.userId,
      audience: input.audience,
      familyId: input.familyId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshExpiry(new Date()),
      userAgent: input.context.userAgent?.slice(0, 500) ?? null,
      ip: input.context.ip,
    })
    .returning({ id: authRefreshTokens.id })
  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create session')
  }
  return { id: created.id, refreshToken }
}

const issueSession = async (
  user: UserRecord,
  audience: AuthAudience,
  context: RequestContext,
): Promise<IssuedSession> => {
  const { refreshToken } = await insertRefreshToken(db, {
    userId: user.id,
    audience,
    familyId: uuidv7(),
    context,
  })
  const accessToken = await signAccessToken({ userId: user.id, audience })
  return { user: toAuthUser(user), accessToken, refreshToken }
}

const revokeAllSessions = async (executor: Executor, userId: string) => {
  await executor
    .update(authRefreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(authRefreshTokens.userId, userId), isNull(authRefreshTokens.revokedAt)))
}

const revokeFamily = async (executor: Executor, familyId: string) => {
  await executor
    .update(authRefreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(authRefreshTokens.familyId, familyId), isNull(authRefreshTokens.revokedAt)))
}

export const signInWithPassword = async (
  audience: AuthAudience,
  input: PasswordSignInInput,
  context: RequestContext,
): Promise<IssuedSession> => {
  const user = await findUserByEmail(input.email)
  if (!user || !(await verifyUserPassword(user, input.password))) {
    throw invalidCredentials()
  }
  await assertMayStartSession(user, audience)
  return issueSession(user, audience, context)
}

const sendEmailCode = async (input: { email: string; purpose: EmailCodePurpose; name: string }) => {
  const email = normalizeEmail(input.email)
  const [latest] = await db
    .select({ createdAt: authEmailCodes.createdAt })
    .from(authEmailCodes)
    .where(and(eq(authEmailCodes.email, email), eq(authEmailCodes.purpose, input.purpose)))
    .orderBy(desc(authEmailCodes.createdAt))
    .limit(1)
  if (isWithinResendCooldown(latest?.createdAt ?? null, new Date())) {
    throw new AppError('RATE_LIMITED', 'Please wait a minute before requesting another code')
  }

  const code = generateEmailCode()
  await db.insert(authEmailCodes).values({
    email,
    purpose: input.purpose,
    codeHash: hashEmailCode(env.JWT_SECRET, { email, purpose: input.purpose, code }),
    expiresAt: new Date(Date.now() + EMAIL_CODE_TTL_MS),
  })

  const rendered = renderEmailTemplate('auth_code', {
    name: input.name,
    code,
    purpose: input.purpose,
    expiresInMinutes: EMAIL_CODE_TTL_MS / 60000,
  })
  const result = await getMailer().send({ to: email, ...rendered })
  if (!result.success) {
    logger.error({ purpose: input.purpose, error: result.error }, 'Failed to send auth email code')
    throw new AppError('SERVICE_UNAVAILABLE', 'Could not send the email. Please try again shortly.')
  }
}

const latestOpenEmailCodeId = (email: string, purpose: EmailCodePurpose, now: Date) =>
  db
    .select({ id: authEmailCodes.id })
    .from(authEmailCodes)
    .where(
      and(
        eq(authEmailCodes.email, email),
        eq(authEmailCodes.purpose, purpose),
        isNull(authEmailCodes.consumedAt),
        gt(authEmailCodes.expiresAt, now),
      ),
    )
    .orderBy(desc(authEmailCodes.createdAt))
    .limit(1)

const claimEmailCodeAttempt = async (email: string, purpose: EmailCodePurpose, now: Date) => {
  const [claimed] = await db
    .update(authEmailCodes)
    .set({ attempts: sql`${authEmailCodes.attempts} + 1` })
    .where(
      and(
        eq(authEmailCodes.id, latestOpenEmailCodeId(email, purpose, now)),
        lt(authEmailCodes.attempts, EMAIL_CODE_MAX_ATTEMPTS),
        isNull(authEmailCodes.consumedAt),
      ),
    )
    .returning({ id: authEmailCodes.id, codeHash: authEmailCodes.codeHash })
  return claimed ?? null
}

export const consumeEmailCode = async (input: { email: string; purpose: EmailCodePurpose; code: string }) => {
  const email = normalizeEmail(input.email)
  const now = new Date()
  const claimed = await claimEmailCodeAttempt(email, input.purpose, now)
  if (!claimed) {
    throw invalidCode()
  }

  const candidateHash = hashEmailCode(env.JWT_SECRET, { email, purpose: input.purpose, code: input.code })
  if (!emailCodeMatches(claimed.codeHash, candidateHash)) {
    throw invalidCode()
  }

  const [consumed] = await db
    .update(authEmailCodes)
    .set({ consumedAt: now })
    .where(and(eq(authEmailCodes.id, claimed.id), isNull(authEmailCodes.consumedAt)))
    .returning({ id: authEmailCodes.id })
  if (!consumed) {
    throw invalidCode()
  }
}

const assertEmailDeliveryEnabled = () => {
  if (!emailDeliveryEnabled()) {
    throw new AppError('FORBIDDEN', 'Email codes are not available yet')
  }
}

export const signUpCustomer = async (
  input: CustomerSignUpInput,
  context: RequestContext,
): Promise<IssuedSession> => {
  const email = normalizeEmail(input.email)
  if (await findUserByEmail(email)) {
    throw new AppError('CONFLICT', 'An account with this email already exists. Sign in instead.')
  }

  const deliveryEnabled = emailDeliveryEnabled()
  const now = new Date()
  const [created] = await db
    .insert(users)
    .values({
      email,
      name: input.name.trim(),
      passwordHash: await hashPassword(input.password),
      passwordChangedAt: now,
      emailVerifiedAt: deliveryEnabled ? null : now,
    })
    .returning()
  if (!created) {
    throw new AppError('INTERNAL', 'Failed to create account')
  }

  if (deliveryEnabled) {
    await sendEmailCode({ email, purpose: 'verify_email', name: created.name })
  }
  return issueSession(created, 'customer', context)
}

export const requestSignInCode = async (audience: AuthAudience, email: string) => {
  assertEmailDeliveryEnabled()
  const user = await findUserByEmail(email)
  if (!user || !(await mayRequestSignInCode(user, audience))) return
  await sendEmailCode({ email: user.email, purpose: 'sign_in', name: user.name })
}

export const signInWithEmailCode = async (
  audience: AuthAudience,
  input: EmailCodeSignInInput,
  context: RequestContext,
): Promise<IssuedSession> => {
  assertEmailDeliveryEnabled()
  await consumeEmailCode({ email: input.email, purpose: 'sign_in', code: input.code })
  const user = await findUserByEmail(input.email)
  if (!user) {
    throw invalidCode()
  }
  await assertMayStartSession(user, audience)
  const verified = user.emailVerifiedAt
    ? user
    : await markEmailVerified(user.id)
  return issueSession(verified, audience, context)
}

const markEmailVerified = async (userId: string): Promise<UserRecord> => {
  const [updated] = await db
    .update(users)
    .set({ emailVerifiedAt: new Date() })
    .where(eq(users.id, userId))
    .returning()
  if (!updated) {
    throw new AppError('NOT_FOUND', 'User account not found')
  }
  invalidateAccountCache(userId)
  return updated
}

export const resendVerificationCode = async (userId: string) => {
  assertEmailDeliveryEnabled()
  const user = await findUserById(userId)
  if (user.emailVerifiedAt) {
    throw new AppError('CONFLICT', 'Email is already verified')
  }
  await sendEmailCode({ email: user.email, purpose: 'verify_email', name: user.name })
}

export const verifyEmail = async (userId: string, code: string): Promise<AuthUser> => {
  assertEmailDeliveryEnabled()
  const user = await findUserById(userId)
  if (user.emailVerifiedAt) {
    return toAuthUser(user)
  }
  await consumeEmailCode({ email: user.email, purpose: 'verify_email', code })
  return toAuthUser(await markEmailVerified(user.id))
}

export const requestEmailChange = async (userId: string, newEmail: string) => {
  assertEmailDeliveryEnabled()
  const user = await findUserById(userId)
  const email = normalizeEmail(newEmail)
  if (email === user.email) {
    throw new AppError('CONFLICT', 'This is already your email address')
  }
  if (await findUserByEmail(email)) {
    throw new AppError('CONFLICT', 'That email address is already in use')
  }
  await sendEmailCode({ email, purpose: 'verify_email', name: user.name })
}

export const confirmEmailChange = async (userId: string, input: ConfirmEmailChangeInput): Promise<AuthUser> => {
  assertEmailDeliveryEnabled()
  const email = normalizeEmail(input.newEmail)
  await consumeEmailCode({ email, purpose: 'verify_email', code: input.code })
  if (await findUserByEmail(email)) {
    throw new AppError('CONFLICT', 'That email address is already in use')
  }
  const [updated] = await db
    .update(users)
    .set({ email, emailVerifiedAt: new Date() })
    .where(eq(users.id, userId))
    .returning()
  if (!updated) {
    throw new AppError('NOT_FOUND', 'User account not found')
  }
  invalidateAccountCache(userId)
  return toAuthUser(updated)
}

export const requestPasswordReset = async (email: string) => {
  assertEmailDeliveryEnabled()
  const user = await findUserByEmail(email)
  if (!user || isBanned(user, new Date())) return
  await sendEmailCode({ email: user.email, purpose: 'reset_password', name: user.name })
}

const storePassword = async (executor: Executor, userId: string, password: string, verifyEmail: boolean) => {
  const now = new Date()
  await executor
    .update(users)
    .set({
      passwordHash: await hashPassword(password),
      passwordChangedAt: now,
      ...(verifyEmail ? { emailVerifiedAt: now } : {}),
    })
    .where(eq(users.id, userId))
}

export const resetPassword = async (input: ResetPasswordInput) => {
  assertEmailDeliveryEnabled()
  await consumeEmailCode({ email: input.email, purpose: 'reset_password', code: input.code })
  const user = await findUserByEmail(input.email)
  if (!user) {
    throw invalidCode()
  }
  await db.transaction(async (tx) => {
    await storePassword(tx, user.id, input.newPassword, user.emailVerifiedAt === null)
    await revokeAllSessions(tx, user.id)
  })
  invalidateAccountCache(user.id)
}

export const changePassword = async (
  userId: string,
  audience: AuthAudience,
  input: ChangePasswordInput,
  context: RequestContext,
): Promise<IssuedSession> => {
  const user = await findUserById(userId)
  await assertMayStartSession(user, audience)
  if (user.passwordHash) {
    const currentMatches = await Bun.password.verify(input.currentPassword ?? '', user.passwordHash)
    if (!currentMatches) {
      throw new AppError('UNAUTHENTICATED', 'Current password is incorrect')
    }
  }
  await db.transaction(async (tx) => {
    await storePassword(tx, user.id, input.newPassword, false)
    await revokeAllSessions(tx, user.id)
  })
  return issueSession(await findUserById(userId), audience, context)
}

export const setPasswordByEmail = async (email: string, password: string): Promise<UserRecord> => {
  const user = await findUserByEmail(email)
  if (!user) {
    throw new AppError('NOT_FOUND', `No account found for ${normalizeEmail(email)}`)
  }
  await db.transaction(async (tx) => {
    await storePassword(tx, user.id, password, true)
    await revokeAllSessions(tx, user.id)
  })
  invalidateAccountCache(user.id)
  return findUserById(user.id)
}

export const issueUserSession = async (
  userId: string,
  audience: AuthAudience,
  context: RequestContext,
): Promise<IssuedSession> => {
  const user = await findUserById(userId)
  await assertMayStartSession(user, audience)
  return issueSession(user, audience, context)
}

export const revokeAudienceSessions = async (executor: Executor, userId: string, audience: AuthAudience) => {
  await executor
    .update(authRefreshTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(authRefreshTokens.userId, userId),
        eq(authRefreshTokens.audience, audience),
        isNull(authRefreshTokens.revokedAt),
      ),
    )
}

export const refreshSession = async (
  audience: AuthAudience,
  refreshToken: string,
  context: RequestContext,
): Promise<IssuedSession> => {
  const tokenHash = hashRefreshToken(refreshToken)
  const rotated = await db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(authRefreshTokens)
      .where(eq(authRefreshTokens.tokenHash, tokenHash))
      .for('update')
      .limit(1)

    if (!record || record.audience !== audience) {
      return { kind: 'invalid' as const }
    }
    if (record.revokedAt) {
      await revokeFamily(tx, record.familyId)
      return { kind: 'reused' as const }
    }
    if (record.expiresAt <= new Date()) {
      return { kind: 'invalid' as const }
    }

    const next = await insertRefreshToken(tx, {
      userId: record.userId,
      audience,
      familyId: record.familyId,
      context,
    })
    await tx
      .update(authRefreshTokens)
      .set({ revokedAt: new Date(), replacedById: next.id })
      .where(eq(authRefreshTokens.id, record.id))
    return { kind: 'rotated' as const, userId: record.userId, refreshToken: next.refreshToken }
  })

  if (rotated.kind === 'reused') {
    logger.warn({ audience }, 'Refresh token reuse detected; session family revoked')
  }
  if (rotated.kind !== 'rotated') {
    throw new AppError('UNAUTHENTICATED', 'Session expired. Please sign in again.')
  }

  const user = await findUserById(rotated.userId)
  await assertMayStartSession(user, audience)
  const accessToken = await signAccessToken({ userId: user.id, audience })
  return { user: toAuthUser(user), accessToken, refreshToken: rotated.refreshToken }
}

export const signOut = async (refreshToken: string | null) => {
  if (!refreshToken) return
  const [record] = await db
    .select({ familyId: authRefreshTokens.familyId })
    .from(authRefreshTokens)
    .where(eq(authRefreshTokens.tokenHash, hashRefreshToken(refreshToken)))
    .limit(1)
  if (record) {
    await revokeFamily(db, record.familyId)
  }
}
