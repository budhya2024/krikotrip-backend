import { describe, expect, test } from 'bun:test'
import { releasedSlug, slugify, slugSchema } from '@/shared/slug'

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

  test('releases a deleted record slug as a different valid slug', () => {
    const released = releasedSlug('kashmir-houseboat-guide', '01a220dc-48ef-7e94-833c-fa93484fe395')
    expect(released).toBe('kashmir-houseboat-guide-deleted-fa93484fe395')
    expect(slugSchema.safeParse(released).success).toBe(true)
    expect(slugSchema.safeParse(releasedSlug('a'.repeat(120), '01a220dc-48ef-7e94-833c-fa93484fe395')).success).toBe(true)
  })
})
