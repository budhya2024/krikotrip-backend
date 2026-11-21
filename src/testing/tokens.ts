import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWK,
} from 'jose'
import { env } from '@/config/env'
import { setTestKeySet } from '@/integrations/auth/neon-auth'
import { setTestAccountResolver, type ResolvedAccount } from '@/integrations/auth/account'

type KeyPairResult = Awaited<ReturnType<typeof generateKeyPair>>

let testKeyPair: KeyPairResult | null = null
let testPublicJwk: JWK | null = null
const testAccounts = new Map<string, ResolvedAccount>()

export const getOrCreateTestKeyPair = async () => {
  if (!testKeyPair) {
    testKeyPair = await generateKeyPair('EdDSA', { extractable: true })
    testPublicJwk = await exportJWK(testKeyPair.publicKey)
    testPublicJwk.kid = 'test-key-id'
    testPublicJwk.alg = 'EdDSA'
    testPublicJwk.use = 'sig'
  }
  return { ...testKeyPair, publicJwk: testPublicJwk as JWK }
}

export const installTestJwks = async () => {
  const { publicJwk } = await getOrCreateTestKeyPair()
  const localSet = createLocalJWKSet({ keys: [publicJwk] })
  setTestKeySet(localSet)
  setTestAccountResolver((principal) => testAccounts.get(principal.userId) ?? null)
}

export const restoreDefaultJwks = () => {
  setTestKeySet(null)
  setTestAccountResolver(null)
  testAccounts.clear()
}

export interface TestTokenClaims {
  userId: string
  email?: string | null
  emailVerified?: boolean
  role?: string
  banned?: boolean
  isSuperAdmin?: boolean
}

export const registerTestAccount = (account: ResolvedAccount) => {
  testAccounts.set(account.userId, account)
}

export const signTestToken = async (claims: TestTokenClaims): Promise<string> => {
  const { privateKey } = await getOrCreateTestKeyPair()
  const issuer = new URL(env.NEON_AUTH_BASE_URL).origin

  const isSuperAdmin = claims.isSuperAdmin ?? (claims.role === 'admin')
  const isBanned = claims.banned ?? false
  const role: ResolvedAccount['role'] = isSuperAdmin ? 'super_admin' : 'customer'

  testAccounts.set(claims.userId, {
    userId: claims.userId,
    email: claims.email ?? 'user@example.com',
    name: isSuperAdmin ? 'Test Admin' : 'Test Customer',
    emailVerified: claims.emailVerified ?? true,
    banned: isBanned,
    banReason: isBanned ? 'Policy violation' : null,
    banExpires: null,
    isSuperAdmin,
    role,
    rawRole: claims.role ?? 'authenticated',
  })

  return new SignJWT({
    sub: claims.userId,
    email: claims.email ?? null,
    emailVerified: claims.emailVerified ?? false,
    role: claims.role ?? 'authenticated',
  })
    .setProtectedHeader({ alg: 'EdDSA', kid: 'test-key-id' })
    .setIssuer(issuer)
    .setAudience(issuer)
    .setExpirationTime('15m')
    .setIssuedAt()
    .sign(privateKey)
}

export const asGuest = () => ({})

export const asCustomer = async (
  claims?: Partial<TestTokenClaims>,
): Promise<{ Authorization: string }> => {
  const token = await signTestToken({
    userId: claims?.userId ?? '01a1ff00-0000-7000-8000-000000000001',
    email: claims?.email ?? 'customer@example.com',
    emailVerified: claims?.emailVerified ?? true,
    role: claims?.role ?? 'authenticated',
    banned: claims?.banned ?? false,
    isSuperAdmin: claims?.isSuperAdmin ?? false,
  })
  return { Authorization: `Bearer ${token}` }
}

export const asAdmin = async (
  claims?: Partial<TestTokenClaims>,
): Promise<{ Authorization: string }> => {
  const token = await signTestToken({
    userId: claims?.userId ?? '01a1ff00-0000-7000-8000-000000000002',
    email: claims?.email ?? 'admin@example.com',
    emailVerified: claims?.emailVerified ?? true,
    role: 'admin',
    banned: claims?.banned ?? false,
    isSuperAdmin: claims?.isSuperAdmin ?? true,
  })
  return { Authorization: `Bearer ${token}` }
}
