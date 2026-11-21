import { describe, expect, test } from 'bun:test'
import { isSafeLinkUrl, safeLinkUrlSchema } from '@/shared/link-url'

const allowedHosts = new Set(['krikotrip.com'])

describe('link url', () => {
  test('accepts site paths and allowlisted https links', () => {
    expect(isSafeLinkUrl('/tour-packages?theme=beach', allowedHosts)).toBe(true)
    expect(isSafeLinkUrl('https://krikotrip.com/blogs', allowedHosts)).toBe(true)
  })

  test('rejects open redirects and unsafe schemes', () => {
    expect(isSafeLinkUrl('//evil.example', allowedHosts)).toBe(false)
    expect(isSafeLinkUrl('/\\evil.example', allowedHosts)).toBe(false)
    expect(isSafeLinkUrl('https://evil.example', allowedHosts)).toBe(false)
    expect(isSafeLinkUrl('http://krikotrip.com', allowedHosts)).toBe(false)
    expect(isSafeLinkUrl('javascript:alert(1)', allowedHosts)).toBe(false)
    expect(isSafeLinkUrl('https://user:pass@krikotrip.com', allowedHosts)).toBe(false)
  })

  test('schema trims and validates', () => {
    expect(safeLinkUrlSchema(allowedHosts).parse('  /gallery ')).toBe('/gallery')
    expect(safeLinkUrlSchema(allowedHosts).safeParse('https://evil.example').success).toBe(false)
  })
})
