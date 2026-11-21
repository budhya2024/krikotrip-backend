import { describe, expect, test } from 'bun:test'
import { slugify, slugSchema } from '@/shared/slug'

describe('slug', () => {
  test('creates url-safe slugs', () => {
    expect(slugify('Kashmir Paradise: Dal Lake Shikara & Gulmarg Gondola')).toBe('kashmir-paradise-dal-lake-shikara-and-gulmarg-gondola')
    expect(slugify('  Café   Résumé  ')).toBe('cafe-resume')
    expect(slugify('---')).toBe('')
  })

  test('caps length without trailing hyphens', () => {
    const slug = slugify(`${'a'.repeat(119)} b`)
    expect(slug.length).toBeLessThanOrEqual(120)
    expect(slug.endsWith('-')).toBe(false)
  })

  test('validates slugs', () => {
    expect(slugSchema.safeParse('andaman-short-stay').success).toBe(true)
    expect(slugSchema.safeParse('Andaman Short').success).toBe(false)
    expect(slugSchema.safeParse('double--hyphen').success).toBe(false)
  })
})
