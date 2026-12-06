import { errors as joseErrors, jwtVerify, SignJWT } from 'jose'
import { z } from 'zod'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import { type AuthAudience, authAudiences } from './principal'

const issuer = 'krikotrip-api'
const algorithm = 'HS256'
const signingKey = new TextEncoder().encode(env.JWT_SECRET)

const claimsSchema = z.object({
  sub: z.string().min(1),
  aud: z.enum(authAudiences),
})

export interface AccessTokenClaims {
  userId: string
  audience: AuthAudience
}

export const signAccessToken = ({ userId, audience }: AccessTokenClaims): Promise<string> =>
  new SignJWT({})
    .setProtectedHeader({ alg: algorithm })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(signingKey)

export const verifyAccessToken = async (
  token: string,
  allowedAudiences: readonly AuthAudience[],
): Promise<AccessTokenClaims> => {
  try {
    const { payload } = await jwtVerify(token, signingKey, {
      issuer,
      audience: [...allowedAudiences],
      algorithms: [algorithm],
      clockTolerance: 5,
    })
    const claims = claimsSchema.parse(payload)
    return { userId: claims.sub, audience: claims.aud }
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) {
      throw new AppError('UNAUTHENTICATED', 'Access token expired')
    }
    throw new AppError('UNAUTHENTICATED', 'Invalid or expired access token')
  }
}
