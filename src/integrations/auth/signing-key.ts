import { env } from '@/config/env'

export const jwtAlgorithm = 'HS256'
export const jwtSigningKey = new TextEncoder().encode(env.JWT_SECRET)
