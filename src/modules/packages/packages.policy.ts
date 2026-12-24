export interface PackageFacetRow {
  status: string
  destinationId: string | null
  category: string
}

export interface PackageFacetFilters {
  status: string
  destinationId?: string | undefined
  category?: string | undefined
}

export type AdminPackageFacets = {
  status: Record<string, number>
  destination: Record<string, number>
  category: Record<string, number>
}

const PACKAGE_STATUSES = ['published', 'draft', 'archived'] as const

const increment = (counts: Record<string, number>, key: string | null) => {
  if (key) {
    counts[key] = (counts[key] ?? 0) + 1
  }
}

export const buildAdminPackageFacets = (
  rows: PackageFacetRow[],
  filters: PackageFacetFilters,
): AdminPackageFacets => {
  const matchesStatus = (row: PackageFacetRow) => filters.status === 'all' || row.status === filters.status
  const matchesDestination = (row: PackageFacetRow) =>
    !filters.destinationId || row.destinationId === filters.destinationId
  const matchesCategory = (row: PackageFacetRow) => !filters.category || row.category === filters.category

  const status: Record<string, number> = { all: 0, ...Object.fromEntries(PACKAGE_STATUSES.map((s) => [s, 0])) }
  const destination: Record<string, number> = {}
  const category: Record<string, number> = {}

  for (const row of rows) {
    if (matchesDestination(row) && matchesCategory(row)) {
      status.all = (status.all ?? 0) + 1
      increment(status, row.status)
    }
    if (matchesStatus(row) && matchesCategory(row)) {
      increment(destination, row.destinationId)
    }
    if (matchesStatus(row) && matchesDestination(row)) {
      increment(category, row.category)
    }
  }

  return { status, destination, category }
}

export const CARD_PHOTO_LIMIT = 4

export const buildCardPhotoUrls = (coverImageUrl: string | null, galleryUrls: readonly string[]): string[] => {
  const urls = coverImageUrl ? [coverImageUrl, ...galleryUrls] : [...galleryUrls]
  return Array.from(new Set(urls)).slice(0, CARD_PHOTO_LIMIT)
}
