export const UNUSED_IMAGE_GRACE_DAYS = 7

export const UNUSED_IMAGE_BATCH_SIZE = 100

const dayMs = 24 * 60 * 60 * 1000

export const unusedImageDeleteCutoff = (now: Date): Date =>
  new Date(now.getTime() - UNUSED_IMAGE_GRACE_DAYS * dayMs)
