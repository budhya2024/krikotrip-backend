import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  galleryCategories,
  galleryItems,
  mediaAssets,
} from '@/db/schema'
import { logger } from '@/shared/logger'
import { slugify } from '@/shared/slug'

const ensureExternalMedia = async (
  url: string,
  altText: string,
): Promise<string> => {
  const [existing] = await db
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.externalUrl, url),
        isNull(mediaAssets.deletedAt),
      ),
    )
    .limit(1)

  if (existing) {
    return existing.id
  }

  const [inserted] = await db
    .insert(mediaAssets)
    .values({
      source: 'external',
      externalUrl: url,
      kind: 'image',
      mimeType: 'image/webp',
      sizeBytes: 0,
      altText,
      purpose: 'gallery',
      status: 'ready',
    })
    .returning()

  if (!inserted) {
    throw new Error('Failed to insert media asset')
  }

  return inserted.id
}

export const seedGallery = async () => {
  logger.info('Starting Gallery seed (categories, items)...')

  const categories = [
    { name: 'Wildlife & Safaris', displayOrder: 1 },
    { name: 'Beaches & Islands', displayOrder: 2 },
    { name: 'Luxury Resorts', displayOrder: 3 },
    { name: 'Mountains & Lakes', displayOrder: 4 },
    { name: 'Culture & Heritage', displayOrder: 5 },
    { name: 'Destinations', displayOrder: 6 },
    { name: 'Hotels', displayOrder: 7 },
    { name: 'Activities', displayOrder: 8 },
    { name: 'Cruises', displayOrder: 9 },
  ]

  const categoryMap = new Map<string, string>()

  for (const cat of categories) {
    const slug = slugify(cat.name)
    const [existing] = await db
      .select({ id: galleryCategories.id })
      .from(galleryCategories)
      .where(eq(galleryCategories.slug, slug))
      .limit(1)

    if (existing) {
      categoryMap.set(cat.name, existing.id)
    } else {
      const [inserted] = await db
        .insert(galleryCategories)
        .values({
          name: cat.name,
          slug,
          displayOrder: cat.displayOrder,
        })
        .returning()

      if (inserted) {
        categoryMap.set(cat.name, inserted.id)
      }
    }
  }

  const items: Array<{
    title: string
    location: string
    categoryName: string
    imageUrl: string
    aspect: 'landscape' | 'portrait' | 'wide'
    displayOrder: number
  }> = [
    {
      title: 'Sundarban Mangrove Safari & Spotted Deer',
      location: 'Sundarban National Park, West Bengal',
      categoryName: 'Wildlife & Safaris',
      imageUrl: 'https://images.unsplash.com/photo-1484406566174-9da000fda645?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 1,
    },
    {
      title: 'Eco Resort Lagoon & River Pavilion',
      location: 'Hotel Sonar Bangla, Gosaba',
      categoryName: 'Luxury Resorts',
      imageUrl: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 2,
    },
    {
      title: 'Radhanagar Beach & Turquoise Waters',
      location: 'Havelock Island, Andaman',
      categoryName: 'Beaches & Islands',
      imageUrl: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 3,
    },
    {
      title: 'Living Root Bridges & Misty Waterfalls',
      location: 'Cherrapunji, Meghalaya',
      categoryName: 'Mountains & Lakes',
      imageUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
      aspect: 'portrait',
      displayOrder: 4,
    },
    {
      title: 'Traditional Houseboat on Palm-Fringed Backwaters',
      location: 'Alleppey, Kerala',
      categoryName: 'Beaches & Islands',
      imageUrl: 'https://images.unsplash.com/photo-1506665531195-3566af2b4dfa?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 5,
    },
    {
      title: 'Golden Temple Reflection at Sunset',
      location: 'Amritsar, Punjab',
      categoryName: 'Culture & Heritage',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 6,
    },
    {
      title: 'Snow-Covered Pine Slopes of Gulmarg',
      location: 'Gulmarg, Kashmir',
      categoryName: 'Mountains & Lakes',
      imageUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 7,
    },
    {
      title: 'Five-Star Suite Bedroom with Forest View',
      location: 'Sundarban Luxury Outing Resort',
      categoryName: 'Luxury Resorts',
      imageUrl: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 8,
    },
    {
      title: 'Sunset Thar Desert Camel Safari',
      location: 'Sam Sand Dunes, Jaisalmer, Rajasthan',
      categoryName: 'Wildlife & Safaris',
      imageUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 9,
    },
    {
      title: 'Pristine Crescent Beach & Palm Groves',
      location: 'Palolem Beach, South Goa',
      categoryName: 'Beaches & Islands',
      imageUrl: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?auto=format&fit=crop&w=1200&q=80',
      aspect: 'portrait',
      displayOrder: 10,
    },
    {
      title: 'Evening Ganga Aarti Along Historic Ghats',
      location: 'Dashashwamedh Ghat, Varanasi',
      categoryName: 'Culture & Heritage',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 11,
    },
    {
      title: 'Ancient Monolithic Rock-Cut Kailasa Temple',
      location: 'Ellora Caves, Maharashtra',
      categoryName: 'Culture & Heritage',
      imageUrl: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 12,
    },
    {
      title: 'Munnar Tea Plantation Hill Villa',
      location: 'Munnar Hills, Kerala',
      categoryName: 'Luxury Resorts',
      imageUrl: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 13,
    },
    {
      title: 'Mangrove Delta Safari Launch at Dawn',
      location: 'Gosaba Waterways, Sundarbans',
      categoryName: 'Wildlife & Safaris',
      imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 14,
    },
    {
      title: 'Crystal Water Snorkeling & Coral Reef',
      location: 'Havelock Island, Andaman, India',
      categoryName: 'Beaches & Islands',
      imageUrl: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 15,
    },
    {
      title: 'High Altitude Pangong Lake Reflection',
      location: 'Pangong Tso, Ladakh',
      categoryName: 'Mountains & Lakes',
      imageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 16,
    },
    {
      title: 'Traditional Heritage City Celebration',
      location: 'Jaipur Pink City, Rajasthan',
      categoryName: 'Culture & Heritage',
      imageUrl: 'https://images.unsplash.com/photo-1477587458883-47145ed94245?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 17,
    },
    {
      title: 'Sun-Drenched Agatti Coral Beach',
      location: 'Agatti Island, Lakshadweep',
      categoryName: 'Beaches & Islands',
      imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      aspect: 'landscape',
      displayOrder: 18,
    },
    {
      title: 'Santorini Sunset Over Oia Blue Domes',
      location: 'Santorini, Greece',
      categoryName: 'Destinations',
      imageUrl: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 19,
    },
    {
      title: 'Luxury Overwater Bungalow at Sunrise',
      location: 'Baa Atoll, Maldives',
      categoryName: 'Hotels',
      imageUrl: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 20,
    },
    {
      title: 'Hot Air Ballooning Over Cappadocia',
      location: 'Cappadocia, Turkey',
      categoryName: 'Activities',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 21,
    },
    {
      title: 'Glacier Express Scenic Alpine Route',
      location: 'Zermatt, Switzerland',
      categoryName: 'Destinations',
      imageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 22,
    },
    {
      title: 'Luxury Catamaran Cruise in Positano',
      location: 'Amalfi Coast, Italy',
      categoryName: 'Cruises',
      imageUrl: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 23,
    },
    {
      title: 'Torii Gate in Autumn Forest',
      location: 'Kyoto, Japan',
      categoryName: 'Destinations',
      imageUrl: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80',
      aspect: 'landscape',
      displayOrder: 24,
    },
  ]

  for (const item of items) {
    const categoryId = categoryMap.get(item.categoryName)
    if (!categoryId) {
      continue
    }

    const [existing] = await db
      .select({ id: galleryItems.id })
      .from(galleryItems)
      .where(and(eq(galleryItems.title, item.title), isNull(galleryItems.deletedAt)))
      .limit(1)

    if (existing) {
      continue
    }

    const mediaId = await ensureExternalMedia(item.imageUrl, item.title)

    await db.insert(galleryItems).values({
      title: item.title,
      location: item.location,
      categoryId,
      imageMediaId: mediaId,
      aspect: item.aspect,
      displayOrder: item.displayOrder,
      isActive: true,
    })
  }

  logger.info('Gallery seed completed successfully!')
}

if (import.meta.main) {
  seedGallery()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, 'Gallery seed failed')
      process.exit(1)
    })
}
