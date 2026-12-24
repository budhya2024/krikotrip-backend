import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, enquiries, mediaAssets, tourPackages, travelThemes } from '@/db/schema'
import { requireRow } from '@/shared/rows'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('tour packages module (M4-B2, M4-B3)', () => {
  const { request } = createTestApp()
  const testSuffix = Date.now().toString(36)
  let testDestinationId: string
  let testThemeId: string
  let createdPackageId: string
  let duplicatedPackageId: string
  let createdPackageSlug: string
  let testCoverMediaId: string

  beforeAll(async () => {
    await installTestJwks()

    const [dest] = await db
      .insert(destinations)
      .values({
        name: `Pkg Test Dest ${testSuffix}`,
        slug: `pkg-test-dest-${testSuffix}`,
        region: 'Test State',
      })
      .returning({ id: destinations.id })
    testDestinationId = requireRow(dest, 'Failed to create test destination').id

    const [thm] = await db
      .insert(travelThemes)
      .values({
        name: `Pkg Test Theme ${testSuffix}`,
        slug: `pkg-test-theme-${testSuffix}`,
      })
      .returning({ id: travelThemes.id })
    testThemeId = requireRow(thm, 'Failed to create test theme').id

    const [cover] = await db
      .insert(mediaAssets)
      .values({
        source: 'external',
        externalUrl: `https://images.unsplash.com/photo-package-cover-${testSuffix}`,
        kind: 'image',
        mimeType: 'image/webp',
        sizeBytes: 100,
        purpose: 'package',
        status: 'ready',
      })
      .returning({ id: mediaAssets.id })
    testCoverMediaId = requireRow(cover, 'Failed to create test cover').id
  })

  afterAll(async () => {
    const idsToClean = [createdPackageId, duplicatedPackageId].filter(Boolean)
    if (idsToClean.length > 0) {
      await db.delete(tourPackages).where(inArray(tourPackages.id, idsToClean))
    }
    if (testDestinationId) {
      await db.delete(destinations).where(inArray(destinations.id, [testDestinationId]))
    }
    if (testThemeId) {
      await db.delete(travelThemes).where(inArray(travelThemes.id, [testThemeId]))
    }
    await restoreDefaultJwks()
  })

  it('rejects unauthenticated requests to admin packages with 401', async () => {
    const res = await request
      .post('/api/v1/admin/packages')
      .set(asGuest())
      .send({
        title: `Test Unauth Pkg ${testSuffix}`,
        destinationId: testDestinationId,
        locationLabel: 'Test Location',
        days: 4,
        nights: 3,
        travelType: 'couple',
        category: 'adventure',
        pricePaise: 2500000,
        shortDescription: 'Short description',
        overview: 'Overview of package',
      })

    expect(res.status).toBe(401)
  })

  it('rejects customer requests to admin packages with 403', async () => {
    const res = await request
      .post('/api/v1/admin/packages')
      .set(await asCustomer())
      .send({
        title: `Test Cust Pkg ${testSuffix}`,
        destinationId: testDestinationId,
        locationLabel: 'Test Location',
        days: 4,
        nights: 3,
        travelType: 'couple',
        category: 'adventure',
        pricePaise: 2500000,
        shortDescription: 'Short description',
        overview: 'Overview of package',
      })

    expect(res.status).toBe(403)
  })

  it('creates package as admin with nested itinerary, faqs, and themes', async () => {
    const res = await request
      .post('/api/v1/admin/packages')
      .set(await asAdmin())
      .send({
        title: `Himalayan Escape ${testSuffix}`,
        destinationId: testDestinationId,
        locationLabel: 'Manali, Himachal Pradesh',
        days: 5,
        nights: 4,
        travelType: 'couple',
        category: 'adventure',
        pricePaise: 3500000,
        originalPricePaise: 4500000,
        seatsAvailable: 8,
        status: 'draft',
        isFeatured: true,
        featuredRank: 1,
        badgeLabel: 'Couple Special',
        shortDescription: 'Experience the magic of snow peaks and scenic valleys.',
        overview: 'Detailed overview of the 5-day Himalayan adventure.',
        highlights: ['Solang Valley', 'Rohtang Pass', 'Old Manali Cafe Crawl'],
        inclusions: ['4-star hotel stay', 'Breakfast and dinner', 'Cab for sightseeing'],
        exclusions: ['Airfare', 'Personal expenses', 'Adventure activity charges'],
        hotelName: 'The Himalayan Resort & Spa',
        hotelStars: 4,
        hotelRoom: 'Deluxe Valley View Room',
        hotelAmenities: ['Free Wi-Fi', 'Spa', 'Heated Pool', 'Restaurant'],
        tripFacts: {
          groupSize: '2-12 travelers',
          languages: 'English, Hindi',
          bestSeason: 'Oct - May',
          petPolicy: 'Pets not allowed',
          startingPoint: 'Bhuntar Airport (KUU)',
          endingPoint: 'Manali Bus Stand',
        },
        themeIds: [testThemeId],
        coverMediaId: testCoverMediaId,
        itinerary: [
          {
            dayNumber: 1,
            title: 'Arrival in Manali & Local Exploration',
            description: 'Check-in to resort, visit Hadimba Temple and Mall Road.',
            transport: 'Private Sedan',
            meals: 'Dinner',
            stay: 'The Himalayan Resort',
            activities: ['Hadimba Temple visit', 'Mall Road evening stroll'],
            mediaIds: [],
          },
          {
            dayNumber: 2,
            title: 'Solang Valley Adventure',
            description: 'Full-day excursion to Solang Valley for adventure sports.',
            transport: 'Private Sedan',
            meals: 'Breakfast & Dinner',
            stay: 'The Himalayan Resort',
            activities: ['Paragliding', 'Zorbing'],
            mediaIds: [],
          },
        ],
        faqs: [
          {
            question: 'What is the best time to visit?',
            answer: 'October to May is the most pleasant and snowy season.',
            sortOrder: 1,
          },
        ],
        seoTitle: 'Himalayan Escape Tour Package',
        metaDescription: 'Book the best Himalayan escape package at great rates.',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.id).toBeDefined()
    expect(res.body.data.slug).toContain('himalayan-escape')
    expect(res.body.data.status).toBe('draft')
    expect(res.body.data.pricePaise).toBe(3500000)
    expect(res.body.data.originalPricePaise).toBe(4500000)
    expect(res.body.data.themes).toHaveLength(1)
    expect(res.body.data.itinerary).toHaveLength(2)
    expect(res.body.data.faqs).toHaveLength(1)

    createdPackageId = res.body.data.id
    createdPackageSlug = res.body.data.slug
  }, 20000)

  it('lists admin packages with status and destination facets', async () => {
    const res = await request
      .get('/api/v1/admin/packages')
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    expect(res.body.meta.facets).toBeDefined()
    expect(res.body.meta.facets.status).toBeDefined()
    expect(res.body.meta.facets.status.draft).toBeGreaterThanOrEqual(1)

    const found = res.body.data.find((p: { id: string }) => p.id === createdPackageId)
    expect(found).toBeDefined()
    expect(found.title).toContain('Himalayan Escape')
    expect(found.itineraryDaysCount).toBe(2)
  })

  it('filters admin packages by featured flag', async () => {
    const adminAuth = await asAdmin()
    const featuredRes = await request
      .get(`/api/v1/admin/packages?featured=true&q=${testSuffix}`)
      .set(adminAuth)
    expect(featuredRes.status).toBe(200)
    expect(featuredRes.body.data.map((p: { id: string }) => p.id)).toContain(
      createdPackageId,
    )
    expect(
      featuredRes.body.data.every((p: { isFeatured: boolean }) => p.isFeatured),
    ).toBe(true)

    const notFeaturedRes = await request
      .get(`/api/v1/admin/packages?featured=false&q=${testSuffix}`)
      .set(adminAuth)
    expect(notFeaturedRes.status).toBe(200)
    expect(notFeaturedRes.body.data.map((p: { id: string }) => p.id)).not.toContain(
      createdPackageId,
    )
  })

  it('retrieves package details by ID for admin', async () => {
    const res = await request
      .get(`/api/v1/admin/packages/${createdPackageId}`)
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe(createdPackageId)
    expect(res.body.data.hotel.name).toBe('The Himalayan Resort & Spa')
    expect(res.body.data.tripFacts.groupSize).toBe('2-12 travelers')
    expect(res.body.data.tripFacts.petPolicy).toBe('Pets not allowed')
    expect(res.body.data.tripFacts.startingPoint).toBe('Bhuntar Airport (KUU)')
    expect(res.body.data.tripFacts.endingPoint).toBe('Manali Bus Stand')
    expect(res.body.data.bookedTripsCount).toBe(0)
    expect(res.body.data.itinerary[0].dayNumber).toBe(1)
  })

  it('updates package details and replaces nested itinerary in one transaction', async () => {
    const res = await request
      .put(`/api/v1/admin/packages/${createdPackageId}`)
      .set(await asAdmin())
      .send({
        title: `Himalayan Escape Deluxe ${testSuffix}`,
        destinationId: testDestinationId,
        locationLabel: 'Manali & Solang, Himachal',
        days: 6,
        nights: 5,
        travelType: 'family',
        category: 'luxury',
        pricePaise: 4200000,
        originalPricePaise: 5500000,
        seatsAvailable: 6,
        status: 'draft',
        isFeatured: true,
        featuredRank: 2,
        badgeLabel: 'Luxury Family',
        shortDescription: 'Updated luxury description for Himalayan tour.',
        overview: 'Updated comprehensive overview.',
        highlights: ['Solang Valley', 'Rohtang Pass', 'Kasol Excursion'],
        inclusions: ['5-star hotel stay', 'All meals', 'Luxury SUV transport'],
        exclusions: ['Airfare', 'Personal shopping'],
        hotelName: 'The Grand Himalayan',
        hotelStars: 5,
        hotelRoom: 'Presidential Suite',
        hotelAmenities: ['Spa', 'Heated Pool', 'Private Butler'],
        tripFacts: {
          groupSize: 'Family private tour',
        },
        themeIds: [testThemeId],
        coverMediaId: testCoverMediaId,
        itinerary: [
          {
            dayNumber: 1,
            title: 'Welcome to Manali',
            description: 'VIP check-in and leisure evening.',
            transport: 'Luxury SUV',
            meals: 'Dinner',
            stay: 'The Grand Himalayan',
            activities: ['Welcome drink', 'Resort relaxation'],
            mediaIds: [],
          },
        ],
        faqs: [
          {
            question: 'Can this package be customized?',
            answer: 'Yes, full customization is available on request.',
            sortOrder: 1,
          },
        ],
      })

    expect(res.status).toBe(200)
    expect(res.body.data.days).toBe(6)
    expect(res.body.data.hotel.stars).toBe(5)
    expect(res.body.data.itinerary).toHaveLength(1)
    expect(res.body.data.faqs[0].question).toBe('Can this package be customized?')
  }, 20000)

  it('patches package status to published', async () => {
    const res = await request
      .patch(`/api/v1/admin/packages/${createdPackageId}/status`)
      .set(await asAdmin())
      .send({ status: 'published' })

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('published')
    expect(res.body.data.publishedAt).toBeDefined()
  })

  it('lists package on public endpoint with query filters and search', async () => {
    const res = await request.get(
      `/api/v1/packages?destination=pkg-test-dest-${testSuffix}&category=luxury`,
    )

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    expect(res.body.data.length).toBeGreaterThanOrEqual(1)

    const found = res.body.data.find((p: { id: string }) => p.id === createdPackageId)
    expect(found).toBeDefined()
    expect(found.category).toBe('luxury')
    expect(found.destination.slug).toBe(`pkg-test-dest-${testSuffix}`)
  })

  it('matches destination and theme filters by slug or name regardless of case', async () => {
    const byName = await request.get(
      `/api/v1/packages?destination=${encodeURIComponent(`PKG TEST DEST ${testSuffix}`)}`,
    )
    expect(byName.status).toBe(200)
    expect(byName.body.data.some((p: { id: string }) => p.id === createdPackageId)).toBe(true)

    const byUpperSlug = await request.get(
      `/api/v1/packages?theme=${encodeURIComponent(`PKG-TEST-THEME-${testSuffix}`)}`,
    )
    expect(byUpperSlug.status).toBe(200)
    expect(byUpperSlug.body.data.some((p: { id: string }) => p.id === createdPackageId)).toBe(true)

    const wildcard = await request.get('/api/v1/packages?destination=%25')
    expect(wildcard.status).toBe(200)
    expect(wildcard.body.data).toEqual([])
  })

  it('returns published slug on /packages/slugs', async () => {
    const res = await request.get('/api/v1/packages/slugs')

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    const slugList = res.body.data.map((s: { slug: string }) => s.slug)
    expect(slugList).toContain(createdPackageSlug)
  })

  it('returns full package detail on public /packages/:slug', async () => {
    const res = await request.get(`/api/v1/packages/${createdPackageSlug}`)

    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe(createdPackageId)
    expect(res.body.data.overview).toContain('comprehensive overview')
    expect(res.body.data.hotel.name).toBe('The Grand Himalayan')
    expect(res.body.data.itinerary).toHaveLength(1)
    expect(res.body.data.faqs).toHaveLength(1)
  })

  it('counts only confirmed and completed enquiries as booked trips', async () => {
    const statuses = ['confirmed', 'completed', 'new', 'cancelled'] as const
    const inserted = await db
      .insert(enquiries)
      .values(
        statuses.map((status, index) => ({
          reference: `KT-PKGTEST-${testSuffix}-${index}`,
          packageId: createdPackageId,
          customerName: 'Booked Count Tester',
          phone: '9876543210',
          status,
        })),
      )
      .returning({ id: enquiries.id })

    try {
      const res = await request.get(`/api/v1/packages/${createdPackageSlug}`)

      expect(res.status).toBe(200)
      expect(res.body.data.bookedTripsCount).toBe(2)
    } finally {
      await db.delete(enquiries).where(
        inArray(
          enquiries.id,
          inserted.map((row) => row.id),
        ),
      )
    }
  })

  it('returns related packages on /packages/:slug/related', async () => {
    const res = await request.get(`/api/v1/packages/${createdPackageSlug}/related?limit=4`)

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    const selfIncluded = res.body.data.some((p: { id: string }) => p.id === createdPackageId)
    expect(selfIncluded).toBe(false)
  })

  it('duplicates an existing package as draft with copy title', async () => {
    const res = await request
      .post(`/api/v1/admin/packages/${createdPackageId}/duplicate`)
      .set(await asAdmin())

    expect(res.status).toBe(201)
    expect(res.body.data.id).not.toBe(createdPackageId)
    expect(res.body.data.title).toContain('(Copy)')
    expect(res.body.data.status).toBe('draft')
    expect(res.body.data.itinerary).toHaveLength(1)

    duplicatedPackageId = res.body.data.id
  }, 20000)

  it('soft deletes package as admin and makes it unavailable publicly', async () => {
    const res = await request
      .delete(`/api/v1/admin/packages/${createdPackageId}`)
      .set(await asAdmin())

    expect(res.status).toBe(204)

    const publicRes = await request.get(`/api/v1/packages/${createdPackageSlug}`)
    expect(publicRes.status).toBe(404)
  })

  it('rejects packages that break pricing, duration or publishing rules', async () => {
    const adminAuth = await asAdmin()
    const base = {
      title: `Rule Check ${testSuffix}`,
      destinationId: testDestinationId,
      locationLabel: 'Test Location',
      days: 3,
      nights: 2,
      travelType: 'couple',
      category: 'adventure',
      pricePaise: 1000000,
      shortDescription: 'Short description',
      overview: 'Overview',
      tripFacts: {},
    }
    const invalid = [
      { ...base, nights: 4 },
      { ...base, pricePaise: 0 },
      { ...base, originalPricePaise: 900000 },
      { ...base, status: 'published' },
    ]
    for (const body of invalid) {
      const res = await request.post('/api/v1/admin/packages').set(adminAuth).send(body)
      expect(res.status).toBe(400)
    }
  })
})
