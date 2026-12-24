import { describe, expect, it } from 'bun:test'
import { buildAdminPackageFacets, buildCardPhotoUrls, CARD_PHOTO_LIMIT, type PackageFacetRow } from './packages.policy'

const rows: PackageFacetRow[] = [
  { status: 'published', destinationId: 'kashmir', category: 'luxury' },
  { status: 'published', destinationId: 'kashmir', category: 'family' },
  { status: 'draft', destinationId: 'kashmir', category: 'luxury' },
  { status: 'published', destinationId: 'goa', category: 'luxury' },
  { status: 'archived', destinationId: 'goa', category: 'adventure' },
]

describe('buildAdminPackageFacets', () => {
  it('keeps status totals unchanged when a status tab is selected', () => {
    const all = buildAdminPackageFacets(rows, { status: 'all' })
    const draftsOnly = buildAdminPackageFacets(rows, { status: 'draft' })
    expect(all.status).toEqual({ all: 5, published: 3, draft: 1, archived: 1 })
    expect(draftsOnly.status).toEqual(all.status)
  })

  it('counts statuses within the selected destination and category', () => {
    const facets = buildAdminPackageFacets(rows, { status: 'all', destinationId: 'kashmir', category: 'luxury' })
    expect(facets.status).toEqual({ all: 2, published: 1, draft: 1, archived: 0 })
  })

  it('keeps other destinations counted when one destination is selected', () => {
    const facets = buildAdminPackageFacets(rows, { status: 'all', destinationId: 'kashmir' })
    expect(facets.destination).toEqual({ kashmir: 3, goa: 2 })
  })

  it('applies the status filter to destination and category counts', () => {
    const facets = buildAdminPackageFacets(rows, { status: 'published' })
    expect(facets.destination).toEqual({ kashmir: 2, goa: 1 })
    expect(facets.category).toEqual({ luxury: 2, family: 1 })
  })
})

describe('buildCardPhotoUrls', () => {
  it('puts the cover first and skips a gallery copy of it', () => {
    expect(buildCardPhotoUrls('cover.jpg', ['a.jpg', 'cover.jpg', 'b.jpg'])).toEqual(['cover.jpg', 'a.jpg', 'b.jpg'])
  })

  it('uses the gallery alone when there is no cover', () => {
    expect(buildCardPhotoUrls(null, ['a.jpg'])).toEqual(['a.jpg'])
  })

  it('stops at the card photo limit', () => {
    const gallery = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg']
    expect(buildCardPhotoUrls('cover.jpg', gallery)).toHaveLength(CARD_PHOTO_LIMIT)
  })
})
