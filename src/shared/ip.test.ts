import { describe, expect, it } from 'bun:test'
import { isIpAllowed } from './ip'

describe('isIpAllowed', () => {
  it('matches exact ipv4 addresses', () => {
    const allowlist = ['192.168.1.100', '10.0.0.1']
    expect(isIpAllowed('192.168.1.100', allowlist)).toBe(true)
    expect(isIpAllowed('192.168.1.101', allowlist)).toBe(false)
  })

  it('matches ipv6 mapped ipv4 addresses', () => {
    const allowlist = ['192.168.1.100']
    expect(isIpAllowed('::ffff:192.168.1.100', allowlist)).toBe(true)
  })

  it('matches loopback interchangeably', () => {
    expect(isIpAllowed('127.0.0.1', ['::1'])).toBe(true)
    expect(isIpAllowed('::1', ['127.0.0.1'])).toBe(true)
  })

  it('matches cidr ranges', () => {
    const allowlist = ['10.0.0.0/8', '192.168.1.0/24', '172.16.0.0/16']
    expect(isIpAllowed('10.250.1.2', allowlist)).toBe(true)
    expect(isIpAllowed('192.168.1.55', allowlist)).toBe(true)
    expect(isIpAllowed('192.168.2.55', allowlist)).toBe(false)
    expect(isIpAllowed('172.16.100.1', allowlist)).toBe(true)
    expect(isIpAllowed('172.17.0.1', allowlist)).toBe(false)
  })

  it('returns false for empty or non-matching allowlist', () => {
    expect(isIpAllowed('8.8.8.8', [])).toBe(false)
    expect(isIpAllowed('8.8.8.8', ['1.1.1.1'])).toBe(false)
  })
})
