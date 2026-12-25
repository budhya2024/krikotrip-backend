import { jwtVerify, SignJWT, type JWTPayload } from 'jose'
import { jwtAlgorithm, jwtSigningKey } from '@/integrations/auth/signing-key'
import { ENQUIRY_FOLLOW_UP_PURPOSE, requireFollowUpEnquiryId } from './enquiry-follow-up.policy'

const FOLLOW_UP_TOKEN_LIFETIME = '24h'

export const signEnquiryFollowUpToken = (enquiryId: string): Promise<string> =>
  new SignJWT({ enquiryId, purpose: ENQUIRY_FOLLOW_UP_PURPOSE })
    .setProtectedHeader({ alg: jwtAlgorithm })
    .setExpirationTime(FOLLOW_UP_TOKEN_LIFETIME)
    .sign(jwtSigningKey)

const verifiedPayload = async (token: string): Promise<JWTPayload | null> => {
  try {
    const { payload } = await jwtVerify(token, jwtSigningKey, { algorithms: [jwtAlgorithm] })
    return payload
  } catch {
    return null
  }
}

export const verifyEnquiryFollowUpToken = async (token: string): Promise<string> =>
  requireFollowUpEnquiryId(await verifiedPayload(token))
