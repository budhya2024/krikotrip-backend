import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, not, or, sql, type SQL } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { db } from '@/db/client'
import {
  destinations,
  enquiries,
  itineraryDayMedia,
  itineraryDays,
  mediaAssets,
  packageFaqs,
  packageMedia,
  packageThemes,
  tourPackages,
  travelThemes,
  type TripFacts,
} from '@/db/schema'
import { resolveMediaUrl } from '@/integrations/storage/object-storage'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { BOOKED_ENQUIRY_STATUSES } from '@/modules/enquiries/enquiry.policy'
import { AppError } from '@/shared/errors'
import { requireRow } from '@/shared/rows'
import { releasedSlug, slugify } from '@/shared/slug'
import { buildAdminPackageFacets, buildCardPhotoUrls, type AdminPackageFacets } from './packages.policy'

const equalsIgnoreCase = (column: AnyPgColumn, value: string): SQL => sql`lower(${column}) = lower(${value})`
import type {
  AdminPackageDetail,
  AdminPackageItem,
  CreatePackageInput,
  ListAdminPackagesQuery,
  ListPublicPackagesQuery,
  PublicPackageDetail,
  PublicPackageItem,
  UpdatePackageInput,
} from './packages.schemas'

export interface PackageAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (val: string): boolean => UUID_REGEX.test(val)

const ensureUniqueSlug = async (baseSlug: string, currentId?: string): Promise<string> => {
  let candidate = baseSlug
  let counter = 2
  while (true) {
    const existing = await db
      .select({ id: tourPackages.id })
      .from(tourPackages)
      .where(
        currentId
          ? and(eq(tourPackages.slug, candidate), not(eq(tourPackages.id, currentId)))
          : eq(tourPackages.slug, candidate),
      )
      .limit(1)

    if (existing.length === 0) {
      return candidate
    }
    candidate = `${baseSlug}-${counter}`
    counter += 1
  }
}

export const listPublicPackages = async (
  query: ListPublicPackagesQuery,
): Promise<{ data: PublicPackageItem[]; total: number }> => {
  const conditions = [
    eq(tourPackages.status, 'published'),
    isNull(tourPackages.deletedAt),
  ]

  if (query.q) {
    const trimmed = query.q.trim()
    const searchFilter = or(
      ilike(tourPackages.title, `%${trimmed}%`),
      ilike(tourPackages.locationLabel, `%${trimmed}%`),
      sql`${tourPackages.searchVector} @@ websearch_to_tsquery('english', ${trimmed})`,
    )
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  if (query.destination) {
    const dest = query.destination.trim()
    const [matchingDest] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(
        isUuid(dest)
          ? eq(destinations.id, dest)
          : or(equalsIgnoreCase(destinations.slug, dest), equalsIgnoreCase(destinations.name, dest)),
      )
      .limit(1)
    if (matchingDest) {
      conditions.push(eq(tourPackages.destinationId, matchingDest.id))
    } else {
      conditions.push(sql`1=0`)
    }
  }

  if (query.theme) {
    const thm = query.theme.trim()
    const [matchingTheme] = await db
      .select({ id: travelThemes.id })
      .from(travelThemes)
      .where(
        isUuid(thm)
          ? eq(travelThemes.id, thm)
          : or(equalsIgnoreCase(travelThemes.slug, thm), equalsIgnoreCase(travelThemes.name, thm)),
      )
      .limit(1)
    if (matchingTheme) {
      const themeId = matchingTheme.id
      conditions.push(
        sql`${tourPackages.id} IN (SELECT ${packageThemes.packageId} FROM ${packageThemes} WHERE ${packageThemes.themeId} = ${themeId})`,
      )
    } else {
      conditions.push(sql`1=0`)
    }
  }

  if (query.travelType) {
    conditions.push(eq(tourPackages.travelType, query.travelType))
  }

  if (query.category) {
    conditions.push(eq(tourPackages.category, query.category))
  }

  if (query.minPrice !== undefined) {
    conditions.push(gte(tourPackages.pricePaise, BigInt(query.minPrice)))
  }

  if (query.maxPrice !== undefined) {
    conditions.push(lte(tourPackages.pricePaise, BigInt(query.maxPrice)))
  }

  if (query.minDays !== undefined) {
    conditions.push(gte(tourPackages.days, query.minDays))
  }

  if (query.maxDays !== undefined) {
    conditions.push(lte(tourPackages.days, query.maxDays))
  }

  if (query.featured !== undefined) {
    conditions.push(eq(tourPackages.isFeatured, query.featured === 'true'))
  }

  const whereClause = and(...conditions)

  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tourPackages)
    .where(whereClause)
  const total = countResult[0]?.count ?? 0

  let orderBy
  switch (query.sort) {
    case 'price_asc':
      orderBy = [asc(tourPackages.pricePaise), desc(tourPackages.id)]
      break
    case 'price_desc':
      orderBy = [desc(tourPackages.pricePaise), desc(tourPackages.id)]
      break
    case 'duration_desc':
      orderBy = [desc(tourPackages.days), desc(tourPackages.id)]
      break
    case 'newest':
      orderBy = [desc(tourPackages.publishedAt), desc(tourPackages.createdAt)]
      break
    case 'popular':
    default:
      orderBy = [
        desc(tourPackages.isFeatured),
        asc(tourPackages.featuredRank),
        desc(tourPackages.popularityScore),
        desc(tourPackages.ratingAvg),
        desc(tourPackages.id),
      ]
      break
  }

  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      title: tourPackages.title,
      subtitle: tourPackages.subtitle,
      locationLabel: tourPackages.locationLabel,
      country: tourPackages.country,
      days: tourPackages.days,
      nights: tourPackages.nights,
      travelType: tourPackages.travelType,
      category: tourPackages.category,
      pricePaise: tourPackages.pricePaise,
      originalPricePaise: tourPackages.originalPricePaise,
      seatsAvailable: tourPackages.seatsAvailable,
      isFeatured: tourPackages.isFeatured,
      featuredRank: tourPackages.featuredRank,
      badgeLabel: tourPackages.badgeLabel,
      shortDescription: tourPackages.shortDescription,
      coverObjectKey: mediaAssets.objectKey,
      coverExternalUrl: mediaAssets.externalUrl,
      ratingAvg: tourPackages.ratingAvg,
      reviewsCount: tourPackages.reviewsCount,
      destinationId: destinations.id,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      destinationRegion: destinations.region,
    })
    .from(tourPackages)
    .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
    .where(whereClause)
    .orderBy(...orderBy)
    .limit(query.limit)
    .offset(offset)

  const data = await formatPublicItems(rows)
  return { data, total }
}

export const listPublishedSlugs = async (): Promise<{ slug: string }[]> => {
  const rows = await db
    .select({ slug: tourPackages.slug })
    .from(tourPackages)
    .where(and(eq(tourPackages.status, 'published'), isNull(tourPackages.deletedAt)))
    .orderBy(asc(tourPackages.slug))

  return rows
}

export const getPublicPackageBySlug = async (slug: string): Promise<PublicPackageDetail> => {
  const pkgRows = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      title: tourPackages.title,
      subtitle: tourPackages.subtitle,
      locationLabel: tourPackages.locationLabel,
      country: tourPackages.country,
      days: tourPackages.days,
      nights: tourPackages.nights,
      travelType: tourPackages.travelType,
      category: tourPackages.category,
      pricePaise: tourPackages.pricePaise,
      originalPricePaise: tourPackages.originalPricePaise,
      seatsAvailable: tourPackages.seatsAvailable,
      isFeatured: tourPackages.isFeatured,
      featuredRank: tourPackages.featuredRank,
      badgeLabel: tourPackages.badgeLabel,
      shortDescription: tourPackages.shortDescription,
      overview: tourPackages.overview,
      highlights: tourPackages.highlights,
      inclusions: tourPackages.inclusions,
      exclusions: tourPackages.exclusions,
      hotelName: tourPackages.hotelName,
      hotelStars: tourPackages.hotelStars,
      hotelRoom: tourPackages.hotelRoom,
      hotelAmenities: tourPackages.hotelAmenities,
      tripFacts: tourPackages.tripFacts,
      coverObjectKey: mediaAssets.objectKey,
      coverExternalUrl: mediaAssets.externalUrl,
      ratingAvg: tourPackages.ratingAvg,
      reviewsCount: tourPackages.reviewsCount,
      ratingDistribution: tourPackages.ratingDistribution,
      seoTitle: tourPackages.seoTitle,
      metaDescription: tourPackages.metaDescription,
      destinationId: destinations.id,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      destinationRegion: destinations.region,
    })
    .from(tourPackages)
    .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
    .where(
      and(
        eq(tourPackages.slug, slug),
        eq(tourPackages.status, 'published'),
        isNull(tourPackages.deletedAt),
      ),
    )
    .limit(1)

  const pkg = pkgRows[0]
  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  const [themeRows, galleryRows, dayRows, faqRows, bookedTripsCount] = await Promise.all([
    db
      .select({
        id: travelThemes.id,
        slug: travelThemes.slug,
        name: travelThemes.name,
      })
      .from(packageThemes)
      .innerJoin(travelThemes, eq(packageThemes.themeId, travelThemes.id))
      .where(eq(packageThemes.packageId, pkg.id)),

    db
      .select({
        id: mediaAssets.id,
        objectKey: mediaAssets.objectKey,
        externalUrl: mediaAssets.externalUrl,
        sortOrder: packageMedia.sortOrder,
      })
      .from(packageMedia)
      .innerJoin(mediaAssets, eq(packageMedia.mediaId, mediaAssets.id))
      .where(eq(packageMedia.packageId, pkg.id))
      .orderBy(asc(packageMedia.sortOrder)),

    db
      .select({
        id: itineraryDays.id,
        dayNumber: itineraryDays.dayNumber,
        title: itineraryDays.title,
        description: itineraryDays.description,
        transport: itineraryDays.transport,
        meals: itineraryDays.meals,
        stay: itineraryDays.stay,
        activities: itineraryDays.activities,
      })
      .from(itineraryDays)
      .where(eq(itineraryDays.packageId, pkg.id))
      .orderBy(asc(itineraryDays.dayNumber)),

    db
      .select({
        id: packageFaqs.id,
        question: packageFaqs.question,
        answer: packageFaqs.answer,
        sortOrder: packageFaqs.sortOrder,
      })
      .from(packageFaqs)
      .where(eq(packageFaqs.packageId, pkg.id))
      .orderBy(asc(packageFaqs.sortOrder)),

    countBookedTrips(pkg.id),
  ])

  const dayIds = dayRows.map((d) => d.id)
  const dayMediaRows =
    dayIds.length > 0
      ? await db
          .select({
            dayId: itineraryDayMedia.itineraryDayId,
            mediaId: mediaAssets.id,
            objectKey: mediaAssets.objectKey,
            externalUrl: mediaAssets.externalUrl,
            sortOrder: itineraryDayMedia.sortOrder,
          })
          .from(itineraryDayMedia)
          .innerJoin(mediaAssets, eq(itineraryDayMedia.mediaId, mediaAssets.id))
          .where(inArray(itineraryDayMedia.itineraryDayId, dayIds))
          .orderBy(asc(itineraryDayMedia.sortOrder))
      : []

  const mediaByDayId = new Map<string, { id: string; url: string; sortOrder: number }[]>()
  for (const dm of dayMediaRows) {
    const list = mediaByDayId.get(dm.dayId) ?? []
    const url = resolveMediaUrl(dm.objectKey, dm.externalUrl)
    if (url) {
      list.push({ id: dm.mediaId, url, sortOrder: dm.sortOrder })
    }
    mediaByDayId.set(dm.dayId, list)
  }

  const itinerary = dayRows.map((d) => ({
    id: d.id,
    dayNumber: d.dayNumber,
    title: d.title,
    description: d.description,
    transport: d.transport,
    meals: d.meals,
    stay: d.stay,
    activities: d.activities,
    media: mediaByDayId.get(d.id) ?? [],
  }))

  const gallery = galleryRows
    .map((g) => ({
      id: g.id,
      url: resolveMediaUrl(g.objectKey, g.externalUrl) ?? '',
      sortOrder: g.sortOrder,
    }))
    .filter((g) => g.url.length > 0)

  const ratingDistRecord: Record<string, number> = {}
  if (pkg.ratingDistribution && typeof pkg.ratingDistribution === 'object') {
    for (const [k, v] of Object.entries(pkg.ratingDistribution)) {
      ratingDistRecord[k] = Number(v)
    }
  }

  const coverImageUrl = resolveMediaUrl(pkg.coverObjectKey, pkg.coverExternalUrl)
  return {
    id: pkg.id,
    slug: pkg.slug,
    title: pkg.title,
    subtitle: pkg.subtitle,
    locationLabel: pkg.locationLabel,
    country: pkg.country,
    destination: {
      id: pkg.destinationId,
      slug: pkg.destinationSlug,
      name: pkg.destinationName,
      region: pkg.destinationRegion,
    },
    days: pkg.days,
    nights: pkg.nights,
    travelType: pkg.travelType,
    category: pkg.category,
    pricePaise: Number(pkg.pricePaise),
    originalPricePaise:
      pkg.originalPricePaise !== null && pkg.originalPricePaise !== undefined
        ? Number(pkg.originalPricePaise)
        : null,
    seatsAvailable: pkg.seatsAvailable,
    isFeatured: pkg.isFeatured,
    featuredRank: pkg.featuredRank,
    badgeLabel: pkg.badgeLabel,
    shortDescription: pkg.shortDescription,
    overview: pkg.overview,
    highlights: pkg.highlights,
    inclusions: pkg.inclusions,
    exclusions: pkg.exclusions,
    hotel: {
      name: pkg.hotelName,
      stars: pkg.hotelStars,
      room: pkg.hotelRoom,
      amenities: pkg.hotelAmenities,
    },
    tripFacts: pkg.tripFacts as TripFacts | null,
    coverImageUrl,
    photoUrls: buildCardPhotoUrls(coverImageUrl, gallery.map((photo) => photo.url)),
    bookedTripsCount,
    gallery,
    itinerary,
    faqs: faqRows,
    ratingAvg: Number(pkg.ratingAvg),
    reviewsCount: pkg.reviewsCount,
    ratingDistribution: ratingDistRecord,
    seo: {
      title: pkg.seoTitle,
      metaDescription: pkg.metaDescription,
    },
    themes: themeRows,
  }
}

export const getRelatedPackages = async (
  slug: string,
  limit = 8,
): Promise<PublicPackageItem[]> => {
  const [current] = await db
    .select({
      id: tourPackages.id,
      destinationId: tourPackages.destinationId,
    })
    .from(tourPackages)
    .where(and(eq(tourPackages.slug, slug), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!current) {
    return []
  }

  const pkgId = current.id
  const destId = current.destinationId

  const themeIdsResult = await db
    .select({ themeId: packageThemes.themeId })
    .from(packageThemes)
    .where(eq(packageThemes.packageId, pkgId))

  const themeIds = themeIdsResult.map((t) => t.themeId)

  const relatedRows = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      title: tourPackages.title,
      subtitle: tourPackages.subtitle,
      locationLabel: tourPackages.locationLabel,
      country: tourPackages.country,
      days: tourPackages.days,
      nights: tourPackages.nights,
      travelType: tourPackages.travelType,
      category: tourPackages.category,
      pricePaise: tourPackages.pricePaise,
      originalPricePaise: tourPackages.originalPricePaise,
      seatsAvailable: tourPackages.seatsAvailable,
      isFeatured: tourPackages.isFeatured,
      featuredRank: tourPackages.featuredRank,
      badgeLabel: tourPackages.badgeLabel,
      shortDescription: tourPackages.shortDescription,
      coverObjectKey: mediaAssets.objectKey,
      coverExternalUrl: mediaAssets.externalUrl,
      ratingAvg: tourPackages.ratingAvg,
      reviewsCount: tourPackages.reviewsCount,
      destinationId: destinations.id,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      destinationRegion: destinations.region,
    })
    .from(tourPackages)
    .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
    .where(
      and(
        eq(tourPackages.status, 'published'),
        isNull(tourPackages.deletedAt),
        not(eq(tourPackages.id, pkgId)),
        or(
          eq(tourPackages.destinationId, destId),
          themeIds.length > 0
            ? sql`${tourPackages.id} IN (SELECT ${packageThemes.packageId} FROM ${packageThemes} WHERE ${inArray(packageThemes.themeId, themeIds)})`
            : sql`1=0`,
        ),
      ),
    )
    .orderBy(desc(tourPackages.popularityScore), desc(tourPackages.ratingAvg))
    .limit(limit)

  if (relatedRows.length === 0) {
    const fallbackRows = await db
      .select({
        id: tourPackages.id,
        slug: tourPackages.slug,
        title: tourPackages.title,
        subtitle: tourPackages.subtitle,
        locationLabel: tourPackages.locationLabel,
        country: tourPackages.country,
        days: tourPackages.days,
        nights: tourPackages.nights,
        travelType: tourPackages.travelType,
        category: tourPackages.category,
        pricePaise: tourPackages.pricePaise,
        originalPricePaise: tourPackages.originalPricePaise,
        seatsAvailable: tourPackages.seatsAvailable,
        isFeatured: tourPackages.isFeatured,
        featuredRank: tourPackages.featuredRank,
        badgeLabel: tourPackages.badgeLabel,
        shortDescription: tourPackages.shortDescription,
        coverObjectKey: mediaAssets.objectKey,
        coverExternalUrl: mediaAssets.externalUrl,
        ratingAvg: tourPackages.ratingAvg,
        reviewsCount: tourPackages.reviewsCount,
        destinationId: destinations.id,
        destinationSlug: destinations.slug,
        destinationName: destinations.name,
        destinationRegion: destinations.region,
      })
      .from(tourPackages)
      .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
      .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
      .where(
        and(
          eq(tourPackages.status, 'published'),
          isNull(tourPackages.deletedAt),
          not(eq(tourPackages.id, pkgId)),
        ),
      )
      .orderBy(desc(tourPackages.popularityScore), desc(tourPackages.ratingAvg))
      .limit(limit)

    return formatPublicItems(fallbackRows)
  }

  return formatPublicItems(relatedRows)
}

type PackageRowItem = {
  id: string
  slug: string
  title: string
  subtitle: string | null
  locationLabel: string
  country: string
  destinationId: string
  destinationSlug: string
  destinationName: string
  destinationRegion: string | null
  days: number
  nights: number
  travelType: 'couple' | 'family' | 'honeymoon' | 'leisure' | 'adventure' | 'group'
  category: 'adventure' | 'luxury' | 'honeymoon' | 'family' | 'cultural'
  pricePaise: bigint
  originalPricePaise: bigint | null
  seatsAvailable: number | null
  isFeatured: boolean
  featuredRank: number | null
  badgeLabel: string | null
  shortDescription: string
  coverObjectKey: string | null
  coverExternalUrl: string | null
  ratingAvg: string | null
  reviewsCount: number
}

const countBookedTrips = async (packageId: string): Promise<number> => {
  const [row] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(enquiries)
    .where(and(eq(enquiries.packageId, packageId), inArray(enquiries.status, [...BOOKED_ENQUIRY_STATUSES])))
  return row?.total ?? 0
}

const loadThemesByPackageId = async (packageIds: string[]) => {
  const themeRows = await db
    .select({
      packageId: packageThemes.packageId,
      themeId: travelThemes.id,
      themeSlug: travelThemes.slug,
      themeName: travelThemes.name,
    })
    .from(packageThemes)
    .innerJoin(travelThemes, eq(packageThemes.themeId, travelThemes.id))
    .where(inArray(packageThemes.packageId, packageIds))

  const themesByPkgId = new Map<string, { id: string; slug: string; name: string }[]>()
  for (const tr of themeRows) {
    const list = themesByPkgId.get(tr.packageId) ?? []
    list.push({ id: tr.themeId, slug: tr.themeSlug, name: tr.themeName })
    themesByPkgId.set(tr.packageId, list)
  }
  return themesByPkgId
}

const loadGalleryUrlsByPackageId = async (packageIds: string[]) => {
  const galleryRows = await db
    .select({
      packageId: packageMedia.packageId,
      objectKey: mediaAssets.objectKey,
      externalUrl: mediaAssets.externalUrl,
    })
    .from(packageMedia)
    .innerJoin(mediaAssets, eq(packageMedia.mediaId, mediaAssets.id))
    .where(inArray(packageMedia.packageId, packageIds))
    .orderBy(asc(packageMedia.packageId), asc(packageMedia.sortOrder))

  const urlsByPkgId = new Map<string, string[]>()
  for (const row of galleryRows) {
    const url = resolveMediaUrl(row.objectKey, row.externalUrl)
    if (!url) continue
    const list = urlsByPkgId.get(row.packageId) ?? []
    list.push(url)
    urlsByPkgId.set(row.packageId, list)
  }
  return urlsByPkgId
}

const formatPublicItems = async (rows: PackageRowItem[]): Promise<PublicPackageItem[]> => {
  if (rows.length === 0) {
    return []
  }
  const packageIds = rows.map((r) => r.id)
  const [themesByPkgId, galleryUrlsByPkgId] = await Promise.all([
    loadThemesByPackageId(packageIds),
    loadGalleryUrlsByPackageId(packageIds),
  ])

  return rows.map((row) => {
    const coverImageUrl = resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl)
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      subtitle: row.subtitle,
      locationLabel: row.locationLabel,
      country: row.country,
      destination: {
        id: row.destinationId,
        slug: row.destinationSlug,
        name: row.destinationName,
        region: row.destinationRegion ?? '',
      },
      days: row.days,
      nights: row.nights,
      travelType: row.travelType,
      category: row.category,
      pricePaise: Number(row.pricePaise),
      originalPricePaise:
        row.originalPricePaise !== null && row.originalPricePaise !== undefined
          ? Number(row.originalPricePaise)
          : null,
      seatsAvailable: row.seatsAvailable ?? 0,
      isFeatured: row.isFeatured,
      featuredRank: row.featuredRank,
      badgeLabel: row.badgeLabel,
      shortDescription: row.shortDescription,
      coverImageUrl,
      photoUrls: buildCardPhotoUrls(coverImageUrl, galleryUrlsByPkgId.get(row.id) ?? []),
      ratingAvg: Number(row.ratingAvg),
      reviewsCount: row.reviewsCount,
      themes: themesByPkgId.get(row.id) ?? [],
    }
  })
}

export const listAdminPackages = async (
  query: ListAdminPackagesQuery,
): Promise<{
  data: AdminPackageItem[]
  total: number
  facets: AdminPackageFacets
}> => {
  const baseConditions = [isNull(tourPackages.deletedAt)]

  if (query.q) {
    const trimmed = query.q.trim()
    const searchFilter = or(
      ilike(tourPackages.title, `%${trimmed}%`),
      ilike(tourPackages.slug, `%${trimmed}%`),
      ilike(tourPackages.locationLabel, `%${trimmed}%`),
    )
    if (searchFilter) {
      baseConditions.push(searchFilter)
    }
  }

  if (query.travelType) {
    baseConditions.push(eq(tourPackages.travelType, query.travelType))
  }

  const facetRows = await db
    .select({
      status: tourPackages.status,
      destinationId: tourPackages.destinationId,
      category: tourPackages.category,
    })
    .from(tourPackages)
    .where(and(...baseConditions))

  const facets = buildAdminPackageFacets(facetRows, {
    status: query.status,
    destinationId: query.destinationId,
    category: query.category,
  })

  const queryConditions = [...baseConditions]
  if (query.destinationId) {
    queryConditions.push(eq(tourPackages.destinationId, query.destinationId))
  }
  if (query.category) {
    queryConditions.push(eq(tourPackages.category, query.category))
  }
  if (query.status && query.status !== 'all') {
    queryConditions.push(eq(tourPackages.status, query.status))
  }
  if (query.featured) {
    queryConditions.push(eq(tourPackages.isFeatured, query.featured === 'true'))
  }

  const whereClause = and(...queryConditions)
  const featuredFirstOrder =
    query.featured === 'true'
      ? [sql`${tourPackages.featuredRank} asc nulls last`]
      : []

  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(tourPackages)
    .where(whereClause)
  const total = countResult[0]?.count ?? 0

  const offset = (query.page - 1) * query.limit

  const rows = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      title: tourPackages.title,
      destinationId: tourPackages.destinationId,
      destinationName: destinations.name,
      locationLabel: tourPackages.locationLabel,
      days: tourPackages.days,
      nights: tourPackages.nights,
      travelType: tourPackages.travelType,
      category: tourPackages.category,
      pricePaise: tourPackages.pricePaise,
      originalPricePaise: tourPackages.originalPricePaise,
      seatsAvailable: tourPackages.seatsAvailable,
      status: tourPackages.status,
      isFeatured: tourPackages.isFeatured,
      featuredRank: tourPackages.featuredRank,
      badgeLabel: tourPackages.badgeLabel,
      coverObjectKey: mediaAssets.objectKey,
      coverExternalUrl: mediaAssets.externalUrl,
      ratingAvg: tourPackages.ratingAvg,
      reviewsCount: tourPackages.reviewsCount,
      createdAt: tourPackages.createdAt,
      updatedAt: tourPackages.updatedAt,
    })
    .from(tourPackages)
    .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
    .where(whereClause)
    .orderBy(...featuredFirstOrder, desc(tourPackages.createdAt))
    .limit(query.limit)
    .offset(offset)

  if (rows.length === 0) {
    return { data: [], total, facets }
  }

  const packageIds = rows.map((r) => r.id)

  const [themeCounts, dayCounts] = await Promise.all([
    db
      .select({
        packageId: packageThemes.packageId,
        count: sql<number>`count(*)::int`,
      })
      .from(packageThemes)
      .where(inArray(packageThemes.packageId, packageIds))
      .groupBy(packageThemes.packageId),

    db
      .select({
        packageId: itineraryDays.packageId,
        count: sql<number>`count(*)::int`,
      })
      .from(itineraryDays)
      .where(inArray(itineraryDays.packageId, packageIds))
      .groupBy(itineraryDays.packageId),
  ])

  const themeCountMap = new Map(themeCounts.map((t) => [t.packageId, t.count]))
  const dayCountMap = new Map(dayCounts.map((d) => [d.packageId, d.count]))

  const data: AdminPackageItem[] = rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    destinationId: row.destinationId,
    destinationName: row.destinationName,
    locationLabel: row.locationLabel,
    days: row.days,
    nights: row.nights,
    travelType: row.travelType,
    category: row.category,
    pricePaise: Number(row.pricePaise),
    originalPricePaise:
      row.originalPricePaise !== null && row.originalPricePaise !== undefined
        ? Number(row.originalPricePaise)
        : null,
    seatsAvailable: row.seatsAvailable,
    status: row.status,
    isFeatured: row.isFeatured,
    featuredRank: row.featuredRank,
    badgeLabel: row.badgeLabel,
    coverImageUrl: resolveMediaUrl(row.coverObjectKey, row.coverExternalUrl),
    ratingAvg: Number(row.ratingAvg),
    reviewsCount: row.reviewsCount,
    themesCount: themeCountMap.get(row.id) ?? 0,
    itineraryDaysCount: dayCountMap.get(row.id) ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))

  return { data, total, facets }
}

export const getAdminPackageById = async (id: string): Promise<AdminPackageDetail> => {
  const pkgRows = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      title: tourPackages.title,
      subtitle: tourPackages.subtitle,
      destinationId: destinations.id,
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      destinationRegion: destinations.region,
      locationLabel: tourPackages.locationLabel,
      country: tourPackages.country,
      days: tourPackages.days,
      nights: tourPackages.nights,
      travelType: tourPackages.travelType,
      category: tourPackages.category,
      pricePaise: tourPackages.pricePaise,
      originalPricePaise: tourPackages.originalPricePaise,
      seatsAvailable: tourPackages.seatsAvailable,
      status: tourPackages.status,
      isFeatured: tourPackages.isFeatured,
      featuredRank: tourPackages.featuredRank,
      badgeLabel: tourPackages.badgeLabel,
      shortDescription: tourPackages.shortDescription,
      overview: tourPackages.overview,
      highlights: tourPackages.highlights,
      inclusions: tourPackages.inclusions,
      exclusions: tourPackages.exclusions,
      hotelName: tourPackages.hotelName,
      hotelStars: tourPackages.hotelStars,
      hotelRoom: tourPackages.hotelRoom,
      hotelAmenities: tourPackages.hotelAmenities,
      tripFacts: tourPackages.tripFacts,
      coverMediaId: tourPackages.coverMediaId,
      coverObjectKey: mediaAssets.objectKey,
      coverExternalUrl: mediaAssets.externalUrl,
      ratingAvg: tourPackages.ratingAvg,
      reviewsCount: tourPackages.reviewsCount,
      ratingDistribution: tourPackages.ratingDistribution,
      seoTitle: tourPackages.seoTitle,
      metaDescription: tourPackages.metaDescription,
      publishedAt: tourPackages.publishedAt,
      createdByUserId: tourPackages.createdByUserId,
      createdAt: tourPackages.createdAt,
      updatedAt: tourPackages.updatedAt,
    })
    .from(tourPackages)
    .innerJoin(destinations, eq(tourPackages.destinationId, destinations.id))
    .leftJoin(mediaAssets, eq(tourPackages.coverMediaId, mediaAssets.id))
    .where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt)))
    .limit(1)

  const pkg = pkgRows[0]
  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  const [themeRows, galleryRows, dayRows, faqRows, bookedTripsCount] = await Promise.all([
    db
      .select({
        id: travelThemes.id,
        slug: travelThemes.slug,
        name: travelThemes.name,
      })
      .from(packageThemes)
      .innerJoin(travelThemes, eq(packageThemes.themeId, travelThemes.id))
      .where(eq(packageThemes.packageId, pkg.id)),

    db
      .select({
        id: mediaAssets.id,
        objectKey: mediaAssets.objectKey,
        externalUrl: mediaAssets.externalUrl,
        sortOrder: packageMedia.sortOrder,
      })
      .from(packageMedia)
      .innerJoin(mediaAssets, eq(packageMedia.mediaId, mediaAssets.id))
      .where(eq(packageMedia.packageId, pkg.id))
      .orderBy(asc(packageMedia.sortOrder)),

    db
      .select({
        id: itineraryDays.id,
        dayNumber: itineraryDays.dayNumber,
        title: itineraryDays.title,
        description: itineraryDays.description,
        transport: itineraryDays.transport,
        meals: itineraryDays.meals,
        stay: itineraryDays.stay,
        activities: itineraryDays.activities,
      })
      .from(itineraryDays)
      .where(eq(itineraryDays.packageId, pkg.id))
      .orderBy(asc(itineraryDays.dayNumber)),

    db
      .select({
        id: packageFaqs.id,
        question: packageFaqs.question,
        answer: packageFaqs.answer,
        sortOrder: packageFaqs.sortOrder,
      })
      .from(packageFaqs)
      .where(eq(packageFaqs.packageId, pkg.id))
      .orderBy(asc(packageFaqs.sortOrder)),

    countBookedTrips(pkg.id),
  ])

  const dayIds = dayRows.map((d) => d.id)
  const dayMediaRows =
    dayIds.length > 0
      ? await db
          .select({
            dayId: itineraryDayMedia.itineraryDayId,
            mediaId: mediaAssets.id,
            objectKey: mediaAssets.objectKey,
            externalUrl: mediaAssets.externalUrl,
            sortOrder: itineraryDayMedia.sortOrder,
          })
          .from(itineraryDayMedia)
          .innerJoin(mediaAssets, eq(itineraryDayMedia.mediaId, mediaAssets.id))
          .where(inArray(itineraryDayMedia.itineraryDayId, dayIds))
          .orderBy(asc(itineraryDayMedia.sortOrder))
      : []

  const mediaByDayId = new Map<string, { id: string; url: string; sortOrder: number }[]>()
  for (const dm of dayMediaRows) {
    const list = mediaByDayId.get(dm.dayId) ?? []
    const url = resolveMediaUrl(dm.objectKey, dm.externalUrl)
    if (url) {
      list.push({ id: dm.mediaId, url, sortOrder: dm.sortOrder })
    }
    mediaByDayId.set(dm.dayId, list)
  }

  const itinerary = dayRows.map((d) => ({
    id: d.id,
    dayNumber: d.dayNumber,
    title: d.title,
    description: d.description,
    transport: d.transport,
    meals: d.meals,
    stay: d.stay,
    activities: d.activities,
    media: mediaByDayId.get(d.id) ?? [],
  }))

  const gallery = galleryRows
    .map((g) => ({
      id: g.id,
      url: resolveMediaUrl(g.objectKey, g.externalUrl) ?? '',
      sortOrder: g.sortOrder,
    }))
    .filter((g) => g.url.length > 0)

  const ratingDistRecord: Record<string, number> = {}
  if (pkg.ratingDistribution && typeof pkg.ratingDistribution === 'object') {
    for (const [k, v] of Object.entries(pkg.ratingDistribution)) {
      ratingDistRecord[k] = Number(v)
    }
  }

  const coverImageUrl = resolveMediaUrl(pkg.coverObjectKey, pkg.coverExternalUrl)
  return {
    id: pkg.id,
    slug: pkg.slug,
    title: pkg.title,
    subtitle: pkg.subtitle,
    locationLabel: pkg.locationLabel,
    country: pkg.country,
    destination: {
      id: pkg.destinationId,
      slug: pkg.destinationSlug,
      name: pkg.destinationName,
      region: pkg.destinationRegion,
    },
    days: pkg.days,
    nights: pkg.nights,
    travelType: pkg.travelType,
    category: pkg.category,
    pricePaise: Number(pkg.pricePaise),
    originalPricePaise:
      pkg.originalPricePaise !== null && pkg.originalPricePaise !== undefined
        ? Number(pkg.originalPricePaise)
        : null,
    seatsAvailable: pkg.seatsAvailable,
    status: pkg.status,
    isFeatured: pkg.isFeatured,
    featuredRank: pkg.featuredRank,
    badgeLabel: pkg.badgeLabel,
    shortDescription: pkg.shortDescription,
    overview: pkg.overview,
    highlights: pkg.highlights,
    inclusions: pkg.inclusions,
    exclusions: pkg.exclusions,
    hotel: {
      name: pkg.hotelName,
      stars: pkg.hotelStars,
      room: pkg.hotelRoom,
      amenities: pkg.hotelAmenities,
    },
    tripFacts: pkg.tripFacts as TripFacts | null,
    coverMediaId: pkg.coverMediaId,
    coverImageUrl,
    photoUrls: buildCardPhotoUrls(coverImageUrl, gallery.map((photo) => photo.url)),
    bookedTripsCount,
    galleryMediaIds: galleryRows.map((g) => g.id),
    gallery,
    itinerary,
    faqs: faqRows,
    ratingAvg: Number(pkg.ratingAvg),
    reviewsCount: pkg.reviewsCount,
    ratingDistribution: ratingDistRecord,
    seo: {
      title: pkg.seoTitle,
      metaDescription: pkg.metaDescription,
    },
    themeIds: themeRows.map((t) => t.id),
    themes: themeRows,
    publishedAt: pkg.publishedAt ? pkg.publishedAt.toISOString() : null,
    createdByUserId: pkg.createdByUserId,
    createdAt: pkg.createdAt.toISOString(),
    updatedAt: pkg.updatedAt.toISOString(),
  }
}

export const createPackage = async (
  input: CreatePackageInput,
  auditContext: PackageAuditContext,
): Promise<AdminPackageDetail> => {
  const dest = await db
    .select({ id: destinations.id })
    .from(destinations)
    .where(and(eq(destinations.id, input.destinationId), isNull(destinations.deletedAt)))
    .limit(1)

  if (dest.length === 0) {
    throw new AppError('BAD_REQUEST', 'Selected destination does not exist')
  }

  const baseSlug = input.slug ? slugify(input.slug) : slugify(input.title)
  const uniqueSlug = await ensureUniqueSlug(baseSlug)

  const createdId = await db.transaction(async (tx) => {
    const publishedAt = input.status === 'published' ? new Date() : null

    const [newPkg] = await tx
      .insert(tourPackages)
      .values({
        title: input.title,
        slug: uniqueSlug,
        subtitle: input.subtitle,
        destinationId: input.destinationId,
        locationLabel: input.locationLabel,
        country: input.country,
        days: input.days,
        nights: input.nights,
        travelType: input.travelType,
        category: input.category,
        pricePaise: BigInt(input.pricePaise),
        originalPricePaise:
          input.originalPricePaise !== null && input.originalPricePaise !== undefined
            ? BigInt(input.originalPricePaise)
            : null,
        seatsAvailable: input.seatsAvailable,
        status: input.status,
        isFeatured: input.isFeatured,
        featuredRank: input.featuredRank,
        badgeLabel: input.badgeLabel,
        shortDescription: input.shortDescription,
        overview: input.overview,
        highlights: input.highlights,
        inclusions: input.inclusions,
        exclusions: input.exclusions,
        hotelName: input.hotelName,
        hotelStars: input.hotelStars,
        hotelRoom: input.hotelRoom,
        hotelAmenities: input.hotelAmenities,
        tripFacts: input.tripFacts ?? null,
        coverMediaId: input.coverMediaId ?? null,
        seoTitle: input.seoTitle,
        metaDescription: input.metaDescription,
        publishedAt,
        createdByUserId: auditContext.actorUserId ? auditContext.actorUserId : null,
      })
      .returning({ id: tourPackages.id })

    const packageId = requireRow(newPkg, 'Failed to create package').id

    if (input.themeIds.length > 0) {
      await tx.insert(packageThemes).values(
        input.themeIds.map((themeId) => ({
          packageId,
          themeId,
        })),
      )
    }

    if (input.galleryMediaIds.length > 0) {
      await tx.insert(packageMedia).values(
        input.galleryMediaIds.map((mediaId, idx) => ({
          packageId,
          mediaId,
          sortOrder: idx,
        })),
      )
    }

    for (const day of input.itinerary) {
      const [newDay] = await tx
        .insert(itineraryDays)
        .values({
          packageId,
          dayNumber: day.dayNumber,
          title: day.title,
          description: day.description,
          transport: day.transport,
          meals: day.meals,
          stay: day.stay,
          activities: day.activities,
        })
        .returning({ id: itineraryDays.id })
      const itineraryDayId = requireRow(newDay, 'Failed to create itinerary day').id

      if (day.mediaIds && day.mediaIds.length > 0) {
        await tx.insert(itineraryDayMedia).values(
          day.mediaIds.map((mediaId, idx) => ({
            itineraryDayId,
            mediaId,
            sortOrder: idx,
          })),
        )
      }
    }

    if (input.faqs.length > 0) {
      await tx.insert(packageFaqs).values(
        input.faqs.map((faq, idx) => ({
          packageId,
          question: faq.question,
          answer: faq.answer,
          sortOrder: faq.sortOrder ?? idx,
        })),
      )
    }

    return packageId
  })

  await auditLog(db, {
    actorType: 'super_admin',
    action: 'package.created',
    entityType: 'package',
    entityId: createdId,
    actorUserId: auditContext.actorUserId ?? null,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
    changes: {
      title: input.title,
      slug: uniqueSlug,
      status: input.status,
    },
  })

  contentChanged(['packages', 'destinations', 'themes', `package:${uniqueSlug}`])

  return getAdminPackageById(createdId)
}

export const updatePackage = async (
  id: string,
  input: UpdatePackageInput,
  auditContext: PackageAuditContext,
): Promise<AdminPackageDetail> => {
  const [currentPkg] = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      status: tourPackages.status,
      publishedAt: tourPackages.publishedAt,
    })
    .from(tourPackages)
    .where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!currentPkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  let targetSlug = currentPkg.slug
  if (input.slug && input.slug !== currentPkg.slug) {
    targetSlug = await ensureUniqueSlug(slugify(input.slug), id)
  }

  await db.transaction(async (tx) => {
    let publishedAt = currentPkg.publishedAt
    if (input.status === 'published' && !publishedAt) {
      publishedAt = new Date()
    } else if (input.status === 'draft') {
      publishedAt = null
    }

    await tx
      .update(tourPackages)
      .set({
        title: input.title,
        slug: targetSlug,
        subtitle: input.subtitle,
        destinationId: input.destinationId,
        locationLabel: input.locationLabel,
        country: input.country,
        days: input.days,
        nights: input.nights,
        travelType: input.travelType,
        category: input.category,
        pricePaise: BigInt(input.pricePaise),
        originalPricePaise:
          input.originalPricePaise !== null && input.originalPricePaise !== undefined
            ? BigInt(input.originalPricePaise)
            : null,
        seatsAvailable: input.seatsAvailable,
        status: input.status,
        isFeatured: input.isFeatured,
        featuredRank: input.featuredRank,
        badgeLabel: input.badgeLabel,
        shortDescription: input.shortDescription,
        overview: input.overview,
        highlights: input.highlights,
        inclusions: input.inclusions,
        exclusions: input.exclusions,
        hotelName: input.hotelName,
        hotelStars: input.hotelStars,
        hotelRoom: input.hotelRoom,
        hotelAmenities: input.hotelAmenities,
        tripFacts: input.tripFacts ?? null,
        coverMediaId: input.coverMediaId ?? null,
        seoTitle: input.seoTitle,
        metaDescription: input.metaDescription,
        publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(tourPackages.id, id))

    await tx.delete(packageThemes).where(eq(packageThemes.packageId, id))
    if (input.themeIds.length > 0) {
      await tx.insert(packageThemes).values(
        input.themeIds.map((themeId) => ({
          packageId: id,
          themeId,
        })),
      )
    }

    await tx.delete(packageMedia).where(eq(packageMedia.packageId, id))
    if (input.galleryMediaIds.length > 0) {
      await tx.insert(packageMedia).values(
        input.galleryMediaIds.map((mediaId, idx) => ({
          packageId: id,
          mediaId,
          sortOrder: idx,
        })),
      )
    }

    await tx.delete(itineraryDays).where(eq(itineraryDays.packageId, id))
    for (const day of input.itinerary) {
      const [newDay] = await tx
        .insert(itineraryDays)
        .values({
          packageId: id,
          dayNumber: day.dayNumber,
          title: day.title,
          description: day.description,
          transport: day.transport,
          meals: day.meals,
          stay: day.stay,
          activities: day.activities,
        })
        .returning({ id: itineraryDays.id })
      const itineraryDayId = requireRow(newDay, 'Failed to create itinerary day').id

      if (day.mediaIds && day.mediaIds.length > 0) {
        await tx.insert(itineraryDayMedia).values(
          day.mediaIds.map((mediaId, idx) => ({
            itineraryDayId,
            mediaId,
            sortOrder: idx,
          })),
        )
      }
    }

    await tx.delete(packageFaqs).where(eq(packageFaqs.packageId, id))
    if (input.faqs.length > 0) {
      await tx.insert(packageFaqs).values(
        input.faqs.map((faq, idx) => ({
          packageId: id,
          question: faq.question,
          answer: faq.answer,
          sortOrder: faq.sortOrder ?? idx,
        })),
      )
    }
  })

  await auditLog(db, {
    actorType: 'super_admin',
    action: 'package.updated',
    entityType: 'package',
    entityId: id,
    actorUserId: auditContext.actorUserId ?? null,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
    changes: {
      title: input.title,
      slug: targetSlug,
      status: input.status,
    },
  })

  contentChanged(['packages', 'destinations', 'themes', `package:${targetSlug}`, `package:${currentPkg.slug}`])

  return getAdminPackageById(id)
}

export const patchPackageStatus = async (
  id: string,
  status: 'draft' | 'published' | 'archived',
  auditContext: PackageAuditContext,
): Promise<AdminPackageDetail> => {
  const [currentPkg] = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
      status: tourPackages.status,
      publishedAt: tourPackages.publishedAt,
      coverMediaId: tourPackages.coverMediaId,
    })
    .from(tourPackages)
    .where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!currentPkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }
  if (status === 'published' && !currentPkg.coverMediaId) {
    throw new AppError('BAD_REQUEST', 'Add a cover image before publishing this package')
  }
  let publishedAt = currentPkg.publishedAt
  if (status === 'published' && !publishedAt) {
    publishedAt = new Date()
  }

  await db
    .update(tourPackages)
    .set({
      status,
      publishedAt,
      updatedAt: new Date(),
    })
    .where(eq(tourPackages.id, id))

  await auditLog(db, {
    actorType: 'super_admin',
    action: 'package.status_changed',
    entityType: 'package',
    entityId: id,
    actorUserId: auditContext.actorUserId ?? null,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
    changes: {
      previousStatus: currentPkg.status,
      newStatus: status,
    },
  })

  contentChanged(['packages', 'destinations', 'themes', `package:${currentPkg.slug}`])

  return getAdminPackageById(id)
}

export const duplicatePackage = async (
  id: string,
  auditContext: PackageAuditContext,
): Promise<AdminPackageDetail> => {
  const original = await getAdminPackageById(id)

  const newTitle = `${original.title} (Copy)`
  const baseSlug = slugify(newTitle)
  const uniqueSlug = await ensureUniqueSlug(baseSlug)

  const createdId = await db.transaction(async (tx) => {
    const [newPkg] = await tx
      .insert(tourPackages)
      .values({
        title: newTitle,
        slug: uniqueSlug,
        subtitle: original.subtitle,
        destinationId: original.destination.id,
        locationLabel: original.locationLabel,
        country: original.country,
        days: original.days,
        nights: original.nights,
        travelType: original.travelType,
        category: original.category,
        pricePaise: BigInt(original.pricePaise),
        originalPricePaise:
          original.originalPricePaise !== null && original.originalPricePaise !== undefined
            ? BigInt(original.originalPricePaise)
            : null,
        seatsAvailable: original.seatsAvailable,
        status: 'draft',
        isFeatured: false,
        featuredRank: null,
        badgeLabel: original.badgeLabel,
        shortDescription: original.shortDescription,
        overview: original.overview,
        highlights: original.highlights,
        inclusions: original.inclusions,
        exclusions: original.exclusions,
        hotelName: original.hotel.name,
        hotelStars: original.hotel.stars,
        hotelRoom: original.hotel.room,
        hotelAmenities: original.hotel.amenities,
        tripFacts: original.tripFacts ?? null,
        coverMediaId: original.coverMediaId ?? null,
        seoTitle: original.seo.title,
        metaDescription: original.seo.metaDescription,
        publishedAt: null,
        createdByUserId: auditContext.actorUserId ? auditContext.actorUserId : null,
      })
      .returning({ id: tourPackages.id })

    const packageId = requireRow(newPkg, 'Failed to create package').id

    if (original.themeIds.length > 0) {
      await tx.insert(packageThemes).values(
        original.themeIds.map((themeId) => ({
          packageId,
          themeId,
        })),
      )
    }

    if (original.galleryMediaIds.length > 0) {
      await tx.insert(packageMedia).values(
        original.galleryMediaIds.map((mediaId, idx) => ({
          packageId,
          mediaId,
          sortOrder: idx,
        })),
      )
    }

    for (const day of original.itinerary) {
      const [newDay] = await tx
        .insert(itineraryDays)
        .values({
          packageId,
          dayNumber: day.dayNumber,
          title: day.title,
          description: day.description,
          transport: day.transport,
          meals: day.meals,
          stay: day.stay,
          activities: day.activities,
        })
        .returning({ id: itineraryDays.id })
      const itineraryDayId = requireRow(newDay, 'Failed to create itinerary day').id

      if (day.media && day.media.length > 0) {
        await tx.insert(itineraryDayMedia).values(
          day.media.map((m, idx) => ({
            itineraryDayId,
            mediaId: m.id,
            sortOrder: idx,
          })),
        )
      }
    }

    if (original.faqs.length > 0) {
      await tx.insert(packageFaqs).values(
        original.faqs.map((faq, idx) => ({
          packageId,
          question: faq.question,
          answer: faq.answer,
          sortOrder: faq.sortOrder ?? idx,
        })),
      )
    }

    return packageId
  })

  await auditLog(db, {
    actorType: 'super_admin',
    action: 'package.duplicated',
    entityType: 'package',
    entityId: createdId,
    actorUserId: auditContext.actorUserId ?? null,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
    changes: {
      originalPackageId: id,
      newTitle,
      newSlug: uniqueSlug,
    },
  })

  contentChanged(['packages', 'destinations', 'themes', `package:${uniqueSlug}`])

  return getAdminPackageById(createdId)
}

export const softDeletePackage = async (
  id: string,
  auditContext: PackageAuditContext,
): Promise<void> => {
  const [pkg] = await db
    .select({
      id: tourPackages.id,
      slug: tourPackages.slug,
    })
    .from(tourPackages)
    .where(and(eq(tourPackages.id, id), isNull(tourPackages.deletedAt)))
    .limit(1)

  if (!pkg) {
    throw new AppError('NOT_FOUND', 'Package not found')
  }

  await db
    .update(tourPackages)
    .set({
      slug: releasedSlug(pkg.slug, pkg.id),
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(tourPackages.id, id))

  await auditLog(db, {
    actorType: 'super_admin',
    action: 'package.deleted',
    entityType: 'package',
    entityId: id,
    actorUserId: auditContext.actorUserId ?? null,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
    changes: {
      slug: pkg.slug,
    },
  })

  contentChanged(['packages', 'destinations', 'themes', `package:${pkg.slug}`])
}
