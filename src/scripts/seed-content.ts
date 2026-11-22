import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, mediaAssets, travelThemes } from '@/db/schema'
import { logger } from '@/shared/logger'

interface SeedDestination {
  slug: string
  name: string
  region: string
  country: string
  continent: string
  summary: string
  activitiesLabel: string
  isFeatured: boolean
  isVendorTerritory: boolean
  displayOrder: number
  imageUrl: string
}

interface SeedTheme {
  slug: string
  name: string
  imageUrl: string
  linkUrl: string | null
  displayOrder: number
}

const destinationsToSeed: SeedDestination[] = [
  {
    slug: 'andaman',
    name: 'Andaman Islands',
    region: 'Andaman and Nicobar Islands',
    country: 'India',
    continent: 'Asia',
    summary: 'Pristine white sand beaches, turquoise waters, coral reefs, and exotic rainforests in the Bay of Bengal.',
    activitiesLabel: '08 Activities',
    isFeatured: true,
    isVendorTerritory: true,
    displayOrder: 1,
    imageUrl: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'kashmir',
    name: 'Kashmir Valley',
    region: 'Jammu and Kashmir',
    country: 'India',
    continent: 'Asia',
    summary: 'Paradise on earth featuring snow-capped peaks, serene Dal Lake shikaras, and verdant valleys.',
    activitiesLabel: '06 Activities',
    isFeatured: true,
    isVendorTerritory: true,
    displayOrder: 2,
    imageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'kerala',
    name: 'Kerala Backwaters',
    region: 'Kerala',
    country: 'India',
    continent: 'Asia',
    summary: 'Tranquil houseboat cruises through emerald palm-fringed canals, Ayurvedic wellness, and lush hills.',
    activitiesLabel: '07 Activities',
    isFeatured: true,
    isVendorTerritory: true,
    displayOrder: 3,
    imageUrl: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'goa',
    name: 'Goa Beaches',
    region: 'Goa',
    country: 'India',
    continent: 'Asia',
    summary: 'Sun-kissed Arabian Sea coastline, vibrant nightlife, Portuguese colonial architecture, and watersports.',
    activitiesLabel: '09 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 4,
    imageUrl: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'rajasthan',
    name: 'Royal Rajasthan',
    region: 'Rajasthan',
    country: 'India',
    continent: 'Asia',
    summary: 'Land of majestic hill forts, opulent royal palaces, Thar desert safaris, and rich heritage.',
    activitiesLabel: '08 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 5,
    imageUrl: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'himachal',
    name: 'Himachal (Manali)',
    region: 'Himachal Pradesh',
    country: 'India',
    continent: 'Asia',
    summary: 'Pine forests, towering Himalayan ranges, alpine river adventures, and mountain retreats.',
    activitiesLabel: '05 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 6,
    imageUrl: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'sundarban',
    name: 'Sundarban Mangroves',
    region: 'West Bengal',
    country: 'India',
    continent: 'Asia',
    summary: 'UNESCO World Heritage delta, dense mangrove forests, and the iconic Royal Bengal Tiger habitat.',
    activitiesLabel: '04 Activities',
    isFeatured: true,
    isVendorTerritory: true,
    displayOrder: 7,
    imageUrl: 'https://images.unsplash.com/photo-1484406566174-9da000fda645?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'ladakh',
    name: 'Leh Ladakh',
    region: 'Ladakh',
    country: 'India',
    continent: 'Asia',
    summary: 'High-altitude desert wonderland, ancient Tibetan monasteries, Pangong Tso lake, and mountain passes.',
    activitiesLabel: '06 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 8,
    imageUrl: 'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'varanasi',
    name: 'Varanasi Heritage',
    region: 'Uttar Pradesh',
    country: 'India',
    continent: 'Asia',
    summary: 'One of the oldest continuously inhabited cities in the world, sacred Ganges ghats, and evening Aarti.',
    activitiesLabel: '05 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 9,
    imageUrl: 'https://images.unsplash.com/photo-1561361513-2d000a50f0dc?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'darjeeling',
    name: 'Darjeeling Hills',
    region: 'West Bengal',
    country: 'India',
    continent: 'Asia',
    summary: 'World-renowned aromatic tea gardens, Himalayan mountain railways, and Kanchenjunga viewpoints.',
    activitiesLabel: '04 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 10,
    imageUrl: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'ooty',
    name: 'Ooty & Nilgiris',
    region: 'Tamil Nadu',
    country: 'India',
    continent: 'Asia',
    summary: 'Queen of Hill Stations with rolling Nilgiri mountain tea estates, colonial gardens, and lakes.',
    activitiesLabel: '05 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 11,
    imageUrl: 'https://images.unsplash.com/photo-1589182373726-e4f658ab50f0?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'rishikesh',
    name: 'Rishikesh Yoga',
    region: 'Uttarakhand',
    country: 'India',
    continent: 'Asia',
    summary: 'Yoga capital of the world on the banks of the sacred Ganges with thrilling white-water rafting.',
    activitiesLabel: '06 Activities',
    isFeatured: true,
    isVendorTerritory: false,
    displayOrder: 12,
    imageUrl: 'https://images.unsplash.com/photo-1518684079-3c830dcef090?auto=format&fit=crop&w=1200&q=80',
  },
  {
    slug: 'gangtok',
    name: 'Gangtok & Sikkim',
    region: 'Sikkim',
    country: 'India',
    continent: 'Asia',
    summary: 'Scenic capital of Sikkim surrounded by majestic Himalayan views, Buddhist monasteries, and alpine lakes.',
    activitiesLabel: '06 Activities',
    isFeatured: false,
    isVendorTerritory: true,
    displayOrder: 13,
    imageUrl: 'https://images.unsplash.com/photo-1544735716-392fe2489ffa?auto=format&fit=crop&w=1200&q=80',
  },
]

const themesToSeed: SeedTheme[] = [
  {
    slug: 'cities',
    name: 'Cities',
    imageUrl: 'https://images.unsplash.com/photo-1508009603885-50cf7c579365?auto=format&fit=crop&w=1400&q=80',
    linkUrl: '/tour-packages?theme=cities',
    displayOrder: 1,
  },
  {
    slug: 'cruise',
    name: 'Cruise',
    imageUrl: 'https://images.unsplash.com/photo-1548574505-5e239809ee19?auto=format&fit=crop&w=1000&q=80',
    linkUrl: '/tour-packages?theme=cruise',
    displayOrder: 2,
  },
  {
    slug: 'heritage',
    name: 'Heritage',
    imageUrl: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=heritage',
    displayOrder: 3,
  },
  {
    slug: 'hills',
    name: 'Hill Stations',
    imageUrl: 'https://images.unsplash.com/photo-1426604966848-d7adac402bff?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=hills',
    displayOrder: 4,
  },
  {
    slug: 'beach',
    name: 'Beach',
    imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=beach',
    displayOrder: 5,
  },
  {
    slug: 'honeymoon',
    name: 'Honeymoon & Romantic Getaways',
    imageUrl: 'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=honeymoon',
    displayOrder: 6,
  },
  {
    slug: 'adventure',
    name: 'Mountain Adventure & Treks',
    imageUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=adventure',
    displayOrder: 7,
  },
  {
    slug: 'luxury',
    name: 'Luxury Heritage Resorts & Palaces',
    imageUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=luxury',
    displayOrder: 8,
  },
  {
    slug: 'wildlife',
    name: 'Wildlife Safari & Jungle Lodges',
    imageUrl: 'https://images.unsplash.com/photo-1516426122078-c23e76319801?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=wildlife',
    displayOrder: 9,
  },
  {
    slug: 'cultural',
    name: 'Cultural & Spiritual Expeditions',
    imageUrl: 'https://images.unsplash.com/photo-1548013146-72479768bada?auto=format&fit=crop&w=900&q=80',
    linkUrl: '/tour-packages?theme=cultural',
    displayOrder: 10,
  },
]

const getOrCreateExternalMedia = async (
  externalUrl: string,
  purpose: 'destination' | 'theme',
  altText: string,
): Promise<string> => {
  const [existing] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(eq(mediaAssets.externalUrl, externalUrl))
    .limit(1)

  if (existing) {
    return existing.id
  }

  const [inserted] = await db
    .insert(mediaAssets)
    .values({
      source: 'external',
      externalUrl,
      kind: 'image',
      mimeType: 'image/jpeg',
      sizeBytes: 500000,
      width: 1200,
      height: 800,
      altText,
      purpose,
      status: 'ready',
    })
    .returning({ id: mediaAssets.id })

  if (!inserted) {
    throw new Error(`Failed to insert media asset for ${externalUrl}`)
  }

  return inserted.id
}

const seed = async () => {
  logger.info('Starting content seed (part 1: destinations & themes)...')

  for (const item of destinationsToSeed) {
    const heroMediaId = await getOrCreateExternalMedia(
      item.imageUrl,
      'destination',
      item.name,
    )

    await db
      .insert(destinations)
      .values({
        slug: item.slug,
        name: item.name,
        region: item.region,
        country: item.country,
        continent: item.continent,
        summary: item.summary,
        heroMediaId,
        activitiesLabel: item.activitiesLabel,
        isFeatured: item.isFeatured,
        isVendorTerritory: item.isVendorTerritory,
        displayOrder: item.displayOrder,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: destinations.slug,
        set: {
          name: item.name,
          region: item.region,
          country: item.country,
          continent: item.continent,
          summary: item.summary,
          heroMediaId,
          activitiesLabel: item.activitiesLabel,
          isFeatured: item.isFeatured,
          isVendorTerritory: item.isVendorTerritory,
          displayOrder: item.displayOrder,
          isActive: true,
          updatedAt: new Date(),
        },
      })
    logger.info(`Seeded destination: ${item.name} (${item.slug})`)
  }

  for (const item of themesToSeed) {
    const photoMediaId = await getOrCreateExternalMedia(
      item.imageUrl,
      'theme',
      item.name,
    )

    await db
      .insert(travelThemes)
      .values({
        slug: item.slug,
        name: item.name,
        photoMediaId,
        linkUrl: item.linkUrl,
        displayOrder: item.displayOrder,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: travelThemes.slug,
        set: {
          name: item.name,
          photoMediaId,
          linkUrl: item.linkUrl,
          displayOrder: item.displayOrder,
          isActive: true,
          updatedAt: new Date(),
        },
      })
    logger.info(`Seeded theme: ${item.name} (${item.slug})`)
  }

  logger.info('Finished content seed part 1 successfully.')
  process.exit(0)
}

seed().catch((error) => {
  logger.error(error, 'Content seed failed')
  process.exit(1)
})
