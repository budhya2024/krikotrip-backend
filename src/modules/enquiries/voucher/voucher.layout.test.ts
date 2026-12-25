import { describe, expect, it } from 'bun:test'
import { toEncodableText, wrapText } from './voucher.layout'

const measureByLength = (text: string) => text.length

const latinCodePoints = new Set(Array.from({ length: 256 }, (_, codePoint) => codePoint).filter((codePoint) => codePoint >= 32))

describe('voucher text layout', () => {
  it('keeps text that fits on one line', () => {
    expect(wrapText('Srinagar Airport', 20, 3, measureByLength)).toEqual(['Srinagar Airport'])
  })

  it('wraps on word boundaries', () => {
    expect(wrapText('Green Land Park Sonarpur Kolkata', 16, 3, measureByLength)).toEqual([
      'Green Land Park',
      'Sonarpur Kolkata',
    ])
  })

  it('breaks words that are wider than a line', () => {
    expect(wrapText('averyveryverylongemail@example.com', 12, 4, measureByLength)).toEqual([
      'averyveryver',
      'ylongemail@e',
      'xample.com',
    ])
  })

  it('ends with an ellipsis when the text needs more lines than allowed', () => {
    const lines = wrapText('one two three four five six seven eight', 10, 2, measureByLength)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe('one two')
    expect(lines[1]?.endsWith('...')).toBe(true)
    expect(lines[1]?.length).toBeLessThanOrEqual(10)
  })

  it('returns no lines for empty text', () => {
    expect(wrapText('', 10, 2, measureByLength)).toEqual([])
  })

  it('replaces characters the font cannot draw and collapses whitespace', () => {
    expect(toEncodableText('  Śrīnagar\n\tLake  ', latinCodePoints)).toBe('Srinagar Lake')
    expect(toEncodableText('Café Résidence', latinCodePoints)).toBe('Café Résidence')
    expect(toEncodableText('₹ 500 🏔', latinCodePoints)).toBe('? 500 ?')
  })
})
