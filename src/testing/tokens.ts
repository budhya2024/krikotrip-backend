import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWK,
} from 'jose'
import { env } from '@/config/env'
import { setTestKeySet } from '@/integrations/auth/neon-auth'

type KeyPairResult = Awaited<ReturnType<typeof generateKeyPair>>

let testKeyPair: KeyPairResult | null = null
let testPublicJwk: JWK | null = null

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
}

export const restoreDefaultJwks = () => {
  setTestKeySet(null)
}

export interface TestTokenClaims {
  userId: string
  email?: string | null
  emailVerified?: boolean
  role?: string
}

export const signTestToken = async (claims: TestTokenClaims): Promise<string> => {
  const { privateKey } = await getOrCreateTestKeyPair()
  const issuer = new URL(env.NEON_AUTH_BASE_URL).origin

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
  })
  return { Authorization: `Bearer ${token}` }
}
