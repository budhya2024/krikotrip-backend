import { describe, expect, test } from 'bun:test'
import { destinationCode, formatEnquiryReference, formatVendorCode, formatVendorRegistrationId, newId } from '@/shared/ids'

describe('ids', () => {
  test('creates time-ordered uuid v7 values', () => {
    const first = newId()
    const second = newId()
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(first < second).toBe(true)
  })

  test('formats enquiry references in India time', () => {
    expect(formatEnquiryReference(new Date('2026-11-30T20:00:00Z'), 123)).toBe('KT-2612-000123')
  })

  test('formats vendor codes and registration ids', () => {
    expect(destinationCode('kashmir')).toBe('KAS')
    expect(formatVendorCode('andaman-and-nicobar', 1)).toBe('VND-AND-01')
    expect(formatVendorRegistrationId(new Date('2026-05-01T00:00:00Z'), 42)).toBe('VR-2026-0042')
  })

  test('rejects invalid sequences', () => {
    expect(() => formatEnquiryReference(new Date(), 0)).toThrow(RangeError)
    expect(() => destinationCode('a1')).toThrow(RangeError)
  })
})
