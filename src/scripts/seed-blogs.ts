import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  blogCategories,
  blogPosts,
  destinations,
  mediaAssets,
} from '@/db/schema'
import { calculateReadTime } from '@/modules/blogs/blogs.service'
import { logger } from '@/shared/logger'
import { slugify } from '@/shared/slug'

const ensureExternalMedia = async (
  url: string,
  altText: string,
  purpose: 'blog_cover' | 'blog_author',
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
      purpose,
      status: 'ready',
    })
    .returning()

  if (!inserted) {
    throw new Error('Failed to insert media asset')
  }

  return inserted.id
}

const contentToMarkdown = (content: {
  intro: string
  sections: Array<{
    heading: string
    paragraphs: string[]
    highlight?: string
    image?: string
  }>
  tips?: string[]
  conclusion?: string
}): string => {
  const parts: string[] = []
  if (content.intro) {
    parts.push(content.intro)
  }
  for (const s of content.sections) {
    parts.push(`## ${s.heading}`)
    for (const p of s.paragraphs) {
      parts.push(p)
    }
    if (s.highlight) {
      parts.push(`> ${s.highlight}`)
    }
    if (s.image) {
      parts.push(`![${s.heading}](${s.image})`)
    }
  }
  if (content.tips && content.tips.length > 0) {
    parts.push('### Practical Travel Tips')
    for (const tip of content.tips) {
      parts.push(`* ${tip}`)
    }
  }
  if (content.conclusion) {
    parts.push('### Conclusion')
    parts.push(content.conclusion)
  }
  return parts.join('\n\n')
}

export const seedBlogs = async () => {
  logger.info('Starting Blogs seed (categories, posts)...')

  const categoryDefinitions = [
    { name: 'Travel Guide', displayOrder: 1 },
    { name: 'Resort & Stays', displayOrder: 2 },
    { name: 'Wildlife', displayOrder: 3 },
    { name: 'Culture & Luxury', displayOrder: 4 },
    { name: 'Adventure', displayOrder: 5 },
    { name: 'Beach & Islands', displayOrder: 6 },
    { name: 'Honeymoon', displayOrder: 7 },
  ]

  const categoryMap = new Map<string, string>()

  for (const cat of categoryDefinitions) {
    const slug = slugify(cat.name)
    const [existing] = await db
      .select({ id: blogCategories.id })
      .from(blogCategories)
      .where(eq(blogCategories.slug, slug))
      .limit(1)

    if (existing) {
      categoryMap.set(cat.name, existing.id)
    } else {
      const [inserted] = await db
        .insert(blogCategories)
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

  const existingDestinations = await db
    .select({ id: destinations.id, slug: destinations.slug })
    .from(destinations)
    .where(isNull(destinations.deletedAt))

  const destinationMap = new Map<string, string>()
  for (const d of existingDestinations) {
    destinationMap.set(d.slug, d.id)
  }

  const postsData = [
    {
      slug: 'sundarban-winter-luxury-tour-package',
      title: 'Sundarban Winter Luxury Tour Package with Hotel Sonar Bangla - Premium Safari',
      destinationSlug: 'sundarban',
      locationLabel: 'Sundarban, West Bengal',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Adventure',
      tags: ['Sundarban', 'Wildlife', 'Tiger Trail'],
      coverImageUrl: 'https://images.unsplash.com/photo-1484406566174-9da000fda645?auto=format&fit=crop&w=1000&q=80',
      coverAlt: 'Sundarban tiger reserve boat safari launch',
      authorName: 'Wildlife Safari Guide',
      authorRole: 'Lead Naturalist',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Sundarban Winter Luxury Tour Package with Hotel Sonar Bangla, winter safari Sonar Bangla Sundarban, luxury safari cruise & wilderness exploration.',
      contentMarkdown: contentToMarkdown({
        intro: 'Experience the mystical mangrove wilderness of the Sundarban Tiger Reserve in royal luxury with Hotel Sonar Bangla. Our premier winter safari brings you closer to the Bengal Tiger, spotted deer, and saltwater crocodiles.',
        sections: [
          {
            heading: 'Overview of the Sundarban Tour Package',
            paragraphs: [
              'The Sundarbans, the largest mangrove delta in the world, is a UNESCO World Heritage site known for its rich biodiversity and the Royal Bengal Tiger. Our winter luxury package is tailored for travelers who want to explore this wild paradise without compromising on comfort.',
              'From sunrise boat cruises through narrow creek networks to cultural evenings featuring local Baul songs, this package offers a complete, immersive wilderness experience.',
            ],
            highlight: 'Experience the mystical mangrove wilderness of the Sundarban Tiger Reserve in royal luxury with Hotel Sonar Bangla. Our premier winter safari brings you closer to the Bengal Tiger, spotted deer, and saltwater crocodiles.',
          },
          {
            heading: 'Why Choose Hotel Sonar Bangla for Your Sundarban Tour?',
            paragraphs: [
              'Hotel Sonar Bangla is the pinnacle of luxury hospitality in Gosaba, Sundarban. Nestled right by the tranquil river, it features private lake-view cottages, an infinity swimming pool, lush landscaped lawns, and multi-cuisine fine dining.',
              'After an adventurous day navigating the tidal waterways, return to air-conditioned comfort, modern plush bedding, hot showers, and warm Bengali hospitality.',
            ],
          },
          {
            heading: 'What Does the Tour Package Include?',
            paragraphs: [
              '1. Accommodation: Luxurious rooms and lake-view cottages at Hotel Sonar Bangla with modern amenities.',
              '2. Food Plan: All meals included (Bed Tea, Breakfast, Grand Lunch with fresh delta fish & prawns, Evening High Tea with snacks, and Buffet Dinner).',
              '3. Mangrove Safari Boat: Exclusive private motorized tourist launch with upper observation deck and safety gear.',
              '4. Forest Tours & Permits: Government forest permits, guide fees, and entry to Sajnekhali, Sudhanyakhali & Dobanki watchtowers.',
              '5. Pick-up and Drop: Private AC transportation from Kolkata to Gadkhali jetty and return.',
            ],
          },
          {
            heading: 'Itinerary for the 2 Nights 3 Days Tour Package',
            paragraphs: [
              'Day 1: Departure from Kolkata in the early morning. Board our luxury safari boat at Gadkhali. Cruise along river junctions, enjoy hot lunch onboard, check in at Hotel Sonar Bangla, and experience evening folk music by the bonfire.',
              'Day 2: Full-day deep mangrove boat safari. Explore narrow creeks, visit the Sajnekhali Tiger Interpretation Centre, climb the Sudhanyakhali watchtower, and walk the Dobanki canopy walk.',
              'Day 3: Morning village cultural walk and birdwatching. Enjoy farewell breakfast, boat cruise back to Gadkhali, and drive to Kolkata with unforgettable memories.',
            ],
          },
          {
            heading: 'Best Time to Visit Sundarban',
            paragraphs: [
              'Winter months (October to March) offer the most pleasant weather for boat safaris. Cool delta breezes, sunbathing crocodiles along mudbanks, and migratory waterfowl make it prime season for wildlife photography.',
            ],
          },
        ],
        tips: [
          'Pack warm fleece layers and windbreakers for early morning boat cruises.',
          'Carry high-magnification binoculars (8x42 or 10x42) and zoom camera lenses.',
          'Keep government-issued original photo ID handy for checkpoint verification.',
          'Sunscreen, wide-brim hats, and insect repellent are essential field gear.',
        ],
        conclusion: 'A winter journey into the Sundarbans with Hotel Sonar Bangla redefines adventure travel in West Bengal. Book early to secure your preferred weekend slots during the peak winter season.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2026-11-04T10:00:00.000Z'),
      seoTitle: 'Sundarban Winter Luxury Tour Package | Hotel Sonar Bangla',
      metaDescription: 'Book your luxury Sundarban winter safari with Hotel Sonar Bangla. 2N/3D premium river cruise, Royal Bengal Tiger tracking, and 5-star amenities.',
      canonicalUrl: 'https://krikotrip.com/blogs/sundarban-winter-luxury-tour-package',
      focusKeywords: ['sundarban tour', 'sonar bangla sundarban', 'sundarban luxury package'],
    },
    {
      slug: 'sundarban-luxury-eco-resort-booking',
      title: 'Sundarban Luxury Eco Resort Booking at Hotel Sonar Bangla - Five Star Comfort',
      destinationSlug: 'sundarban',
      locationLabel: 'Gosaba, Sundarban',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Culture & Luxury',
      tags: ['Sundarban', 'Wildlife', 'Tiger Trail', 'Luxury Resort'],
      coverImageUrl: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1000&q=80',
      coverAlt: 'Hotel Sonar Bangla Sundarban luxury resort pool and cottages',
      authorName: 'Heritage Hospitality Lead',
      authorRole: 'Resort Director',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Book your Sundarban Luxury Eco Resort Booking at Hotel Sonar Bangla via sundarbanluxurypackage (+91 70014...) for five-star comfort.',
      contentMarkdown: contentToMarkdown({
        intro: 'Nestled right at the boundary of the river and mangrove forests, Hotel Sonar Bangla provides world-class eco-conscious hospitality with an infinity swimming pool, manicured gardens, and gourmet Bengali dining.',
        sections: [
          {
            heading: 'Five-Star Comfort Amidst Pure Nature',
            paragraphs: [
              'Indulge in spacious river-view suites, handcrafted wood furniture, modern climate-controlled amenities, and rejuvenating wellness facilities after a day in the mangrove forests.',
              'Evenings come alive with authentic Baul folk music, poolside live barbecues, and cultural performances by local delta artists under starlit skies.',
            ],
            highlight: 'The Sundarbans offers an enchanting escape into nature with tranquil waters, dense mangroves, and world-class eco-luxury hospitality at Hotel Sonar Bangla.',
          },
          {
            heading: 'Exclusive Amenities & Culinary Delights',
            paragraphs: [
              'Wake up to the gentle whispers of river breezes and panoramic views of the water delta. The resort features a multi-cuisine restaurant serving traditional Bengali delicacies including fresh river prawns, Bhetki, and Hilsa, alongside continental favorites.',
              'Take a refreshing dip in the sprawling swimming pool, unwind in the manicured gardens, or enjoy high tea on the river deck during golden hour.',
            ],
          },
          {
            heading: 'Guided Mangrove Safaris & Wildlife Encounters',
            paragraphs: [
              'Experience personalized boat safaris into the heart of Sundarbans National Park. Accompanied by government-certified naturalists, explore famous watchtowers including Sajnekhali, Sudhanyakhali, and Dobanki canopy walk.',
              'Spot Royal Bengal Tigers, saltwater crocodiles, spotted deer, and over 200 species of resident and migratory birds right from the comfort of our luxury private cruise launches.',
            ],
          },
        ],
        tips: [
          'Book at least 3 weeks ahead for winter weekend stays.',
          'Enjoy evening tea overlooking the river sunset from the resort lawn.',
          'Carry government-issued photo identification for national park forest permits.',
          'Camera lenses with at least 300mm reach are recommended for wildlife photography.',
        ],
        conclusion: 'Relax, recharge, and connect with nature without sacrificing an ounce of five-star luxury. Hotel Sonar Bangla remains the gold standard for premium eco-tourism in the Sundarbans.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2026-11-04T12:00:00.000Z'),
      seoTitle: 'Sundarban Luxury Eco Resort Booking | Hotel Sonar Bangla',
      metaDescription: 'Experience five star eco luxury in the mangrove delta at Hotel Sonar Bangla Gosaba. Private cottages, pool, and guided boat safaris.',
      canonicalUrl: 'https://krikotrip.com/blogs/sundarban-luxury-eco-resort-booking',
      focusKeywords: ['sundarban resort booking', 'hotel sonar bangla', 'luxury sundarban resort'],
    },
    {
      slug: 'hotel-sonar-bangla-corporate-group-tour',
      title: 'Hotel Sonar Bangla Sundarban Corporate & Group Tour Package - Premium Outings',
      destinationSlug: 'sundarban',
      locationLabel: 'Sundarban Delta',
      badgeLabel: 'RESORT & STAYS',
      categoryName: 'Culture & Luxury',
      tags: ['Sundarban', 'Wildlife', 'Tiger Trail'],
      coverImageUrl: 'https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1000&q=80',
      coverAlt: 'Corporate offsite conference lawn and river retreat Sundarban',
      authorName: 'Corporate Events Team',
      authorRole: 'Outing Coordinator',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Hotel Sonar Bangla Sundarban Corporate & Group Tour Package - Premium Outings with team building activities and five-star hospitality.',
      contentMarkdown: contentToMarkdown({
        intro: 'Empower your corporate teams with an inspiring offsite into the Sundarbans. State-of-the-art conference facilities, luxury accommodations, and curated wilderness activities make it the ideal corporate retreat.',
        sections: [
          {
            heading: 'Team Building in the Heart of the Mangroves',
            paragraphs: [
              'Combine business strategizing with thrilling wildlife safaris, team boat races, and campfire brainstorming sessions under star-studded delta skies.',
            ],
          },
        ],
        tips: [
          'Customized conference AV equipment and catering menus available upon request.',
        ],
        conclusion: 'Transform your team dynamics with an offsite experience they will talk about for years.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2026-10-19T09:00:00.000Z'),
      seoTitle: 'Corporate & Group Tour Package | Hotel Sonar Bangla Sundarban',
      metaDescription: 'Organize your company retreat and team-building offsite at Hotel Sonar Bangla Sundarban. High-end conference setups and private river cruises.',
      canonicalUrl: 'https://krikotrip.com/blogs/hotel-sonar-bangla-corporate-group-tour',
      focusKeywords: ['corporate outing sundarban', 'group package sonar bangla'],
    },
    {
      slug: 'tropical-escapes-beach-getaways',
      title: 'Tropical Escapes & Pristine Andaman Beach Getaways',
      destinationSlug: 'andaman',
      locationLabel: 'Havelock Island, Andaman',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Beach & Islands',
      tags: ['Andaman', 'Radhanagar', 'Beaches'],
      coverImageUrl: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Pristine turquoise water and tropical palms Havelock Andaman',
      authorName: 'Pooja Sharma',
      authorRole: 'Senior Travel Editor',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Escape to the most breathtaking tropical islands of India and immerse yourself in paradise.',
      contentMarkdown: contentToMarkdown({
        intro: 'There is something inherently healing about leaving behind the bustle of city life and letting the rhythmic sound of turquoise waves dictate your schedule. From secluded lagoons in Andaman to golden sands in Goa, tropical beach vacations in India offer the ultimate reset.',
        sections: [
          {
            heading: '1. The Magic of Hidden Coastal Coves',
            paragraphs: [
              'While popular tourist hotspots offer vibrant nightlife and luxurious beachfront resorts, the true soul of tropical travel lies in venturing beyond the marked trail. Tucked between ancient mahua trees and turquoise waters are secluded coves with powdery white sand.',
              'Waking up at sunrise to catch local fishermen and paddling on crystal-clear waters where you can observe colorful coral gardens without donning snorkeling gear is an experience you will not forget.',
            ],
            highlight: 'Travel tip: Always hire local island guides when exploring marine sanctuaries. They provide insider access to quiet sandbars away from tour groups.',
          },
          {
            heading: '2. Cultural Harmony & Coastal Gastronomy',
            paragraphs: [
              'A beach getaway is as much about tasting the ocean as it is about gazing at it. Coastal markets offer day-fresh seafood seasoned with fragrant coconut, curry leaves, and freshly cracked spices.',
              'Dining with your toes immersed in warm sand beneath bamboo lanterns transforms an ordinary evening into an unforgettable memory.',
            ],
            image: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1000&q=80',
          },
        ],
        tips: [
          'Pack reef-safe sunscreen to protect delicate marine ecosystems.',
          'Always carry waterproof dry bags for small boat island transfers.',
          'Book private sunset cruises in advance for the best viewing spots.',
        ],
        conclusion: 'Whether you are planning a romantic honeymoon or a serene solo retreat, an Indian tropical escape rekindles your appreciation for the natural wonders of our nation. Let the tides guide your next great journey.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-09-12T08:00:00.000Z'),
      seoTitle: 'Tropical Escapes & Pristine Andaman Beach Getaways | KrikoTrip',
      metaDescription: 'Complete guide to tropical beach getaways across Andaman and the Konkan coast. Powder-white beaches, coral reefs, and seaside luxury.',
      canonicalUrl: 'https://krikotrip.com/blogs/tropical-escapes-beach-getaways',
      focusKeywords: ['tropical escapes andaman', 'andaman beach getaways', 'havelock island guide'],
    },
    {
      slug: 'crystal-clear-waters-white-sands',
      title: 'Crystal-Clear Waters & Golden Sands of Goa',
      destinationSlug: 'goa',
      locationLabel: 'Goa & Konkan Coast, India',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Beach & Islands',
      tags: ['Goa', 'Beaches', 'Coastal'],
      coverImageUrl: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Sunset on the golden sand beaches of South Goa',
      authorName: 'Rohan Kulkarni',
      authorRole: 'Adventure Photographer',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Explore the golden palm-fringed coastlines, heritage Portuguese churches, and serene sunset waters of Goa.',
      contentMarkdown: contentToMarkdown({
        intro: 'The sun-drenched coastline of Goa and the Konkan coast has enchanted travelers for generations. Sweeping golden sand beaches, warm Arabian Sea waters, and vibrant beach shacks make this India premier beach paradise.',
        sections: [
          {
            heading: 'Exploring South Goa Secluded Crescent Bays',
            paragraphs: [
              'While North Goa is renowned for energetic water sports and beach markets, South Goa offers tranquil bays like Palolem, Agonda, and Cola Beach bordered by freshwater lagoons.',
              'Renting a kayak at dawn to paddle with wild dolphins in the calm morning sea is one of the most magical experiences on the coast.',
            ],
            highlight: 'Visit between October and March for pleasant tropical breezes and calm swimming waters.',
          },
          {
            heading: 'Heritage Trails & Coastal Flavors',
            paragraphs: [
              'Beyond the beaches lie centuries of history in the Latin Quarter of Fontainhas in Panaji, with vibrant yellow and blue villas, and centuries-old spice plantations in Ponda.',
            ],
            image: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1000&q=80',
          },
        ],
        tips: [
          'Rent a scooter to easily explore hidden beaches and inland spice farms.',
          'Savor authentic Goan fish curry thali at family-run beach shacks.',
          'Respect local coastal conservation guidelines during turtle nesting seasons.',
        ],
        conclusion: 'Goa unique blend of relaxation, Portuguese heritage, and coastal warmth remains unmatched across India.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-09-12T09:30:00.000Z'),
      seoTitle: 'Golden Sands and Crystal Waters of Goa | KrikoTrip',
      metaDescription: 'Explore South and North Goa serene beaches, heritage Latin quarters, and authentic coastal dining with our travel guide.',
      canonicalUrl: 'https://krikotrip.com/blogs/crystal-clear-waters-white-sands',
      focusKeywords: ['goa travel guide', 'south goa beaches', 'palolem agonda cola'],
    },
    {
      slug: 'alpine-adventures-swiss-peaks',
      title: 'Alpine Adventures & Snow Trails of Gulmarg',
      destinationSlug: 'kashmir',
      locationLabel: 'Gulmarg & Kashmir Valley, India',
      badgeLabel: 'ADVENTURE',
      categoryName: 'Adventure',
      tags: ['Kashmir', 'Gulmarg', 'Snow Trek'],
      coverImageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Snow covered pine slopes and peaks in Gulmarg Kashmir',
      authorName: 'Vikram Rathore',
      authorRole: 'Mountain Expedition Lead',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Hike through wildflower alpine meadows, ride the world highest gondola, and embrace Himalayan serenity.',
      contentMarkdown: contentToMarkdown({
        intro: 'Crisp mountain air, towering deodar and pine forests, and dramatic snow-capped peaks of the Pir Panjal range—Gulmarg in Kashmir is India ultimate alpine wonder.',
        sections: [
          {
            heading: 'The World-Famous Gulmarg Gondola Experience',
            paragraphs: [
              'Ascending from Gulmarg resort through pine canopies up to Kongdoori and onward to Apharwat Peak at 4,390 meters is an unforgettable mountain journey.',
              'From the summit, enjoy panoramic vistas of Mount Nanga Parbat and endless powder snow slopes ideal for skiing and snowboarding.',
            ],
            highlight: 'Book your Gulmarg Gondola Phase 1 & 2 tickets well in advance during the peak winter snow season.',
          },
        ],
        tips: [
          'Layer thermal clothing effectively as high-altitude winds can drop temperatures rapidly.',
          'Wear waterproof snow boots with good tread for walking on Apharwat snow fields.',
        ],
        conclusion: 'Kashmir alpine landscapes inspire deep tranquility and a lasting connection to the Himalayas. It is a journey every mountain lover must take.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-09-25T07:15:00.000Z'),
      seoTitle: 'Alpine Adventures and Snow Trails of Gulmarg | KrikoTrip',
      metaDescription: 'Discover the world highest gondola, powder snow skiing slopes, and mountain lodges in Gulmarg Kashmir.',
      canonicalUrl: 'https://krikotrip.com/blogs/alpine-adventures-swiss-peaks',
      focusKeywords: ['gulmarg gondola', 'kashmir alpine trek', 'gulmarg winter skiing'],
    },
    {
      slug: 'thar-desert-safaris-jaisalmer-rajasthan',
      title: 'Thar Desert Safaris & Stargazing Across the Dunes',
      destinationSlug: 'rajasthan',
      locationLabel: 'Jaisalmer Thar Desert, Rajasthan',
      badgeLabel: 'SAFARI & DUNES',
      categoryName: 'Culture & Luxury',
      tags: ['Rajasthan', 'Thar Desert', 'Jaisalmer'],
      coverImageUrl: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Sunset camel safari over golden sand dunes of Jaisalmer',
      authorName: 'Meera Shekhawat',
      authorRole: 'Luxury Travel Curator',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Experience golden sunsets over endless Thar sand dunes, Rajasthani royal feasts, and heritage living.',
      contentMarkdown: contentToMarkdown({
        intro: 'Beyond the golden sandstone walls of Jaisalmer Fort lies the Great Indian Thar Desert—a mesmerizing expanse of undulating dunes steeped in Rajput history, folk music, and warm hospitality.',
        sections: [
          {
            heading: 'Camel Treks to Starlit Campfires',
            paragraphs: [
              'A desert safari through the Sam and Khuri sand dunes begins with a gentle camel ride as the setting sun paints the golden sands in hues of amber and crimson.',
              'Arriving at a luxury desert camp welcomed by Manganiyar musicians, Kalbeliya folk dancers, and royal Dal Baati Churma cooked over wood fires is truly unforgettable.',
            ],
          },
        ],
        tips: [
          'Pack warm woolens for desert nights as temperatures drop significantly after sunset.',
          'Carry sunglasses, sun hat, and cotton scarves for daytime sand breezes.',
        ],
        conclusion: 'The timeless romance of Rajasthan Thar Desert leaves an indelible mark on every traveler who ventures beneath its starry skies.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-10-02T11:00:00.000Z'),
      seoTitle: 'Thar Desert Safari and Stargazing in Jaisalmer | KrikoTrip',
      metaDescription: 'Complete travel guide to Thar Desert camping, camel safaris, Rajasthani royal dining, and stargazing in Jaisalmer.',
      canonicalUrl: 'https://krikotrip.com/blogs/thar-desert-safaris-jaisalmer-rajasthan',
      focusKeywords: ['jaisalmer desert safari', 'thar desert camping', 'sam sand dunes'],
    },
    {
      slug: 'hidden-gems-of-andaman-islands',
      title: 'Hidden Gems of the Andaman Archipelago',
      destinationSlug: 'andaman',
      locationLabel: 'Havelock Island, Andaman',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Beach & Islands',
      tags: ['Andaman', 'Radhanagar', 'Beaches'],
      coverImageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Powder white sand at Radhanagar beach Havelock',
      authorName: 'Arjun Verma',
      authorRole: 'Regional Destination Expert',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Uncover pristine bioluminescent waters, undisturbed coral reefs, and tranquil coastal rainforests.',
      contentMarkdown: contentToMarkdown({
        intro: 'The Andaman and Nicobar Islands in the Bay of Bengal are home to some of Asia most pristine tropical waters, white sand beaches, and dense equatorial rain forests.',
        sections: [
          {
            heading: 'Radhanagar & Elephant Beach',
            paragraphs: [
              'Radhanagar Beach on Havelock Island has consistently been ranked among the best beaches in the world. Its sweeping arc of powdery white sand bordered by ancient mahua trees creates a serene, uncommercialized haven.',
              'A short trek through tropical mangroves takes you to Elephant Beach, famed for vibrant sea anemones, clownfish, and sea turtles.',
            ],
          },
        ],
        tips: [
          'Plan your ferry rides between Port Blair, Havelock, and Neil Island in advance.',
          'Night kayaking through bioluminescent waters is an absolute must-do during new moon weeks.',
        ],
        conclusion: 'Andaman offers untouched island magic right at India doorstep. A peaceful getaway where time slows down.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-10-10T14:20:00.000Z'),
      seoTitle: 'Hidden Gems of the Andaman Archipelago | KrikoTrip',
      metaDescription: 'Discover bioluminescent night kayaking, coral diving, and secluded beaches in Andaman with our travel guide.',
      canonicalUrl: 'https://krikotrip.com/blogs/hidden-gems-of-andaman-islands',
      focusKeywords: ['andaman hidden gems', 'radhanagar beach havelock', 'elephant beach snorkeling'],
    },
    {
      slug: 'romantic-getaways-lakshadweep-islands',
      title: 'Romantic Beach Sanctuaries & Coral Lagoons in Lakshadweep',
      destinationSlug: 'lakshadweep',
      locationLabel: 'Bangaram & Agatti, Lakshadweep, India',
      badgeLabel: 'CORAL & ATOLLS',
      categoryName: 'Honeymoon',
      tags: ['Lakshadweep', 'Coral Reef', 'Bangaram', 'Honeymoon'],
      coverImageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      coverAlt: 'Turquoise coral lagoon Bangaram island Lakshadweep',
      authorName: 'Dr. Ananya Roy',
      authorRole: 'Island & Marine Travel Specialist',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=200&q=80',
      excerpt: 'Step into crystal-clear turquoise lagoons, secluded coral sandbanks, and pristine tropical serenity.',
      contentMarkdown: contentToMarkdown({
        intro: 'The Lakshadweep archipelago represents India ultimate untouched tropical paradise. With turquoise atolls, pristine sandbanks, and thriving coral reefs teeming with marine life, it offers an exclusive romantic escape like nowhere else on Earth.',
        sections: [
          {
            heading: 'Secluded Sandbanks and Vibrant Coral Gardens',
            paragraphs: [
              'Waking up to uninterrupted vistas of turquoise waters, stepping barefoot onto powder-soft white sand, and snorkeling alongside sea turtles within meters of your beach cottage define the magic of Bangaram and Agatti.',
              'Evenings unfold under canopies of coconut palms with fresh coastal catches and private candlelit dinners on secluded sandbanks bathed in moonlight.',
            ],
          },
        ],
        tips: [
          'Ensure your Lakshadweep entry permit is applied for at least 15 days in advance through registered operators.',
          'Take a scenic boat excursion to Thinnakara and Parali islands for untouched coral sandbanks.',
        ],
        conclusion: 'A secluded beach getaway in Lakshadweep is an unforgettable celebration of love, tranquility, and natural beauty in India.',
      }),
      status: 'published' as const,
      publishedAt: new Date('2025-10-18T10:00:00.000Z'),
      seoTitle: 'Romantic Sanctuaries and Coral Lagoons in Lakshadweep | KrikoTrip',
      metaDescription: 'Experience turquoise atoll bliss in Bangaram and Agatti. Honeymoon beach cottages, coral snorkeling, and permit requirements.',
      canonicalUrl: 'https://krikotrip.com/blogs/romantic-getaways-lakshadweep-islands',
      focusKeywords: ['lakshadweep honeymoon', 'bangaram coral reef', 'agatti island trip'],
    },
    {
      slug: 'kashmir-travel-guide-gulmarg-shikara',
      title: 'Kashmir Complete Travel Guide: Houseboats, Gulmarg Gondola & Secret Valleys',
      destinationSlug: 'kashmir',
      locationLabel: 'Srinagar & Gulmarg, Kashmir',
      badgeLabel: 'TRAVEL GUIDE',
      categoryName: 'Travel Guide',
      tags: ['Kashmir', 'Houseboat', 'GulmargGondola', 'DalLake', 'Himalayas'],
      coverImageUrl: 'https://images.unsplash.com/photo-1595815771614-ade9d652a65d?auto=format&fit=crop&w=800&q=80',
      coverAlt: 'Dal Lake shikara houseboat morning mist Srinagar',
      authorName: 'Sarah Jenkins',
      authorRole: 'Senior Himalayan Guide',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80',
      excerpt: 'From staying in handcrafted cedar shikaras to reaching 13,780 ft via Gulmarg Gondola, here is the quintessential Kashmir planner.',
      contentMarkdown: [
        'Immerse yourself in the jewel of the Himalayas. Early morning floating vegetable markets on Dal Lake offer a serene glimpse into local life.',
        '## Handcrafted Cedar Houseboats on Dal Lake',
        'Staying on a heritage cedar houseboat is a time-honored Kashmiri tradition. The ornate woodwork, steaming cups of kahwa tea, and gentle ripples of Dal Lake create an ambiance unlike any hotel.',
        '## Gulmarg Gondola & High Altitude Vistas',
        'Gulmarg phase-2 cable car takes travelers above the clouds to Apharwat peak, while Pahalgam betaab valley is breathtaking in autumn and spring.',
        '### Practical Travel Tips',
        '* Book Gondola Phase 2 tickets 7 days in advance.',
        '* Hire pre-paid Shikaras from designated municipal ghats.',
        '* Savor authentic Wazwan feasts featuring Rogan Josh and Gushtaba.',
        '### Conclusion',
        'Kashmir hospitality and mountain grandeur leave memories that linger for a lifetime.',
      ].join('\n\n'),
      status: 'published' as const,
      publishedAt: new Date('2026-11-14T08:00:00.000Z'),
      seoTitle: 'Kashmir Travel Guide 2026: Houseboats, Gulmarg Gondola & Itinerary | KrikoTrip',
      metaDescription: 'Plan your dream Kashmir trip with our complete 2026 travel guide. Discover Shikara stays on Dal Lake, Gulmarg cable car booking tips, and local wazwan dining.',
      canonicalUrl: 'https://krikotrip.com/blogs/kashmir-travel-guide-gulmarg-shikara',
      focusKeywords: ['kashmir travel guide', 'gulmarg gondola ride', 'dal lake houseboat', 'kashmir holiday planner'],
    },
    {
      slug: 'andaman-scuba-diving-havelock-guide',
      title: 'Scuba Diving & Catamaran Island Hopping in Havelock, Andaman',
      destinationSlug: 'andaman',
      locationLabel: 'Havelock Island, Andaman',
      badgeLabel: 'ADVENTURE',
      categoryName: 'Adventure',
      tags: ['Andaman', 'ScubaDiving', 'HavelockIsland', 'RadhanagarBeach', 'IslandHopping'],
      coverImageUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=80',
      coverAlt: 'Crystal clear waters at Radhanagar Beach Andaman',
      authorName: 'David Alcantara',
      authorRole: 'Dive Master & Marine Biologist',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80',
      excerpt: 'Everything you need to know about high-speed Makruzz catamaran ferries, Elephant beach coral reefs, and Radhanagar sunsets.',
      contentMarkdown: [
        'The Andaman archipelago boasts some of the cleanest coral reefs in South Asia. Divemasters guide beginners effortlessly through vibrant clownfish sanctuaries and shallow coral gardens at Elephant Beach.',
        '## Scuba Diving Highlights in Havelock',
        'From Dixon Pinnacle to Minerva Ledge, Havelock underwater topography features volcanic formations, giant manta rays, and barracuda shoals.',
        '## Island Hopping with High Speed Catamarans',
        'Cruising between Port Blair, Havelock, and Neil Island on air-conditioned catamarans makes transfers fast, scenic, and comfortable.',
        '### Practical Travel Tips',
        '* Get medical clearance from your doctor if taking PADI introductory courses.',
        '* Leave at least 24 hours between your last dive and any flight departure.',
        '* Book Makruzz catamaran ferry seats 2 weeks ahead in high season.',
        '### Conclusion',
        'Whether diving for the first time or logging your hundredth dive, Andaman coral waters offer world-class visibility and wonder.',
      ].join('\n\n'),
      status: 'published' as const,
      publishedAt: new Date('2026-11-09T09:00:00.000Z'),
      seoTitle: 'Andaman Island Hopping & Scuba Diving Guide 2026 | KrikoTrip',
      metaDescription: 'Complete Andaman travel guide for Havelock, Neil Island, and Port Blair. Learn scuba diving spots, catamaran ferry schedules, and beach permits.',
      canonicalUrl: 'https://krikotrip.com/blogs/andaman-scuba-diving-havelock-guide',
      focusKeywords: ['andaman scuba diving', 'havelock island ferry', 'radhanagar beach sunset'],
    },
    {
      slug: 'kerala-backwaters-houseboat-munnar-tea',
      title: 'Alleppey Backwaters Houseboat Cruise & Munnar Misty Tea Trail',
      destinationSlug: 'kerala',
      locationLabel: 'Alleppey & Munnar, Kerala',
      badgeLabel: 'RESORT & STAYS',
      categoryName: 'Culture & Luxury',
      tags: ['Kerala', 'AlleppeyHouseboat', 'MunnarTea', 'Backwaters', 'KeralaTourism'],
      coverImageUrl: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=800&q=80',
      coverAlt: 'Traditional wooden houseboat gliding along Alleppey backwaters Kerala',
      authorName: 'Amina Al-Mansoor',
      authorRole: 'Culinary & Culture Specialist',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80',
      excerpt: 'Savor freshly cooked Karimeen fry on a luxury thatched houseboat while cruising palm-fringed lagoons.',
      contentMarkdown: [
        'Kerala God Own Country lives up to its name. Starting with private luxury houseboats in Alleppey, followed by a scenic drive uphill through winding cardamom hills to Munnar tea estates shrouded in mountain fog.',
        '## Gliding on Kettuvallam Houseboats',
        'Cruise alongside emerald paddy fields below sea level in Kuttanad, with an onboard private chef preparing traditional banana leaf meals.',
        '## Munnar Tea Terraces & Eravikulam',
        'Climb through misty rolling hills into world-famous tea gardens, spotting Nilgiri Tahr mountain goats in Eravikulam National Park.',
        '### Practical Travel Tips',
        '* Choose air-conditioned luxury houseboats with verified Kerala Tourism gold star ratings.',
        '* Sample fresh toddy and Karimeen Pollichathu at riverside shacks.',
        '* Carry light woolen sweaters for cool Munnar evenings.',
        '### Conclusion',
        'The combination of tranquil backwater canals and invigorating tea-scented mountain air makes Kerala the ideal rejuvenation holiday.',
      ].join('\n\n'),
      status: 'published' as const,
      publishedAt: new Date('2026-10-28T09:30:00.000Z'),
      seoTitle: 'Kerala Houseboat Cruise & Munnar Hill Retreat Guide | KrikoTrip',
      metaDescription: 'Explore Kerala luxury backwater houseboats and Munnar tea gardens. Full price estimates, chef menus, and seasonal advice.',
      canonicalUrl: 'https://krikotrip.com/blogs/kerala-backwaters-houseboat-munnar-tea',
      focusKeywords: ['kerala houseboat', 'alleppey backwaters', 'munnar tea plantations'],
    },
    {
      slug: 'sundarban-royal-bengal-tiger-safari',
      title: 'Sundarban Mangrove Safari: Tracking the Royal Bengal Tiger',
      destinationSlug: 'sundarban',
      locationLabel: 'Sundarban Biosphere Reserve, West Bengal',
      badgeLabel: 'WILDLIFE',
      categoryName: 'Wildlife',
      tags: ['Sundarban', 'TigerSafari', 'Wildlife', 'Mangroves', 'EcoTourism'],
      coverImageUrl: 'https://images.unsplash.com/photo-1561731216-c3a4d99437d5?auto=format&fit=crop&w=800&q=80',
      coverAlt: 'Sundarbans mangrove canal and tidal waters',
      authorName: 'Subhash Chandra Roy',
      authorRole: 'Wildlife Biologist',
      authorAvatarUrl: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=120&q=80',
      excerpt: 'Navigate the worlds largest mangrove delta on silent motor launches past mudflats and canopy watchtowers.',
      contentMarkdown: [
        'The Sundarbans delta is a UNESCO World Heritage sanctuary where tigers swim across salt water channels and estuarine crocodiles bask along sandy banks. Dobanki canopy walk offers safe bird-eye views.',
        '## The Apex Predator of the Mangroves',
        'Unlike other tiger habitats, tracking tigers in the Sundarbans happens entirely from the deck of safari boats. Watch for pugmarks on soft mudbanks exposed at low tide.',
        '## Watchtowers & Delta Ecology',
        'Sajnekhali, Sudhanyakhali, and Netidhopani watchtowers provide vantage points over sweet-water ponds where chital deer, wild boars, and tigers gather.',
        '### Practical Travel Tips',
        '* Silence on the boat launch is essential for spotting wildlife in narrow creeks.',
        '* Wear neutral earthy colored clothing (greens, browns, khakis).',
        '* Hire experienced local boat captains familiar with tidal navigation.',
        '### Conclusion',
        'Venturing into the primeval mangrove world of the Royal Bengal Tiger is a humbling wildlife expedition found nowhere else on the planet.',
      ].join('\n\n'),
      status: 'draft' as const,
      publishedAt: null,
      seoTitle: 'Sundarban Royal Bengal Tiger Safari Planner 2026 | KrikoTrip',
      metaDescription: 'How to experience the Sundarbans mangrove tiger safari. Boat launch hire, forest permit passes, and eco-cottage bookings.',
      canonicalUrl: 'https://krikotrip.com/blogs/sundarban-royal-bengal-tiger-safari',
      focusKeywords: ['sundarban tiger safari', 'royal bengal tiger delta', 'sundarban tour packages'],
    },
  ]

  for (const post of postsData) {
    const categoryId = categoryMap.get(post.categoryName)
    if (!categoryId) {
      logger.warn(`Category ${post.categoryName} not found for post ${post.slug}, skipping`)
      continue
    }

    const coverMediaId = await ensureExternalMedia(
      post.coverImageUrl,
      post.coverAlt,
      'blog_cover',
    )

    let authorAvatarMediaId: string | undefined
    if (post.authorAvatarUrl) {
      authorAvatarMediaId = await ensureExternalMedia(
        post.authorAvatarUrl,
        `${post.authorName} avatar`,
        'blog_author',
      )
    }

    const destinationId = post.destinationSlug
      ? destinationMap.get(post.destinationSlug)
      : undefined

    const readTimeMinutes = calculateReadTime(post.contentMarkdown)

    const [existing] = await db
      .select({ id: blogPosts.id })
      .from(blogPosts)
      .where(eq(blogPosts.slug, post.slug))
      .limit(1)

    if (existing) {
      await db
        .update(blogPosts)
        .set({
          title: post.title,
          excerpt: post.excerpt,
          contentMarkdown: post.contentMarkdown,
          coverMediaId,
          coverAlt: post.coverAlt,
          categoryId,
          destinationId: destinationId ?? null,
          locationLabel: post.locationLabel,
          badgeLabel: post.badgeLabel,
          tags: post.tags,
          authorName: post.authorName,
          authorRole: post.authorRole,
          authorAvatarMediaId: authorAvatarMediaId ?? null,
          readTimeMinutes,
          status: post.status,
          publishedAt: post.publishedAt,
          seoTitle: post.seoTitle,
          metaDescription: post.metaDescription,
          canonicalUrl: post.canonicalUrl,
          focusKeywords: post.focusKeywords,
          updatedAt: new Date(),
        })
        .where(eq(blogPosts.id, existing.id))
      logger.info(`Updated blog post: ${post.slug}`)
    } else {
      await db
        .insert(blogPosts)
        .values({
          slug: post.slug,
          title: post.title,
          excerpt: post.excerpt,
          contentMarkdown: post.contentMarkdown,
          coverMediaId,
          coverAlt: post.coverAlt,
          categoryId,
          destinationId: destinationId ?? null,
          locationLabel: post.locationLabel,
          badgeLabel: post.badgeLabel,
          tags: post.tags,
          authorName: post.authorName,
          authorRole: post.authorRole,
          authorAvatarMediaId: authorAvatarMediaId ?? null,
          readTimeMinutes,
          status: post.status,
          publishedAt: post.publishedAt,
          seoTitle: post.seoTitle,
          metaDescription: post.metaDescription,
          canonicalUrl: post.canonicalUrl,
          focusKeywords: post.focusKeywords,
        })
      logger.info(`Inserted blog post: ${post.slug}`)
    }
  }

  logger.info('Blogs seed completed successfully.')
}

if (import.meta.main) {
  seedBlogs()
    .then(() => {
      logger.info('Finished seeding blogs')
      process.exit(0)
    })
    .catch((error) => {
      logger.error({ error }, 'Failed to seed blogs')
      process.exit(1)
    })
}
