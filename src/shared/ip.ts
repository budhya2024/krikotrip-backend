import { createHash } from 'node:crypto'

const normalizeIp = (ip: string): string => {
  const trimmed = ip.trim().toLowerCase()
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7)
  }
  return trimmed
}

const ipv4ToInt = (ip: string): number | null => {
  const parts = ip.split('.')
  if (parts.length !== 4) {
    return null
  }
  let result = 0
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null
    }
    const num = Number.parseInt(part, 10)
    if (num < 0 || num > 255) {
      return null
    }
    result = (result << 8) + num
  }
  return result >>> 0
}

const matchIpv4Cidr = (ipInt: number, cidr: string): boolean => {
  const [rangeIp, prefixStr] = cidr.split('/')
  if (!rangeIp || !prefixStr) {
    return false
  }
  const rangeInt = ipv4ToInt(rangeIp)
  if (rangeInt === null) {
    return false
  }
  const prefix = Number.parseInt(prefixStr, 10)
  if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
    return false
  }
  if (prefix === 0) {
    return true
  }
  const mask = ((0xffffffff << (32 - prefix)) >>> 0)
  return (ipInt & mask) === (rangeInt & mask)
}

export const isIpAllowed = (clientIp: string, allowlist: string[]): boolean => {
  const normalizedClient = normalizeIp(clientIp)
  const clientInt = ipv4ToInt(normalizedClient)

  for (const entry of allowlist) {
    const normalizedEntry = normalizeIp(entry)
    if (normalizedEntry === normalizedClient) {
      return true
    }
    if (normalizedClient === '127.0.0.1' && normalizedEntry === '::1') {
      return true
    }
    if (normalizedClient === '::1' && normalizedEntry === '127.0.0.1') {
      return true
    }
    if (normalizedEntry.includes('/') && clientInt !== null) {
      if (matchIpv4Cidr(clientInt, normalizedEntry)) {
        return true
      }
    }
  }

  return false
}

export const hashIp = (ip?: string | null): string | null => {
  if (!ip) return null
  return createHash('sha256').update(normalizeIp(ip)).digest('hex')
}
