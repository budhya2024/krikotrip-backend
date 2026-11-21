import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose'
import { z } from 'zod'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import type { Principal } from '@/integrations/auth/principal'

const jwksUrl = new URL(env.NEON_AUTH_JWKS_URL)
const issuer = new URL(env.NEON_AUTH_BASE_URL).origin

const remoteKeySet = createRemoteJWKSet(jwksUrl, {
  cacheMaxAge: 10 * 60 * 1000,
  cooldownDuration: 30 * 1000,
  timeoutDuration: 5 * 1000,
})

type KeySetGetter = Parameters<typeof jwtVerify>[1]

let activeKeySet: KeySetGetter = remoteKeySet

export const setTestKeySet = (keySet: KeySetGetter | null) => {
  activeKeySet = keySet ?? remoteKeySet
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.email().nullish(),
  emailVerified: z.boolean().nullish(),
})

export const verifyAccessToken = async (token: string): Promise<Principal> => {
  try {
    const { payload } = await jwtVerify(token, activeKeySet, {
      issuer,
      audience: issuer,
      algorithms: ['EdDSA'],
      clockTolerance: 5,
    })
    const claims = claimsSchema.parse(payload)
    return { userId: claims.sub, email: claims.email ?? null, emailVerified: claims.emailVerified ?? false }
  } catch (error) {
    if (error instanceof joseErrors.JWKSTimeout || error instanceof joseErrors.JWKSNoMatchingKey) {
      throw new AppError('SERVICE_UNAVAILABLE', 'Authentication service is unavailable')
    }
    throw new AppError('UNAUTHENTICATED', 'Invalid or expired access token')
  }
}

export const checkAuthReachable = async () => {
  const response = await fetch(jwksUrl, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) {
    throw new Error(`JWKS endpoint responded with ${response.status}`)
  }
}
