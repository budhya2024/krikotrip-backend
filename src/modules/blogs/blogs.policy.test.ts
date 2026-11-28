import { describe, expect, it } from 'bun:test'
import { goesLiveLater, normalizeBlogTerms, resolveBlogPublishedAt, scheduledWithoutDate } from './blogs.policy'

const now = new Date('2026-11-28T10:00:00.000Z')
const earlier = new Date('2026-11-01T10:00:00.000Z')

describe('blog publishing policy', () => {
  it('stamps a published article without a date with the current time', () => {
    expect(resolveBlogPublishedAt('published', undefined, null, now)).toEqual(now)
    expect(resolveBlogPublishedAt('published', null, earlier, now)).toEqual(now)
  })

  it('keeps the existing date when none is sent and uses a requested date when sent', () => {
    expect(resolveBlogPublishedAt('published', undefined, earlier, now)).toEqual(earlier)
    expect(resolveBlogPublishedAt('scheduled', '2026-12-25T09:00:00.000Z', null, now)).toEqual(
      new Date('2026-12-25T09:00:00.000Z'),
    )
    expect(resolveBlogPublishedAt('draft', undefined, null, now)).toBeNull()
  })

  it('flags scheduled articles without a date', () => {
    expect(scheduledWithoutDate('scheduled', null)).toBe(true)
    expect(scheduledWithoutDate('scheduled', now)).toBe(false)
    expect(scheduledWithoutDate('draft', null)).toBe(false)
  })

  it('detects articles that go live in the future', () => {
    const later = new Date('2026-12-01T00:00:00.000Z')
    expect(goesLiveLater('scheduled', later, now)).toBe(true)
    expect(goesLiveLater('published', later, now)).toBe(true)
    expect(goesLiveLater('draft', later, now)).toBe(false)
    expect(goesLiveLater('scheduled', earlier, now)).toBe(false)
  })

  it('trims, drops empty and de-duplicates tags case-insensitively', () => {
    expect(normalizeBlogTerms([' Kerala ', 'kerala', '', 'Houseboat', '  '])).toEqual(['Kerala', 'Houseboat'])
  })
})
