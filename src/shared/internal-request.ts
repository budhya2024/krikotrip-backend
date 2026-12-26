import { createHmac, timingSafeEqual } from 'node:crypto'

export const INTERNAL_REQUEST_HEADER = 'X-KrikoTrip-Internal'

const INTERNAL_REQUEST_MESSAGE = 'krikotrip-internal-api'

export const deriveInternalRequestToken = (secret: string): string =>
  createHmac('sha256', secret).update(INTERNAL_REQUEST_MESSAGE).digest('hex')

export const matchesInternalRequestToken = (expectedToken: string, candidate: string | undefined): boolean => {
  if (!candidate) return false
  const expected = Buffer.from(expectedToken)
  const received = Buffer.from(candidate)
  if (expected.length !== received.length) return false
  return timingSafeEqual(expected, received)
}
