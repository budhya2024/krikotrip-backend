import { describe, expect, test } from 'bun:test'
import { clampPaise, formatInr, paiseSchema, paiseToRupees, percentOfPaise, rupeesToPaise } from '@/shared/money'

describe('money', () => {
  test('converts between rupees and paise without float drift', () => {
    expect(rupeesToPaise(28500)).toBe(2850000)
    expect(rupeesToPaise(19.99)).toBe(1999)
    expect(paiseToRupees(2850000)).toBe(28500)
  })

  test('computes rounded percentages', () => {
    expect(percentOfPaise(2850000, 10)).toBe(285000)
    expect(percentOfPaise(999, 15)).toBe(150)
  })

  test('clamps to a non-negative range', () => {
    expect(clampPaise(-500)).toBe(0)
    expect(clampPaise(900, 500)).toBe(500)
  })

  test('validates paise values', () => {
    expect(paiseSchema.safeParse(100).success).toBe(true)
    expect(paiseSchema.safeParse(1.5).success).toBe(false)
    expect(paiseSchema.safeParse(-1).success).toBe(false)
  })

  test('formats Indian rupees', () => {
    expect(formatInr(6850000)).toBe('₹68,500')
  })
})
