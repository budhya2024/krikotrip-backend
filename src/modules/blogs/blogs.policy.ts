import type { BlogStatus } from './blogs.schemas'

export const resolveBlogPublishedAt = (
  status: BlogStatus,
  requested: string | null | undefined,
  existing: Date | null,
  now: Date,
): Date | null => {
  const chosen = requested === undefined ? existing : requested ? new Date(requested) : null
  if (status === 'published' && !chosen) {
    return now
  }
  return chosen
}

export const scheduledWithoutDate = (status: BlogStatus, publishedAt: Date | null): boolean =>
  status === 'scheduled' && !publishedAt

export const goesLiveLater = (status: BlogStatus, publishedAt: Date | null, now: Date): publishedAt is Date =>
  status !== 'draft' && publishedAt !== null && publishedAt > now

export const normalizeBlogTerms = (terms: readonly string[]): string[] => {
  const seen = new Set<string>()
  const normalized: string[] = []
  for (const term of terms) {
    const trimmed = term.trim()
    const key = trimmed.toLowerCase()
    if (trimmed && !seen.has(key)) {
      seen.add(key)
      normalized.push(trimmed)
    }
  }
  return normalized
}
