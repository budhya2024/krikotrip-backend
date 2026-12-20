import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import { galleryItems, mediaAssets } from '@/db/schema'
import { logger } from '@/shared/logger'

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
  logger.info('Starting Gallery seed...')

  const items: Array<{
    title: string
    location: string
    imageUrl: string
  }> = [
    {
      title: 'Sundarban Mangrove Safari & Spotted Deer',
      location: 'Sundarban National Park, West Bengal',
      imageUrl: 'https://images.unsplash.com/photo-1484406566174-9da000fda645?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Eco Resort Lagoon & River Pavilion',
      location: 'Hotel Sonar Bangla, Gosaba',
      imageUrl: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Radhanagar Beach & Turquoise Waters',
      location: 'Havelock Island, Andaman',
      imageUrl: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Living Root Bridges & Misty Waterfalls',
      location: 'Cherrapunji, Meghalaya',
      imageUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Traditional Houseboat on Palm-Fringed Backwaters',
      location: 'Alleppey, Kerala',
      imageUrl: 'https://images.unsplash.com/photo-1506665531195-3566af2b4dfa?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Golden Temple Reflection at Sunset',
      location: 'Amritsar, Punjab',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Snow-Covered Pine Slopes of Gulmarg',
      location: 'Gulmarg, Kashmir',
      imageUrl: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Five-Star Suite Bedroom with Forest View',
      location: 'Sundarban Luxury Outing Resort',
      imageUrl: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Sunset Thar Desert Camel Safari',
      location: 'Sam Sand Dunes, Jaisalmer, Rajasthan',
      imageUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Pristine Crescent Beach & Palm Groves',
      location: 'Palolem Beach, South Goa',
      imageUrl: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Evening Ganga Aarti Along Historic Ghats',
      location: 'Dashashwamedh Ghat, Varanasi',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Ancient Monolithic Rock-Cut Kailasa Temple',
      location: 'Ellora Caves, Maharashtra',
      imageUrl: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Munnar Tea Plantation Hill Villa',
      location: 'Munnar Hills, Kerala',
      imageUrl: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Mangrove Delta Safari Launch at Dawn',
      location: 'Gosaba Waterways, Sundarbans',
      imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Crystal Water Snorkeling & Coral Reef',
      location: 'Havelock Island, Andaman, India',
      imageUrl: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'High Altitude Pangong Lake Reflection',
      location: 'Pangong Tso, Ladakh',
      imageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Traditional Heritage City Celebration',
      location: 'Jaipur Pink City, Rajasthan',
      imageUrl: 'https://images.unsplash.com/photo-1477587458883-47145ed94245?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Sun-Drenched Agatti Coral Beach',
      location: 'Agatti Island, Lakshadweep',
      imageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
    },
    {
      title: 'Santorini Sunset Over Oia Blue Domes',
      location: 'Santorini, Greece',
      imageUrl: 'https://images.unsplash.com/photo-1570077188670-e3a8d69ac5ff?auto=format&fit=crop&w=800&q=80',
    },
    {
      title: 'Luxury Overwater Bungalow at Sunrise',
      location: 'Baa Atoll, Maldives',
      imageUrl: 'https://images.unsplash.com/photo-1514282401047-d79a71a590e8?auto=format&fit=crop&w=800&q=80',
    },
    {
      title: 'Hot Air Ballooning Over Cappadocia',
      location: 'Cappadocia, Turkey',
      imageUrl: 'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=800&q=80',
    },
    {
      title: 'Glacier Express Scenic Alpine Route',
      location: 'Zermatt, Switzerland',
      imageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=800&q=80',
    },
    {
      title: 'Luxury Catamaran Cruise in Positano',
      location: 'Amalfi Coast, Italy',
      imageUrl: 'https://images.unsplash.com/photo-1533105079780-92b9be482077?auto=format&fit=crop&w=800&q=80',
    },
    {
      title: 'Torii Gate in Autumn Forest',
      location: 'Kyoto, Japan',
      imageUrl: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=800&q=80',
    },
  ]

  for (const item of items) {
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
      imageMediaId: mediaId,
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
