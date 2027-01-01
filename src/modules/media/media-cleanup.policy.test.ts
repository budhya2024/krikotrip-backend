import { describe, expect, it } from 'bun:test'
import { UNUSED_IMAGE_GRACE_DAYS, unusedImageDeleteCutoff } from './media-cleanup.policy'

describe('unused image cleanup policy', () => {
  it('keeps an unused image for seven days before it may be deleted', () => {
    expect(UNUSED_IMAGE_GRACE_DAYS).toBe(7)
    const now = new Date('2027-01-10T12:00:00.000Z')
    expect(unusedImageDeleteCutoff(now).toISOString()).toBe('2027-01-03T12:00:00.000Z')
  })
})
