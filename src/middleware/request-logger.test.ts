import { describe, expect, it } from 'bun:test'
import { redactSensitiveUrl } from './request-logger'

describe('request logger', () => {
  it('redacts vendor invitation tokens from logged paths', () => {
    expect(redactSensitiveUrl('/api/v1/vendor/invitations/abc_DEF-123')).toBe('/api/v1/vendor/invitations/[redacted]')
    expect(redactSensitiveUrl('/api/v1/vendor/invitations/abc?x=1')).toBe('/api/v1/vendor/invitations/[redacted]?x=1')
  })

  it('keeps other paths unchanged', () => {
    expect(redactSensitiveUrl('/api/v1/vendor/invitations/accept')).toBe('/api/v1/vendor/invitations/accept')
    expect(redactSensitiveUrl('/api/v1/vendor/leads/123')).toBe('/api/v1/vendor/leads/123')
  })
})
