import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  destinations,
  itineraryDays,
  mediaAssets,
  packageFaqs,
  packageMedia,
  packageThemes,
  tourPackages,
  travelThemes,
} from '@/db/schema'
import { seedDefaultSettings } from '@/modules/settings/settings.service'
import { logger } from '@/shared/logger'
import { requireRow } from '@/shared/rows'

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

interface SeedItineraryDay {
  dayNumber: number
  title: string
  description: string
  transport?: string
  meals?: string
  stay?: string
  activities?: string[]
}

interface SeedFaq {
  question: string
  answer: string
}

interface SeedPackage {
  slug: string
  title: string
  subtitle?: string
  destinationSlug: string
  locationLabel: string
  country: string
  days: number
  nights: number
  travelType: 'couple' | 'family' | 'honeymoon' | 'leisure' | 'adventure' | 'group'
  category: 'adventure' | 'luxury' | 'honeymoon' | 'family' | 'cultural'
  pricePaise: number
  originalPricePaise?: number
  seatsAvailable?: number
  isFeatured: boolean
  featuredRank?: number | null
  badgeLabel?: string
  shortDescription: string
  overview: string
  highlights: string[]
  inclusions: string[]
  exclusions: string[]
  hotelName: string
  hotelStars: number
  hotelRoom: string
  hotelAmenities: string[]
  tripFacts: {
    groupSize?: string
    languages?: string
    bestSeason?: string
    startingPoint?: string
    endingPoint?: string
  }
  coverImageUrl: string
  galleryImageUrls: string[]
  themeSlugs: string[]
  itinerary: SeedItineraryDay[]
  faqs: SeedFaq[]
  seoTitle?: string
  metaDescription?: string
  ratingAvg?: string
  reviewsCount?: number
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

const packagesToSeed: SeedPackage[] = [
  {
    slug: 'andaman-short-stay',
    title: 'Andaman Short Stay Tour Package (3 nts Port Blair + 1 nt Havelock)',
    subtitle: 'Tropical Getaway to Port Blair & Havelock',
    destinationSlug: 'andaman',
    locationLabel: 'Port Blair & Havelock Island, Andaman',
    country: 'India',
    days: 5,
    nights: 4,
    travelType: 'couple',
    category: 'adventure',
    pricePaise: 1850000,
    originalPricePaise: 2200000,
    seatsAvailable: 12,
    isFeatured: true,
    featuredRank: 1,
    badgeLabel: 'Bestseller',
    shortDescription: 'Discover the perfect Andaman Tour package, with 3-night stays in Port Blair and 1 night in tranquil Havelock Island.',
    overview: 'Embark on an unforgettable tropical voyage to the Andaman Islands with KrikoTrip. Experience the historic Cellular Jail in Port Blair, witness the legendary Light and Sound Show, cruise on high-speed catamarans to world-famous Havelock Island, and sink your toes into the powdery white sands of Radhanagar Beach (voted Asia\'s Best Beach).',
    highlights: [
      'High-speed luxury catamaran cruise between Port Blair and Havelock',
      'Visit Asia\'s finest Radhanagar Beach (Beach No. 7) for a breathtaking sunset',
      'Sound & Light Show at Historic Cellular Jail National Memorial',
      'Complimentary snorkeling session with certified safety divers',
      'Private AC vehicle for all airport, jetty, and sightseeing transfers',
      'Daily gourmet buffet breakfast and chef-crafted dinner at resort',
    ],
    inclusions: [
      '4 Nights AC Luxury Hotel Accommodation on double occupancy',
      'Daily Chef\'s Buffet Breakfast and Multi-Cuisine Dinner',
      'All airport and ferry jetty transfers in private AC vehicle',
      'Luxury Catamaran tickets (Makruzz / Green Ocean) in Premium Class',
      'Entry permits, monuments tickets, and parking fees',
      'Complimentary snorkeling experience at Elephant Beach',
      '24/7 dedicated on-ground Tour Coordinator',
    ],
    exclusions: [
      'Domestic or International flight airfare',
      'Personal expenses, room service, laundry, and alcoholic beverages',
      'Optional water activities (Scuba diving, Sea Walk, Parasailing)',
      'Camera fees at monuments (if applicable)',
      'Travel insurance coverage',
    ],
    hotelName: 'Sea Shell Resort & Spa',
    hotelStars: 4,
    hotelRoom: 'Deluxe Ocean View AC Villa',
    hotelAmenities: ['Swimming Pool', 'Beachfront Access', 'Free Wi-Fi', 'Spa & Wellness', 'Restaurant & Bar'],
    tripFacts: {
      groupSize: '2-12 travelers',
      languages: 'English, Hindi, Bengali',
      bestSeason: 'Oct - May',
      startingPoint: 'Port Blair Airport (IXZ)',
      endingPoint: 'Port Blair Airport (IXZ)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['beach', 'adventure', 'honeymoon'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Port Blair & Cellular Jail Light Show',
        description: 'Arrive at Veer Savarkar International Airport in Port Blair where our representative will welcome you. Check into your resort and freshen up. In the afternoon, visit Cellular Jail and experience the moving Sound & Light Show.',
        transport: 'Private AC Sedan',
        meals: 'Dinner Included',
        stay: 'Sea Shell Resort & Spa, Port Blair',
        activities: ['Airport Pick-up', 'Cellular Jail Visit', 'Sound & Light Show'],
      },
      {
        dayNumber: 2,
        title: 'High-Speed Catamaran to Havelock & Radhanagar Sunset',
        description: 'Board the morning luxury catamaran to Havelock Island. Check in to your beachfront villa. In the late afternoon, head to Radhanagar Beach and marvel at the magical sunset over the turquoise Andaman Sea.',
        transport: 'Makruzz Luxury Catamaran + AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'Symphony Palms Beach Resort, Havelock',
        activities: ['Catamaran Cruise', 'Radhanagar Beach Walk', 'Sunset Photography'],
      },
      {
        dayNumber: 3,
        title: 'Elephant Beach Coral Reef Snorkeling & Watersports',
        description: 'Take an exciting speedboat ride to Elephant Beach. Enjoy a guided snorkeling session with certified divers over vibrant coral reefs. Optional activities include sea walk, jet skiing, and glass-bottom boat rides.',
        transport: 'Speedboat & Island Cab',
        meals: 'Breakfast & Dinner',
        stay: 'Symphony Palms Beach Resort, Havelock',
        activities: ['Speedboat Cruise', 'Guided Snorkeling', 'Beach Watersports'],
      },
      {
        dayNumber: 4,
        title: 'Return Ferry to Port Blair & Local Souvenir Shopping',
        description: 'After breakfast, take the return ferry to Port Blair. In the afternoon, explore Sagarika Government Emporium and Aberdeen Bazaar for handmade mother-of-pearl crafts and local spices.',
        transport: 'Makruzz Ferry + Private Cab',
        meals: 'Breakfast & Dinner',
        stay: 'Sea Shell Resort & Spa, Port Blair',
        activities: ['Jetty Transfer', 'Sagarika Handicrafts', 'Farewell Dinner'],
      },
      {
        dayNumber: 5,
        title: 'Departure Transfer with Cherished Island Memories',
        description: 'Enjoy a leisurely breakfast overlooking the ocean. Our chauffeur will transfer you to Port Blair Airport for your flight back home.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'What is the best time to visit the Andaman Islands?',
        answer: 'October to May offers pleasant sunshine, clear sea visibility for snorkeling and scuba diving, and calm catamaran sailing conditions.',
      },
      {
        question: 'Is a passport or visa required for Indian citizens visiting Andaman?',
        answer: 'No passport or visa is required for Indian citizens. Valid government photo ID (Aadhaar or Voter ID) is required for airport and ferry boarding.',
      },
    ],
    seoTitle: 'Andaman Short Stay Tour Package 5D4N | KrikoTrip',
    metaDescription: 'Book the Andaman Short Stay 5 Days / 4 Nights package with 3 nights Port Blair and 1 night Havelock. Radhanagar sunset, Cellular Jail, and snorkeling included.',
    ratingAvg: '4.85',
    reviewsCount: 124,
  },
  {
    slug: 'andaman-wonders',
    title: 'Andaman Wonders Tour Package (3 nts Port Blair + 2 nts Havelock)',
    subtitle: 'Comprehensive Island Escapes & Beaches',
    destinationSlug: 'andaman',
    locationLabel: 'Port Blair & Havelock Island, Andaman',
    country: 'India',
    days: 6,
    nights: 5,
    travelType: 'family',
    category: 'adventure',
    pricePaise: 2899900,
    originalPricePaise: 3400000,
    seatsAvailable: 10,
    isFeatured: true,
    featuredRank: 2,
    badgeLabel: 'Family Favorite',
    shortDescription: 'Book the perfect Andaman tour package with 3 nights stay in Port Blair and 2 nights stay in scenic Havelock beaches.',
    overview: 'A complete 6-day family and couple getaway combining the rich colonial history of Port Blair with the tranquil white sand lagoons of Havelock Island. Includes excursions to Kalapathar Beach, Radhanagar Beach, and private island hopping.',
    highlights: [
      '3 Nights Port Blair + 2 Nights Havelock Island in premium beach resorts',
      'Explore both Radhanagar Beach and turquoise Kalapathar Beach',
      'Heritage walking tour of British colonial ruins at Ross Island',
      'Private speedboat excursion to Elephant Beach with snorkeling kit',
      'Dedicated AC private car and personalized tour manager throughout',
    ],
    inclusions: [
      '5 Nights premium 4-star beach resort accommodation',
      'Daily buffet breakfast and chef-crafted multi-course dinner',
      'Makruzz luxury catamaran cruise transfers',
      'Private AC Innova Crysta for all island transfers',
      'Complimentary snorkeling kit and guide at Elephant Beach',
      'Ross Island boat tickets and national park permits',
    ],
    exclusions: [
      'Airfare to and from Port Blair',
      'Scuba diving, parasailing, and sea walk optional tickets',
      'Personal laundry, beverages, and hotel room service',
      'Travel medical insurance',
    ],
    hotelName: 'Welcomhotel by ITC, Port Blair & Barefoot Havelock',
    hotelStars: 5,
    hotelRoom: 'Premium Garden & Beachfront Cottages',
    hotelAmenities: ['Swimming Pool', 'Private Beach Access', 'Spa', 'Multi-Cuisine Dining', 'Free Wi-Fi'],
    tripFacts: {
      groupSize: 'Family friendly (2-14)',
      languages: 'English, Hindi, Bengali',
      bestSeason: 'Oct - May',
      startingPoint: 'Port Blair Airport (IXZ)',
      endingPoint: 'Port Blair Airport (IXZ)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['beach', 'luxury', 'honeymoon'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Port Blair & Corbyn\'s Cove Beach',
        description: 'Welcome at Port Blair Airport and transfer to hotel. Visit Corbyn\'s Cove coconut-fringed beach and attend the Cellular Jail Sound & Light Show.',
        transport: 'Private AC Innova',
        meals: 'Dinner Included',
        stay: 'Welcomhotel by ITC, Port Blair',
        activities: ['Corbyn\'s Cove', 'Cellular Jail Show'],
      },
      {
        dayNumber: 2,
        title: 'Catamaran to Havelock & Radhanagar Sunset',
        description: 'Morning high-speed catamaran cruise to Havelock Island. Relax at the resort before heading to Radhanagar Beach for an iconic sunset.',
        transport: 'Makruzz Catamaran',
        meals: 'Breakfast & Dinner',
        stay: 'Barefoot at Havelock Eco Resort',
        activities: ['Makruzz Cruise', 'Radhanagar Sunset'],
      },
      {
        dayNumber: 3,
        title: 'Elephant Beach Coral Reef & Water Adventures',
        description: 'Speedboat ride to Elephant Beach. Enjoy coral reef snorkeling, banana rides, or relaxation under shady tropical mangroves.',
        transport: 'Speedboat',
        meals: 'Breakfast & Dinner',
        stay: 'Barefoot at Havelock Eco Resort',
        activities: ['Elephant Beach', 'Coral Snorkeling'],
      },
      {
        dayNumber: 4,
        title: 'Kalapathar Beach & Return Ferry to Port Blair',
        description: 'Morning photo walk along the turquoise waters of Kalapathar Beach. Afternoon ferry back to Port Blair with sunset on the high seas.',
        transport: 'Makruzz Catamaran',
        meals: 'Breakfast & Dinner',
        stay: 'Welcomhotel by ITC, Port Blair',
        activities: ['Kalapathar Beach', 'Ferry Transfer'],
      },
      {
        dayNumber: 5,
        title: 'Ross Island Colonial Heritage & Chidiyatapu Sunset',
        description: 'Short boat ride to historic Ross Island with friendly deer and peacocks. Sunset at Chidiyatapu bird sanctuary.',
        transport: 'Boat & AC Vehicle',
        meals: 'Breakfast & Dinner',
        stay: 'Welcomhotel by ITC, Port Blair',
        activities: ['Ross Island Tour', 'Chidiyatapu Sunset'],
      },
      {
        dayNumber: 6,
        title: 'Farewell Port Blair & Departure Transfer',
        description: 'Leisurely breakfast followed by a timely transfer to Veer Savarkar Airport for your onward journey.',
        transport: 'Private AC Innova',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'Are watersports suitable for children and seniors?',
        answer: 'Yes, glass-bottom boat tours, shallow snorkeling with life jackets, and beach walks are completely safe and family-friendly.',
      },
    ],
    seoTitle: 'Andaman Wonders Tour Package 6D5N | KrikoTrip',
    metaDescription: '6 Days 5 Nights Andaman family and couple package with Port Blair and Havelock. Visit Ross Island, Kalapathar Beach, and Radhanagar.',
    ratingAvg: '4.91',
    reviewsCount: 198,
  },
  {
    slug: 'best-of-andaman',
    title: 'Best of Andaman Tour Package (3 nts Port Blair + 2 nts Havelock + 01 nt Neil Island)',
    subtitle: 'The Ultimate 3-Island Andaman Experience',
    destinationSlug: 'andaman',
    locationLabel: 'Port Blair, Havelock & Neil Island, Andaman',
    country: 'India',
    days: 7,
    nights: 6,
    travelType: 'honeymoon',
    category: 'luxury',
    pricePaise: 3850000,
    originalPricePaise: 4400000,
    seatsAvailable: 8,
    isFeatured: true,
    featuredRank: 3,
    badgeLabel: 'Luxury Island',
    shortDescription: 'Enjoy a relaxed 7-day trip with our comprehensive Andaman tour package including Neil Island and Elephant Beach.',
    overview: 'The definitive Andaman Island itinerary covering Port Blair, Havelock Island, and the rustic charm of Neil Island. Experience the Natural Bridge rock formation, Bharatpur beach corals, Laxmanpur sunset, and the finest luxury beach resorts.',
    highlights: [
      '3-Island Grand Tour: Port Blair, Havelock Island, and Neil Island',
      'Witness the Natural Coral Rock Bridge at Neil Island',
      'Radhanagar Beach sunset and Kalapathar turquoise waters',
      'Complimentary romantic candlelight dinner by the sea for couples',
      'All luxury catamaran inter-island tickets in Premium class',
    ],
    inclusions: [
      '6 Nights 5-star & boutique resort accommodation',
      'Daily buffet breakfast & chef-curated 4-course dinners',
      'Candlelight beach dinner for two with tropical mocktails',
      'All ferry and catamaran tickets in Makruzz / Nautika',
      'Private AC chauffeur-driven car for all ground transfers',
      'Snorkeling session at Elephant Beach with photo kit',
    ],
    exclusions: [
      'Flight tickets to/from Port Blair',
      'Personal expenses, room service, laundry',
      'Scuba diving certifications',
      '5% GST at booking',
    ],
    hotelName: 'Taj Exotica Resort & Spa & SeaShell Neil Island',
    hotelStars: 5,
    hotelRoom: 'Luxury Private Villa with Plunge Pool',
    hotelAmenities: ['Private Pool', 'Oceanfront Dining', 'Ayurveda Spa', 'Free Wi-Fi', 'Butler Service'],
    tripFacts: {
      groupSize: 'Private tour for 2-8',
      languages: 'English, Hindi',
      bestSeason: 'Oct - May',
      startingPoint: 'Port Blair Airport (IXZ)',
      endingPoint: 'Port Blair Airport (IXZ)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['honeymoon', 'luxury', 'beach'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Port Blair & Cellular Jail Memorial',
        description: 'VIP airport meet-and-greet followed by check-in at luxury resort. Afternoon visit to Cellular Jail and light-and-sound performance.',
        transport: 'Private Luxury Sedan',
        meals: 'Dinner Included',
        stay: 'Taj Exotica Resort, Havelock / SeaShell Port Blair',
        activities: ['Airport Meet & Greet', 'Cellular Jail Show'],
      },
      {
        dayNumber: 2,
        title: 'Catamaran to Havelock & Radhanagar Beach',
        description: 'Sail to Havelock Island on the morning Makruzz catamaran. Check into your private villa and unwind at Radhanagar Beach.',
        transport: 'Makruzz Premium Catamaran',
        meals: 'Breakfast & Dinner',
        stay: 'Taj Exotica Resort & Spa',
        activities: ['Catamaran Sailing', 'Radhanagar Beach Walk'],
      },
      {
        dayNumber: 3,
        title: 'Elephant Beach Coral Reef Exploration',
        description: 'Speedboat cruise to Elephant Beach. Snorkel in coral gardens and enjoy complimentary beach photography.',
        transport: 'Speedboat',
        meals: 'Breakfast & Romantic Candlelight Dinner',
        stay: 'Taj Exotica Resort & Spa',
        activities: ['Coral Snorkeling', 'Beach Candlelight Dinner'],
      },
      {
        dayNumber: 4,
        title: 'Sail to Neil Island & Laxmanpur Sunset',
        description: 'Board inter-island catamaran to tranquil Neil Island. Check into beach resort and marvel at sunset at Laxmanpur Beach.',
        transport: 'Makruzz Catamaran',
        meals: 'Breakfast & Dinner',
        stay: 'SeaShell Resort, Neil Island',
        activities: ['Neil Island Ferry', 'Laxmanpur Sunset'],
      },
      {
        dayNumber: 5,
        title: 'Natural Bridge & Return Ferry to Port Blair',
        description: 'Explore the live coral Natural Bridge formation at low tide. Visit Bharatpur Beach before returning to Port Blair.',
        transport: 'Island Cab & Return Ferry',
        meals: 'Breakfast & Dinner',
        stay: 'Welcomhotel by ITC, Port Blair',
        activities: ['Natural Bridge', 'Bharatpur Beach'],
      },
      {
        dayNumber: 6,
        title: 'Ross Island Heritage & Chidiyatapu Birds',
        description: 'Explore the ruins of British administrative headquarters on Ross Island. Afternoon drive to Chidiyatapu sunset point.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Welcomhotel by ITC, Port Blair',
        activities: ['Ross Island', 'Chidiyatapu Sunset Point'],
      },
      {
        dayNumber: 7,
        title: 'Departure from Port Blair',
        description: 'Enjoy a gourmet breakfast before private transfer to Port Blair Airport.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'What is special about Neil Island compared to Havelock?',
        answer: 'Neil Island is significantly quieter and more rural, known for the living rock Natural Bridge, shallow warm coral lagoons, and organic island agriculture.',
      },
    ],
    seoTitle: 'Best of Andaman 7D6N 3-Island Tour Package | KrikoTrip',
    metaDescription: 'Luxury 7 Days / 6 Nights 3-island Andaman tour package covering Port Blair, Havelock, and Neil Island with private catamaran and candlelight dinner.',
    ratingAvg: '4.95',
    reviewsCount: 230,
  },
  {
    slug: 'kashmir-valley-paradise',
    title: 'Kashmir Valley & Gulmarg Snow (3 nts Srinagar + 2 nts Gulmarg + 1 nt Pahalgam)',
    subtitle: 'Paradise on Earth: Dal Lake, Snow Gondola & Betaab Valley',
    destinationSlug: 'kashmir',
    locationLabel: 'Srinagar, Gulmarg & Pahalgam, Kashmir',
    country: 'India',
    days: 6,
    nights: 5,
    travelType: 'honeymoon',
    category: 'luxury',
    pricePaise: 3250000,
    originalPricePaise: 3900000,
    seatsAvailable: 8,
    isFeatured: true,
    featuredRank: 4,
    badgeLabel: 'Couple Special',
    shortDescription: 'Experience the crown jewel of India with luxury shikara rides on Dal Lake, snow gondola in Gulmarg, and lush pine valleys of Pahalgam.',
    overview: 'Immerse yourself in the jewel of the Himalayas. Experience serene Dal Lake morning floating markets, iconic cedar wood carved houseboats, world-class Gulmarg snow slopes via the high-altitude cable car, and pristine alpine meadows in Pahalgam.',
    highlights: [
      'Overnight stay in a royal handcrafted cedar Shikara Houseboat on Dal Lake',
      'Phase-1 & Phase-2 Gulmarg Gondola ride reaching 13,780 ft snow peaks',
      'Pahalgam Valley of Shepherds, Lidder River, and Betaab Valley exploration',
      'Mughal gardens of Nishat Bagh, Shalimar, and seasonal Tulip sanctuary',
      'Complimentary 1-hour sunset Shikara ride with authentic Kashmiri Kehwa',
    ],
    inclusions: [
      '5 Nights premium 4-star boutique hotel & heritage houseboat stay',
      'Daily lavish buffet breakfast & chef-curated Kashmiri Wazwan dinners',
      'Private Innova Crysta for all airport transfers & scenic mountain drives',
      '1-hour sunset Shikara ride on Dal Lake with warm Kehwa',
      'All toll taxes, parking fees, driver allowances & inner-line permits',
    ],
    exclusions: [
      'Flight tickets to Srinagar',
      'Gondola Phase-2 tickets and pony rentals',
      'Personal expenses, shopping, tips',
      'Travel medical insurance',
    ],
    hotelName: 'Crown Heritage Houseboat & The Vintage Gulmarg',
    hotelStars: 5,
    hotelRoom: 'Royal Cedar Suite & Valley View Deluxe Room',
    hotelAmenities: ['Heated Rooms', 'Traditional Kashmiri Wazwan', 'Wi-Fi', '24/7 Hot Water', 'Mountain Views'],
    tripFacts: {
      groupSize: '2-10 travelers',
      languages: 'English, Hindi, Kashmiri',
      bestSeason: 'Year-round (Snow: Dec-Feb, Blooms: Apr-Oct)',
      startingPoint: 'Srinagar International Airport (SXR)',
      endingPoint: 'Srinagar International Airport (SXR)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1527668752968-14dc70a27c95?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['hills', 'honeymoon', 'luxury'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Srinagar & Dal Lake Sunset Shikara',
        description: 'Warm welcome by our private chauffeur at Srinagar International Airport. Transfer to your luxury houseboat on Dal Lake, followed by a tranquil evening Shikara cruise.',
        transport: 'Private Luxury Sedan / SUV',
        meals: 'Traditional Kashmiri Kehwa & Dinner Included',
        stay: 'Crown Heritage Houseboat, Dal Lake',
        activities: ['Airport Pick-up', 'Houseboat check-in', 'Sunset Shikara Cruise'],
      },
      {
        dayNumber: 2,
        title: 'Srinagar to Gulmarg: Meadow of Flowers & Gondola',
        description: 'Morning scenic drive through pine-covered slopes to Gulmarg. Board the famous Gondola cable car ascending toward Kongdoori and Apharwat Peak.',
        transport: 'Private 4x4 Tourist Vehicle',
        meals: 'Breakfast & Dinner',
        stay: 'The Vintage Gulmarg Hotel',
        activities: ['Gulmarg Gondola Ride', 'Snow Activities', 'Golf Course Walk'],
      },
      {
        dayNumber: 3,
        title: 'Gulmarg to Pahalgam: Valley of Shepherds & Lidder River',
        description: 'Descend through saffron fields of Pampore towards Pahalgam. Walk alongside the turquoise Lidder river and explore the tranquil pine woodlands.',
        transport: 'Private Vehicle',
        meals: 'Breakfast & Dinner',
        stay: 'Pine Spring Resort, Pahalgam',
        activities: ['Lidder River visit', 'Saffron shopping', 'Betaab Valley excursion'],
      },
      {
        dayNumber: 4,
        title: 'Aru Valley & Betaab Valley Exploration',
        description: 'Visit Aru Valley and Betaab Valley surrounded by snow peaks and pine forests. In the late afternoon, return to Srinagar.',
        transport: 'Private 4x4 / SUV',
        meals: 'Breakfast & Dinner',
        stay: 'The Lalit Grand Palace, Srinagar',
        activities: ['Betaab Valley', 'Aru Valley Sightseeing'],
      },
      {
        dayNumber: 5,
        title: 'Mughal Gardens of Srinagar & Old City Heritage',
        description: 'Explore the Persian terraced gardens of Nishat Bagh, Shalimar Bagh, and Chashme Shahi overlooking Dal Lake. Enjoy local pashmina and walnut wood shopping.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'The Lalit Grand Palace, Srinagar',
        activities: ['Mughal Gardens', 'Old City Heritage Walk'],
      },
      {
        dayNumber: 6,
        title: 'Farewell Kashmir & Airport Departure',
        description: 'After breakfast, transfer to Srinagar International Airport for your flight back home.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'What is the best time to see snow in Gulmarg?',
        answer: 'December to February offers heavy snow, skiing, and winter wonderland landscapes across Gulmarg.',
      },
    ],
    seoTitle: 'Kashmir Valley & Gulmarg Snow Package 6D5N | KrikoTrip',
    metaDescription: 'Book 6 Days / 5 Nights Kashmir package including Dal Lake luxury houseboat, Gulmarg Gondola, and Pahalgam Betaab Valley.',
    ratingAvg: '4.96',
    reviewsCount: 215,
  },
  {
    slug: 'kerala-backwaters-munnar',
    title: 'Kerala Backwaters & Tea Hills (2 nts Munnar + 1 nt Thekkady + 2 nts Alleppey Houseboat)',
    subtitle: 'God\'s Own Country: Tea Plantations, Wildlife & Houseboats',
    destinationSlug: 'kerala',
    locationLabel: 'Munnar, Thekkady & Alleppey, Kerala',
    country: 'India',
    days: 6,
    nights: 5,
    travelType: 'family',
    category: 'cultural',
    pricePaise: 2699900,
    originalPricePaise: 3200000,
    seatsAvailable: 12,
    isFeatured: true,
    featuredRank: 5,
    badgeLabel: 'Most Popular',
    shortDescription: 'Explore God\'s Own Country with mist-clad tea plantations in Munnar, spice gardens in Thekkady, and private luxury houseboat cruises in Alleppey.',
    overview: 'Experience the magic of Kerala from misty hill stations to serene tropical canals. Breathe fresh mountain air in Munnar\'s sprawling tea estates, spot wild elephants in Periyar Tiger Reserve, and drift through coconut-fringed backwaters aboard an authentic private Kettuvallam houseboat.',
    highlights: [
      'Private luxury houseboat cruise through the Alleppey & Kumarakom backwaters',
      'Panoramic tea plantation photo walk at Lockhart Gap and Tea Museum',
      'Guided spice plantation tour and Periyar Lake wildlife boat safari in Thekkady',
      'Witness authentic Kathakali classical dance and Kalaripayattu martial arts show',
      'All transfers in private AC vehicle from Kochi Airport to Kochi Airport',
    ],
    inclusions: [
      '5 Nights accommodation (including 1 night on private luxury AC houseboat)',
      'All meals on houseboat (Breakfast, traditional Kerala Lunch, Snacks, Dinner)',
      'Daily buffet breakfast at all hill resorts',
      'Private AC chauffeur-driven Innova for entire route',
      'Entry tickets to spice plantations, tea museum, and cultural performances',
    ],
    exclusions: [
      'Flight or train tickets to Cochin (COK)',
      'Periyar tiger trail optional trekking permits',
      'Ayurvedic massage treatments (available at resort)',
      'Personal expenses, room service, laundry',
    ],
    hotelName: 'Blanket Hotel & Spa Munnar & Lakes & Lagoons Houseboat',
    hotelStars: 5,
    hotelRoom: 'Valley View Cottage & Deluxe Private Houseboat',
    hotelAmenities: ['Houseboat Chef', 'Spa', 'Tea Garden Views', 'Free Wi-Fi', 'Swimming Pool'],
    tripFacts: {
      groupSize: 'Family friendly (2-14)',
      languages: 'English, Hindi, Malayalam',
      bestSeason: 'Sep - Mar',
      startingPoint: 'Cochin International Airport (COK)',
      endingPoint: 'Cochin International Airport (COK)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1593693397690-362cb9666fc2?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['hills', 'cruise', 'cultural'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Cochin to Munnar: Waterfalls & Tea Estates Drive',
        description: 'Meet at Cochin Airport and enjoy the picturesque drive to Munnar. Stop at Cheeyappara and Valara waterfalls amidst verdant tea estates.',
        transport: 'Private AC Innova',
        meals: 'Dinner Included',
        stay: 'Blanket Hotel & Spa, Munnar',
        activities: ['Airport Pick-up', 'Cheeyappara Waterfalls'],
      },
      {
        dayNumber: 2,
        title: 'Munnar Tea Gardens & Eravikulam National Park',
        description: 'Visit Eravikulam National Park to spot the endangered Nilgiri Tahr. Explore Mattupetty Dam, Echo Point, and the Tata Tea Museum.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Blanket Hotel & Spa, Munnar',
        activities: ['Eravikulam National Park', 'Tea Museum'],
      },
      {
        dayNumber: 3,
        title: 'Munnar to Thekkady: Spice Gardens & Periyar',
        description: 'Drive to Thekkady through rolling hills. Walk through aromatic cardamom and pepper plantations. Enjoy an evening Kalaripayattu martial arts show.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Elephant Court Resort, Thekkady',
        activities: ['Spice Plantation Tour', 'Kalaripayattu Show'],
      },
      {
        dayNumber: 4,
        title: 'Thekkady to Alleppey: Board Luxury Houseboat',
        description: 'Drive down to Alleppey and board your traditional handcrafted houseboat. Cruise through scenic paddy fields, narrow palm-lined canals, and village waterways.',
        transport: 'Private AC Innova & Private Houseboat',
        meals: 'Breakfast, Traditional Lunch, Evening Snacks & Dinner',
        stay: 'Lakes & Lagoons Private Houseboat',
        activities: ['Backwater Cruising', 'Village Life Viewing'],
      },
      {
        dayNumber: 5,
        title: 'Alleppey to Marari Beach Resort',
        description: 'Disembark after morning cruise and transfer to tranquil Marari Beach resort. Relax on unspoiled golden sands under coconut palms.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Marari Beach Resort',
        activities: ['Marari Beach Walk', 'Ayurvedic Spa'],
      },
      {
        dayNumber: 6,
        title: 'Transfer to Cochin Airport for Departure',
        description: 'After breakfast, transfer to Cochin Airport for your return flight, carrying unforgettable memories of Kerala.',
        transport: 'Private AC Innova',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'Are Kerala houseboats air-conditioned?',
        answer: 'Yes, our premium houseboats have fully air-conditioned bedrooms with attached modern bathrooms and private viewing decks.',
      },
    ],
    seoTitle: 'Kerala Backwaters & Munnar Tea Hills 6D5N | KrikoTrip',
    metaDescription: 'Explore Kerala with Munnar tea plantations, Thekkady spice gardens, and an authentic Alleppey luxury backwater houseboat cruise.',
    ratingAvg: '4.92',
    reviewsCount: 310,
  },
  {
    slug: 'rajasthan-royal-heritage',
    title: 'Royal Rajasthan Heritage & Palaces (2 nts Jaipur + 2 nts Jodhpur + 2 nts Udaipur)',
    subtitle: 'Forts, Palaces & Royal Heritage Across the Desert State',
    destinationSlug: 'rajasthan',
    locationLabel: 'Jaipur, Jodhpur & Udaipur, Rajasthan',
    country: 'India',
    days: 7,
    nights: 6,
    travelType: 'family',
    category: 'cultural',
    pricePaise: 3499900,
    originalPricePaise: 4200000,
    seatsAvailable: 14,
    isFeatured: true,
    featuredRank: 6,
    badgeLabel: 'Heritage Classic',
    shortDescription: 'Discover the grand royal forts of Jaipur, the blue alleys of Jodhpur Mehrangarh, and romantic boat rides on Lake Pichola in Udaipur.',
    overview: 'Experience the royal grandeur of Rajasthan. Explore Amber Fort by jeep, admire the pink facades of Jaipur\'s Hawa Mahal, gaze upon the mighty Mehrangarh Fort towering above the blue city of Jodhpur, and conclude with a sunset boat ride on Lake Pichola in romantic Udaipur.',
    highlights: [
      'Golden Triangle extension: Jaipur, Blue City Jodhpur & City of Lakes Udaipur',
      'Jeep ride ascent to the ramparts of majestic Amber Fort in Jaipur',
      'Exclusive guided tour of Mehrangarh Fort & Jaswant Thada in Jodhpur',
      'Sunset boat ride on Lake Pichola with views of Lake Palace and Jag Mandir',
      'Overnight stays in authentic heritage Havelis and royal palace hotels',
    ],
    inclusions: [
      '6 Nights heritage hotel & palace accommodation',
      'Daily royal buffet breakfast & multi-cuisine dinners',
      'Private AC Innova Crysta for all interstate and local sightseeing',
      'Private boat cruise on Lake Pichola in Udaipur',
      'Monument entrance permits and certified regional history guides',
    ],
    exclusions: [
      'Domestic flights to Jaipur / from Udaipur',
      'Camera and video fees at historical forts',
      'Personal shopping, textiles, tips',
      '5% GST at booking',
    ],
    hotelName: 'Alsisar Haveli Jaipur & Fateh Garh Udaipur',
    hotelStars: 5,
    hotelRoom: 'Heritage Royal Suite',
    hotelAmenities: ['Swimming Pool', 'Heritage Courtyard', 'Folk Music Evenings', 'Spa', 'Free Wi-Fi'],
    tripFacts: {
      groupSize: '2-16 travelers',
      languages: 'English, Hindi, Rajasthani',
      bestSeason: 'Oct - Mar',
      startingPoint: 'Jaipur International Airport (JAI)',
      endingPoint: 'Udaipur Airport (UDR)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1599661046289-e31897846e41?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1477587458883-47145ed94245?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1580674684081-7617fbf3d745?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['heritage', 'luxury', 'cultural'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Pink City Jaipur & City Palace',
        description: 'Meet our chauffeur at Jaipur Airport and check into your heritage haveli. Visit the magnificent City Palace and the iconic Hawa Mahal.',
        transport: 'Private AC Innova',
        meals: 'Dinner Included',
        stay: 'Alsisar Haveli, Jaipur',
        activities: ['City Palace Tour', 'Hawa Mahal Photo Stop'],
      },
      {
        dayNumber: 2,
        title: 'Amber Fort Jeep Ascent & Nahargarh Sunset',
        description: 'Ascend Amber Fort by private open jeep. Explore Sheesh Mahal (hall of mirrors) and watch sunset from Nahargarh Fort overlooking Jaipur.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Alsisar Haveli, Jaipur',
        activities: ['Amber Fort Jeep Tour', 'Nahargarh Sunset'],
      },
      {
        dayNumber: 3,
        title: 'Jaipur to Jodhpur: The Blue City',
        description: 'Drive across the desert highway to Jodhpur. Check into your heritage hotel near the clock tower and enjoy the illuminated evening views of Mehrangarh.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Ajit Bhawan Palace, Jodhpur',
        activities: ['Scenic Drive', 'Clock Tower & Spice Market'],
      },
      {
        dayNumber: 4,
        title: 'Mehrangarh Fort & Jaswant Thada Memorial',
        description: 'Visit the formidable Mehrangarh Fort, one of India\'s largest forts. Marvel at the marble cenotaph of Jaswant Thada and blue city vistas.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Ajit Bhawan Palace, Jodhpur',
        activities: ['Mehrangarh Fort Tour', 'Jaswant Thada'],
      },
      {
        dayNumber: 5,
        title: 'Jodhpur to Udaipur via Ranakpur Jain Temples',
        description: 'Drive to Udaipur through the Aravalli hills, visiting the famous 1444-pillar marble Ranakpur Jain Temple on the way. Check into palace hotel in Udaipur.',
        transport: 'Private AC Innova',
        meals: 'Breakfast & Dinner',
        stay: 'Fateh Garh Palace, Udaipur',
        activities: ['Ranakpur Temple', 'Aravalli Scenic Drive'],
      },
      {
        dayNumber: 6,
        title: 'Udaipur City Palace & Lake Pichola Boat Cruise',
        description: 'Explore the grand City Palace complex overlooking Lake Pichola. In the late afternoon, embark on an exclusive sunset boat cruise.',
        transport: 'Private AC Innova & Private Boat',
        meals: 'Breakfast & Dinner',
        stay: 'Fateh Garh Palace, Udaipur',
        activities: ['City Palace Tour', 'Lake Pichola Boat Cruise'],
      },
      {
        dayNumber: 7,
        title: 'Farewell Udaipur & Airport Drop-off',
        description: 'After breakfast, transfer to Maharana Pratap Airport in Udaipur for your departure.',
        transport: 'Private AC Innova',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'Are meals pure vegetarian or multi-cuisine?',
        answer: 'Our royal partner hotels serve both authentic Rajasthani vegetarian delicacies and multi-cuisine royal non-vegetarian preparations.',
      },
    ],
    seoTitle: 'Royal Rajasthan Heritage 7D6N Tour Package | KrikoTrip',
    metaDescription: 'Experience Rajasthan\'s royal forts and palaces in Jaipur, Jodhpur, and Udaipur with private transport and heritage haveli stays.',
    ratingAvg: '4.84',
    reviewsCount: 184,
  },
  {
    slug: 'goa-beach-bliss',
    title: 'Goa Beach Bliss & Coastal Cruise (3 nts North Goa + 2 nts South Goa Resort)',
    subtitle: 'Golden Sands, Portuguese Heritage & Luxury Coastal Living',
    destinationSlug: 'goa',
    locationLabel: 'North & South Goa, India',
    country: 'India',
    days: 5,
    nights: 4,
    travelType: 'leisure',
    category: 'luxury',
    pricePaise: 2150000,
    originalPricePaise: 2600000,
    seatsAvailable: 16,
    isFeatured: true,
    featuredRank: 7,
    badgeLabel: 'Coastal Special',
    shortDescription: 'Golden sands, sunset catamaran cruises, Portuguese colonial churches, and luxury beachfront resort living in North and South Goa.',
    overview: 'The quintessential tropical getaway to India\'s sunshine state. Discover the lively beach shacks, historic Fort Aguada, and vibrant markets of North Goa, followed by pure relaxation at a luxury beachfront resort along the serene shores of South Goa.',
    highlights: [
      'Split stay: 2 Nights vibrant North Goa + 2 Nights peaceful South Goa luxury resort',
      'Sunset cruise on Mandovi River with live Goan music and folk performances',
      'Visit UNESCO World Heritage Basilica of Bom Jesus and Old Goa churches',
      'Explore historic Fort Aguada overlooking the Arabian Sea',
      'All airport transfers and private coastal tours in AC sedan',
    ],
    inclusions: [
      '4 Nights 5-star & boutique beachfront resort accommodation',
      'Daily buffet breakfast with tropical fruit platters',
      'Sunset Mandovi river cruise tickets with live Goan entertainment',
      'Private AC vehicle for all transfers and guided sightseeing',
      'All toll taxes, parking, and driver allowances',
    ],
    exclusions: [
      'Flight or train tickets to Goa (GOI/GOX)',
      'Water sports charges at beaches (Jet Ski, Parasailing, Scuba)',
      'Alcoholic beverages and personal club entry fees',
      'Travel insurance',
    ],
    hotelName: 'Taj Fort Aguada & Caravela Beach Resort',
    hotelStars: 5,
    hotelRoom: 'Sea View Balcony Cottage',
    hotelAmenities: ['Direct Beach Access', 'Infinity Pool', 'Seafood Grill', 'Spa', 'Free Wi-Fi'],
    tripFacts: {
      groupSize: '2-16 travelers',
      languages: 'English, Hindi, Konkani',
      bestSeason: 'Oct - May',
      startingPoint: 'Dabolim / Mopa Airport, Goa',
      endingPoint: 'Dabolim / Mopa Airport, Goa',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1512343879784-a960bf40e7f2?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1518684079-3c830dcef090?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['beach', 'luxury', 'cruise'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in North Goa & Fort Aguada Sunset',
        description: 'Meet our chauffeur at Goa Airport and transfer to your beachfront resort. In the late afternoon, visit 17th-century Portuguese Fort Aguada.',
        transport: 'Private AC Sedan',
        meals: 'Welcome Drink & Dinner',
        stay: 'Taj Fort Aguada Resort, North Goa',
        activities: ['Airport Pick-up', 'Fort Aguada Visit'],
      },
      {
        dayNumber: 2,
        title: 'North Goa Beaches & Mandovi Sunset Cruise',
        description: 'Explore Anjuna, Vagator, and Calangute beaches. In the evening, enjoy a sunset cruise on the Mandovi River with live Goan music and dance.',
        transport: 'Private AC Sedan & River Cruise',
        meals: 'Breakfast & Dinner',
        stay: 'Taj Fort Aguada Resort, North Goa',
        activities: ['Beach Hopping', 'Mandovi Sunset Cruise'],
      },
      {
        dayNumber: 3,
        title: 'Old Goa Heritage Churches & South Goa Transfer',
        description: 'Visit the UNESCO World Heritage Basilica of Bom Jesus and Se Cathedral in Old Goa. Drive to the tranquil white sands of South Goa.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'Caravela Beach Resort, South Goa',
        activities: ['Old Goa Churches', 'South Goa Transfer'],
      },
      {
        dayNumber: 4,
        title: 'Leisure Day at South Goa Beach Resort & Spa',
        description: 'A relaxed day to unwind on private Varca beach, indulge in an Ayurvedic spa therapy, or sample fresh grilled Arabian Sea lobster.',
        transport: 'At Leisure',
        meals: 'Breakfast & Seafood Dinner',
        stay: 'Caravela Beach Resort, South Goa',
        activities: ['Beach Relaxation', 'Resort Spa'],
      },
      {
        dayNumber: 5,
        title: 'Farewell Goa & Airport Departure Transfer',
        description: 'Enjoy a leisurely breakfast by the pool before private transfer to the airport for your flight back home.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'Which airport in Goa is closest to the hotels?',
        answer: 'Our transfers accommodate both Goa Dabolim International Airport (GOI) and Manohar International Airport at Mopa (GOX).',
      },
    ],
    seoTitle: 'Goa Beach Bliss & Coastal Cruise 5D4N | KrikoTrip',
    metaDescription: 'Book 5 Days / 4 Nights Goa tour package with 5-star beachfront resorts, Mandovi river cruise, Fort Aguada, and Old Goa churches.',
    ratingAvg: '4.82',
    reviewsCount: 275,
  },
  {
    slug: 'himachal-manali-shimla',
    title: 'Himachal Mountain Splendor (2 nts Shimla + 3 nts Manali + Solang Valley)',
    subtitle: 'Pine Forests, Snow Valleys & Colonial Hills',
    destinationSlug: 'himachal',
    locationLabel: 'Shimla, Manali & Solang Valley, Himachal',
    country: 'India',
    days: 6,
    nights: 5,
    travelType: 'adventure',
    category: 'adventure',
    pricePaise: 2450000,
    originalPricePaise: 2950000,
    seatsAvailable: 10,
    isFeatured: false,
    featuredRank: null,
    badgeLabel: 'Mountain Adventure',
    shortDescription: 'Drive through alpine pine forests, explore colonial Shimla Mall Road, snow adventures in Solang Valley, and riverside stays in Manali.',
    overview: 'Discover the scenic grandeur of the Western Himalayas. Walk along the historic colonial Ridge in Shimla, drive across high mountain passes, enjoy thrilling adventure activities in Solang Valley, and relax alongside the gushing Beas River in Manali.',
    highlights: [
      'Dual mountain valley tour: Colonial Shimla & alpine resort Manali',
      'Excursion to Solang Valley for paragliding, zorbing, and snow activities',
      'Visit Hadimba Devi Temple, Vashisht Hot Springs, and Old Manali cafes',
      'Stroll along the historic colonial Mall Road and Ridge in Shimla',
      'Private climate-controlled vehicle throughout the mountain route',
    ],
    inclusions: [
      '5 Nights premium 4-star mountain view resort stay',
      'Daily buffet breakfast and chef-crafted dinner',
      'Private AC sedan for all transfers and sightseeing',
      'Excursion to Solang Valley and Kufri',
      'All toll taxes, mountain permits, and driver charges',
    ],
    exclusions: [
      'Rohtang Pass NGT permit and special 4x4 vehicle fees',
      'Adventure activity tickets (Paragliding, Skiing, River Rafting)',
      'Personal expenses and heaters in basic room categories',
      'Travel insurance',
    ],
    hotelName: 'The Himalayan Resort & Spa & Clarkes Hotel Shimla',
    hotelStars: 4,
    hotelRoom: 'Valley View Deluxe Room',
    hotelAmenities: ['Mountain Views', 'Heated Rooms', 'Restaurant', 'Free Wi-Fi', 'Garden'],
    tripFacts: {
      groupSize: '2-12 travelers',
      languages: 'English, Hindi',
      bestSeason: 'Mar - Jun & Oct - Feb',
      startingPoint: 'Chandigarh / Delhi Airport',
      endingPoint: 'Chandigarh / Delhi Airport',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1626621341517-bbf3d9990a23?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1527668752968-14dc70a27c95?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1516483638261-f4dbaf036963?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1530122037265-a5f1f91d3b99?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['hills', 'adventure'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Chandigarh / Delhi to Shimla: Queen of Hills',
        description: 'Meet our chauffeur and drive through the Shivalik pine hills to Shimla. Check into your heritage hotel and take an evening walk on the Ridge.',
        transport: 'Private AC Sedan',
        meals: 'Dinner Included',
        stay: 'Clarkes Hotel, Shimla',
        activities: ['Scenic Hill Drive', 'Shimla Ridge Walk'],
      },
      {
        dayNumber: 2,
        title: 'Kufri Snow Point & Shimla Heritage Sightseeing',
        description: 'Excursion to Kufri pine park and Himalayan Nature Park. In the afternoon, visit the neo-gothic Christ Church and colonial Mall Road.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'Clarkes Hotel, Shimla',
        activities: ['Kufri Excursion', 'Christ Church Visit'],
      },
      {
        dayNumber: 3,
        title: 'Shimla to Manali: Beas River Valley Drive',
        description: 'Drive along the picturesque Beas River valley via Mandi and Kullu. Stop for Kullu shawl shopping and river rafting before arriving in Manali.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'The Himalayan Resort & Spa, Manali',
        activities: ['Kullu Valley', 'Beas River Drive'],
      },
      {
        dayNumber: 4,
        title: 'Solang Valley Adventure Sports & Atal Tunnel',
        description: 'Full-day excursion to Solang Valley for paragliding, zorbing, and cable car. Drive through the historic engineering marvel Atal Tunnel.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'The Himalayan Resort & Spa, Manali',
        activities: ['Solang Adventure', 'Atal Tunnel Drive'],
      },
      {
        dayNumber: 5,
        title: 'Hadimba Temple & Old Manali Cafe Crawl',
        description: 'Visit the 16th-century cedar wood Hadimba Temple and Vashisht hot water sulphur springs. Spend the afternoon in bohemian Old Manali cafes.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast & Dinner',
        stay: 'The Himalayan Resort & Spa, Manali',
        activities: ['Hadimba Temple', 'Old Manali Cafes'],
      },
      {
        dayNumber: 6,
        title: 'Departure Drive to Chandigarh / Delhi',
        description: 'Enjoy a leisurely breakfast with mountain views before the return drive to Chandigarh or Delhi for your onward flight.',
        transport: 'Private AC Sedan',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Return Transfer'],
      },
    ],
    faqs: [
      {
        question: 'Can this package include Rohtang Pass?',
        answer: 'Yes, Rohtang Pass permits and local 4x4 taxi arrangements can be booked as an add-on subject to NGT green clearances and seasonal opening.',
      },
    ],
    seoTitle: 'Himachal Mountain Splendor Shimla & Manali 6D5N | KrikoTrip',
    metaDescription: '6 Days 5 Nights Himachal tour package covering Shimla Ridge, Kufri, Manali Solang Valley, and Atal Tunnel with private AC car.',
    ratingAvg: '4.80',
    reviewsCount: 198,
  },
  {
    slug: 'leh-ladakh-adventure',
    title: 'Leh Ladakh High Mountain Safari (3 nts Leh + 2 nts Nubra Valley + 1 nt Pangong Tso)',
    subtitle: 'High Passes, Sand Dunes & Turquoise Alpine Lakes',
    destinationSlug: 'ladakh',
    locationLabel: 'Leh, Nubra Valley & Pangong Tso, Ladakh',
    country: 'India',
    days: 7,
    nights: 6,
    travelType: 'adventure',
    category: 'adventure',
    pricePaise: 3899900,
    originalPricePaise: 4500000,
    seatsAvailable: 8,
    isFeatured: false,
    featuredRank: null,
    badgeLabel: 'Epic Expedition',
    shortDescription: 'Cross the highest motorable passes at Khardung La, ride double-humped camels in Hunder sand dunes, and camp under the Milky Way at Pangong Tso.',
    overview: 'An epic adventure across the roof of the world. Cross Khardung La at 17,582 ft, ride double-humped Bactrian camels in the high-altitude sand dunes of Hunder in Nubra Valley, visit ancient Tibetan monasteries, and sleep in luxury swiss tents along the color-shifting turquoise waters of Pangong Tso.',
    highlights: [
      'Cross Khardung La (17,582 ft) & Chang La (17,590 ft) high mountain passes',
      'Overnight glamping in luxury swiss tents right on the shore of Pangong Tso',
      'Double-humped Bactrian camel safari in the cold desert sand dunes of Hunder',
      'Visit iconic Buddhist monasteries: Thiksey, Diskit & Shey Palace',
      'Oxygen cylinder and emergency medical kit equipped 4x4 tourist vehicle',
    ],
    inclusions: [
      '6 Nights accommodation (including 1 night Pangong luxury swiss camp)',
      'Daily buffet breakfast and chef-crafted hot dinner',
      'Dedicated 4x4 SUV (Innova / Scorpio) for all high mountain routes',
      'Ladakh Inner Line Wildlife Permits & environmental fees',
      'Onboard oxygen cylinder and 24/7 on-call mountain medical coordinator',
    ],
    exclusions: [
      'Airfare to and from Leh Kushok Bakula Airport (IXL)',
      'Camel ride fees at Hunder and river rafting charges at Sangam',
      'Personal thermals, medications, tips',
      'Travel medical insurance',
    ],
    hotelName: 'The Grand Dragon Ladakh & Pangong Glamping Tents',
    hotelStars: 5,
    hotelRoom: 'Centrally Heated Deluxe Room & Luxury Swiss Camp',
    hotelAmenities: ['Oxygen Support', 'Central Heating', 'High-Altitude Dining', 'Free Wi-Fi', 'Mountain Views'],
    tripFacts: {
      groupSize: '2-10 travelers',
      languages: 'English, Hindi, Ladakhi',
      bestSeason: 'May - Sep',
      startingPoint: 'Leh Kushok Bakula Airport (IXL)',
      endingPoint: 'Leh Kushok Bakula Airport (IXL)',
    },
    coverImageUrl: 'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
    galleryImageUrls: [
      'https://images.unsplash.com/photo-1506929562872-bb421503ef21?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1544644181-1484b3fdfc62?auto=format&fit=crop&w=1200&q=80',
      'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1200&q=80',
    ],
    themeSlugs: ['adventure', 'hills', 'cultural'],
    itinerary: [
      {
        dayNumber: 1,
        title: 'Arrival in Leh & Full Day Acclimatization',
        description: 'Arrive at Leh Airport (11,500 ft). Transfer to hotel for mandatory complete rest and acclimatization to the thin high-altitude air.',
        transport: 'Private 4x4 SUV',
        meals: 'Warm Garlic Soup & Dinner',
        stay: 'The Grand Dragon Ladakh, Leh',
        activities: ['Airport Pick-up', 'Acclimatization Rest'],
      },
      {
        dayNumber: 2,
        title: 'Sham Valley: Sangam, Magnetic Hill & Hall of Fame',
        description: 'Visit the scenic Sangam confluence of Indus and Zanskar rivers. Test gravity at Magnetic Hill, visit Gurudwara Pathar Sahib and the Army Hall of Fame.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast & Dinner',
        stay: 'The Grand Dragon Ladakh, Leh',
        activities: ['Sangam Confluence', 'Magnetic Hill', 'Hall of Fame'],
      },
      {
        dayNumber: 3,
        title: 'Leh to Nubra Valley via Khardung La Pass',
        description: 'Cross the world\'s highest motorable pass Khardung La at 17,582 ft. Descend into Nubra Valley and ride double-humped camels in Hunder sand dunes.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast & Dinner',
        stay: 'Mystic Meadows Resort, Nubra',
        activities: ['Khardung La Pass', 'Hunder Camel Safari', 'Diskit Monastery'],
      },
      {
        dayNumber: 4,
        title: 'Turtuk Village Excursion: Indo-Pak Border Culture',
        description: 'Excursion to picturesque Turtuk, one of the northernmost villages of India known for sweet apricots and unique Balti Muslim culture.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast & Dinner',
        stay: 'Mystic Meadows Resort, Nubra',
        activities: ['Turtuk Heritage Walk', 'Apricot Orchards'],
      },
      {
        dayNumber: 5,
        title: 'Nubra Valley to Pangong Tso via Shyok River',
        description: 'Drive along the rugged Shyok River gorge directly to turquoise Pangong Tso (14,270 ft). Check into luxury tents and marvel at color-shifting waters.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast & Hot Camp Dinner',
        stay: 'Pangong Glamping Luxury Camps',
        activities: ['Shyok River Route', 'Pangong Tso Sunset & Stargazing'],
      },
      {
        dayNumber: 6,
        title: 'Pangong Sunrise to Leh via Chang La Pass',
        description: 'Witness an ethereal sunrise over Pangong lake. Return to Leh crossing Chang La pass at 17,590 ft, stopping at Thiksey Monastery on the way.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast & Dinner',
        stay: 'The Grand Dragon Ladakh, Leh',
        activities: ['Pangong Sunrise', 'Chang La Pass', 'Thiksey Monastery'],
      },
      {
        dayNumber: 7,
        title: 'Farewell Ladakh & Airport Departure Transfer',
        description: 'Early morning transfer to Leh Airport for your return flight with spectacular Himalayan aerial views.',
        transport: 'Private 4x4 SUV',
        meals: 'Breakfast Included',
        stay: 'Departure',
        activities: ['Airport Drop-off'],
      },
    ],
    faqs: [
      {
        question: 'Is acclimatization strictly necessary for Ladakh?',
        answer: 'Yes, full resting on Day 1 is mandatory to avoid Acute Mountain Sickness (AMS) when landing at 11,500 ft in Leh.',
      },
    ],
    seoTitle: 'Leh Ladakh High Mountain Safari 7D6N | KrikoTrip',
    metaDescription: 'Epic 7 Days / 6 Nights Ladakh safari crossing Khardung La, Nubra Valley Hunder dunes, and luxury camping on Pangong Tso.',
    ratingAvg: '4.94',
    reviewsCount: 160,
  },
]

const getOrCreateExternalMedia = async (
  externalUrl: string,
  purpose: 'destination' | 'theme' | 'package' | 'itinerary' | 'gallery',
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
  logger.info('Starting content seed (destinations, themes, packages & settings)...')

  await seedDefaultSettings()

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

  const allDestinations = await db.select({ id: destinations.id, slug: destinations.slug }).from(destinations)
  const destMap = new Map(allDestinations.map((d) => [d.slug, d.id]))

  const allThemes = await db.select({ id: travelThemes.id, slug: travelThemes.slug }).from(travelThemes)
  const themeMap = new Map(allThemes.map((t) => [t.slug, t.id]))

  for (const pkg of packagesToSeed) {
    const destinationId = destMap.get(pkg.destinationSlug)
    if (!destinationId) {
      throw new Error(`Destination not found for package ${pkg.slug}: ${pkg.destinationSlug}`)
    }

    const coverMediaId = await getOrCreateExternalMedia(pkg.coverImageUrl, 'package', pkg.title)

    const galleryMediaIds: string[] = []
    for (const gUrl of pkg.galleryImageUrls) {
      const gMediaId = await getOrCreateExternalMedia(gUrl, 'gallery', `${pkg.title} gallery`)
      galleryMediaIds.push(gMediaId)
    }

    const matchingThemes = pkg.themeSlugs
      .map((slug) => themeMap.get(slug))
      .filter((id): id is string => Boolean(id))

    const [existingPkg] = await db
      .select({ id: tourPackages.id })
      .from(tourPackages)
      .where(eq(tourPackages.slug, pkg.slug))
      .limit(1)

    let packageId: string

    if (existingPkg) {
      packageId = existingPkg.id
      await db
        .update(tourPackages)
        .set({
          title: pkg.title,
          subtitle: pkg.subtitle ?? null,
          destinationId,
          locationLabel: pkg.locationLabel,
          country: pkg.country,
          days: pkg.days,
          nights: pkg.nights,
          travelType: pkg.travelType,
          category: pkg.category,
          pricePaise: BigInt(pkg.pricePaise),
          originalPricePaise: pkg.originalPricePaise ? BigInt(pkg.originalPricePaise) : null,
          seatsAvailable: pkg.seatsAvailable ?? undefined,
          status: 'published',
          isFeatured: pkg.isFeatured,
          featuredRank: pkg.featuredRank ?? null,
          badgeLabel: pkg.badgeLabel ?? null,
          shortDescription: pkg.shortDescription,
          overview: pkg.overview,
          highlights: pkg.highlights,
          inclusions: pkg.inclusions,
          exclusions: pkg.exclusions,
          hotelName: pkg.hotelName,
          hotelStars: pkg.hotelStars,
          hotelRoom: pkg.hotelRoom,
          hotelAmenities: pkg.hotelAmenities,
          tripFacts: pkg.tripFacts,
          coverMediaId,
          seoTitle: pkg.seoTitle ?? null,
          metaDescription: pkg.metaDescription ?? null,
          ratingAvg: pkg.ratingAvg ?? '4.8',
          reviewsCount: pkg.reviewsCount ?? 100,
          publishedAt: new Date(),
          deletedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(tourPackages.id, packageId))

      await db.delete(packageThemes).where(eq(packageThemes.packageId, packageId))
      await db.delete(packageMedia).where(eq(packageMedia.packageId, packageId))
      await db.delete(itineraryDays).where(eq(itineraryDays.packageId, packageId))
      await db.delete(packageFaqs).where(eq(packageFaqs.packageId, packageId))
    } else {
      const [newPkg] = await db
        .insert(tourPackages)
        .values({
          title: pkg.title,
          slug: pkg.slug,
          subtitle: pkg.subtitle ?? null,
          destinationId,
          locationLabel: pkg.locationLabel,
          country: pkg.country,
          days: pkg.days,
          nights: pkg.nights,
          travelType: pkg.travelType,
          category: pkg.category,
          pricePaise: BigInt(pkg.pricePaise),
          originalPricePaise: pkg.originalPricePaise ? BigInt(pkg.originalPricePaise) : null,
          seatsAvailable: pkg.seatsAvailable ?? undefined,
          status: 'published',
          isFeatured: pkg.isFeatured,
          featuredRank: pkg.featuredRank ?? null,
          badgeLabel: pkg.badgeLabel ?? null,
          shortDescription: pkg.shortDescription,
          overview: pkg.overview,
          highlights: pkg.highlights,
          inclusions: pkg.inclusions,
          exclusions: pkg.exclusions,
          hotelName: pkg.hotelName,
          hotelStars: pkg.hotelStars,
          hotelRoom: pkg.hotelRoom,
          hotelAmenities: pkg.hotelAmenities,
          tripFacts: pkg.tripFacts,
          coverMediaId,
          seoTitle: pkg.seoTitle ?? null,
          metaDescription: pkg.metaDescription ?? null,
          ratingAvg: pkg.ratingAvg ?? '4.8',
          reviewsCount: pkg.reviewsCount ?? 100,
          publishedAt: new Date(),
        })
        .returning({ id: tourPackages.id })

      packageId = requireRow(newPkg, `Failed to seed package ${pkg.slug}`).id
    }

    if (matchingThemes.length > 0) {
      await db.insert(packageThemes).values(
        matchingThemes.map((themeId) => ({
          packageId,
          themeId,
        })),
      )
    }

    if (galleryMediaIds.length > 0) {
      await db.insert(packageMedia).values(
        galleryMediaIds.map((mediaId, idx) => ({
          packageId,
          mediaId,
          sortOrder: idx,
        })),
      )
    }

    for (const day of pkg.itinerary) {
      await db.insert(itineraryDays).values({
        packageId,
        dayNumber: day.dayNumber,
        title: day.title,
        description: day.description,
        transport: day.transport,
        meals: day.meals,
        stay: day.stay,
        activities: day.activities,
      })
    }

    if (pkg.faqs.length > 0) {
      await db.insert(packageFaqs).values(
        pkg.faqs.map((faq, idx) => ({
          packageId,
          question: faq.question,
          answer: faq.answer,
          sortOrder: idx,
        })),
      )
    }

    logger.info(`Seeded package: ${pkg.title} (${pkg.slug})`)
  }

  logger.info('Finished content seed (destinations, themes & packages) successfully.')
  process.exit(0)
}

seed().catch((error) => {
  logger.error(error, 'Content seed failed')
  process.exit(1)
})
