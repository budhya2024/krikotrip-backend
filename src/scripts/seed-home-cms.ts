import { and, eq, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  destinations,
  faqs,
  homeOffers,
  mediaAssets,
  trendingVideos,
} from '@/db/schema'
import { logger } from '@/shared/logger'

const ensureExternalMedia = async (
  url: string,
  kind: 'image' | 'video',
  purpose: 'offer' | 'video' | 'video_thumbnail',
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
      kind,
      mimeType: kind === 'video' ? 'video/mp4' : 'image/webp',
      sizeBytes: 0,
      altText,
      purpose,
      status: 'ready',
    })
    .returning()

  if (!inserted) {
    throw new Error('Failed to insert external media asset')
  }

  return inserted.id
}

export const seedHomeCms = async () => {
  logger.info('Starting Home CMS seed (offers, videos, faqs)...')

  const initialOffers = [
    {
      title: 'Winter Wonderland Kashmir Getaway',
      photoUrl: 'https://images.unsplash.com/photo-1595815771614-ade9d652a65d?auto=format&fit=crop&w=800&q=80',
      linkUrl: '/tour-packages?destination=kashmir',
      badgeLabel: 'FLAT 25% OFF',
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
      displayOrder: 1,
      isActive: true,
    },
    {
      title: 'Andaman Havelock Scuba & Catamaran Pass',
      photoUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=80',
      linkUrl: '/tour-packages?destination=andaman',
      badgeLabel: 'SAVE ₹3,500',
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
      displayOrder: 2,
      isActive: true,
    },
    {
      title: 'Kerala Alleppey Luxury Houseboat Cruise',
      photoUrl: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=800&q=80',
      linkUrl: '/tour-packages?destination=kerala',
      badgeLabel: 'FLAT 20% OFF',
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
      displayOrder: 3,
      isActive: true,
    },
    {
      title: 'Sikkim & Gangtok Himalayan Flash Sale',
      photoUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=800&q=80',
      linkUrl: '/tour-packages?destination=gangtok',
      badgeLabel: 'FLAT 15% OFF',
      validFrom: '2026-01-01',
      validUntil: '2027-12-31',
      displayOrder: 4,
      isActive: true,
    },
  ]

  for (const offer of initialOffers) {
    const photoMediaId = await ensureExternalMedia(
      offer.photoUrl,
      'image',
      'offer',
      offer.title,
    )

    const [existing] = await db
      .select({ id: homeOffers.id })
      .from(homeOffers)
      .where(and(eq(homeOffers.title, offer.title), isNull(homeOffers.deletedAt)))
      .limit(1)

    if (existing) {
      await db
        .update(homeOffers)
        .set({
          photoMediaId,
          badgeLabel: offer.badgeLabel,
          linkUrl: offer.linkUrl,
          validFrom: offer.validFrom,
          validUntil: offer.validUntil,
          displayOrder: offer.displayOrder,
          isActive: offer.isActive,
          updatedAt: new Date(),
        })
        .where(eq(homeOffers.id, existing.id))
    } else {
      await db.insert(homeOffers).values({
        title: offer.title,
        badgeLabel: offer.badgeLabel,
        photoMediaId,
        linkUrl: offer.linkUrl,
        validFrom: offer.validFrom,
        validUntil: offer.validUntil,
        displayOrder: offer.displayOrder,
        isActive: offer.isActive,
      })
    }
  }

  const initialVideos = [
    {
      title: 'Shikara Sunset Serenade on Dal Lake',
      destinationSlug: 'kashmir',
      videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-taking-photos-from-a-boat-on-a-river-42777-large.mp4',
      thumbnailUrl: 'https://images.unsplash.com/photo-1595815771614-ade9d652a65d?auto=format&fit=crop&w=600&q=80',
      durationSeconds: 45,
      viewsLabel: '124K views',
      displayOrder: 1,
      isActive: true,
    },
    {
      title: 'Scuba Diving at Elephant Beach with Coral Turtles',
      destinationSlug: 'andaman',
      videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-underwater-view-of-fish-and-corals-41460-large.mp4',
      thumbnailUrl: 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=600&q=80',
      durationSeconds: 38,
      viewsLabel: '98K views',
      displayOrder: 2,
      isActive: true,
    },
    {
      title: 'Morning Mist over Munnar Mountain Tea Gardens',
      destinationSlug: 'kerala',
      videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-aerial-view-of-a-resort-surrounded-by-nature-41586-large.mp4',
      thumbnailUrl: 'https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=600&q=80',
      durationSeconds: 52,
      viewsLabel: '156K views',
      displayOrder: 3,
      isActive: true,
    },
    {
      title: 'Gondola Cable Ride across Apharwat Peak Snow',
      destinationSlug: 'kashmir',
      videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-snowy-mountain-landscape-41566-large.mp4',
      thumbnailUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=600&q=80',
      durationSeconds: 30,
      viewsLabel: '87K views',
      displayOrder: 4,
      isActive: true,
    },
    {
      title: 'Sundarban Mangrove Boat Safari Wild Expedition',
      destinationSlug: 'sundarban',
      videoUrl: 'https://assets.mixkit.co/videos/preview/mixkit-boat-traveling-down-a-river-through-a-green-forest-41577-large.mp4',
      thumbnailUrl: 'https://images.unsplash.com/photo-1510414842594-a61c69b5ae57?auto=format&fit=crop&w=600&q=80',
      durationSeconds: 42,
      viewsLabel: '62K views',
      displayOrder: 5,
      isActive: true,
    },
  ]

  for (const video of initialVideos) {
    let destId: string | null = null
    const [dest] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(eq(destinations.slug, video.destinationSlug), isNull(destinations.deletedAt)))
      .limit(1)

    if (dest) {
      destId = dest.id
    }

    const [existing] = await db
      .select({ id: trendingVideos.id })
      .from(trendingVideos)
      .where(and(eq(trendingVideos.title, video.title), isNull(trendingVideos.deletedAt)))
      .limit(1)

    if (existing) {
      await db
        .update(trendingVideos)
        .set({
          destinationId: destId,
          videoUrl: video.videoUrl,
          thumbnailUrl: video.thumbnailUrl,
          durationSeconds: video.durationSeconds,
          viewsLabel: video.viewsLabel,
          displayOrder: video.displayOrder,
          isActive: video.isActive,
          updatedAt: new Date(),
        })
        .where(eq(trendingVideos.id, existing.id))
    } else {
      await db.insert(trendingVideos).values({
        title: video.title,
        destinationId: destId,
        videoUrl: video.videoUrl,
        thumbnailUrl: video.thumbnailUrl,
        durationSeconds: video.durationSeconds,
        viewsLabel: video.viewsLabel,
        displayOrder: video.displayOrder,
        isActive: video.isActive,
      })
    }
  }

  const initialFaqs = [
    {
      scope: 'general' as const,
      category: 'booking_payments' as const,
      question: 'How do I book a personalized holiday package on KrikoTrip?',
      answer:
        'Browse through our curated packages, select your favorite itinerary, and click "Book / Custom Enquiry". Our certified regional travel specialist will immediately connect with you to customize your schedule, hotels, and transport according to your dates.',
      displayOrder: 1,
    },
    {
      scope: 'general' as const,
      category: 'permits_guidelines' as const,
      question: 'Are entry passes, inner-line permits, and ferry tickets included in packages?',
      answer:
        'Yes, 100%! All inner-line permits (for Ladakh & North Sikkim), high-speed catamaran ferries (Makruzz in Andaman), and environmental passes are pre-booked and cleared by our ground operations team.',
      displayOrder: 2,
    },
    {
      scope: 'general' as const,
      category: 'cancellation_refund' as const,
      question: 'What is the refund and cancellation policy for booked tours?',
      answer:
        'Trips cancelled 15+ days prior to departure receive a full refund minus minimal non-refundable permit fees. Cancellations between 7-14 days receive 75% refund. Detailed terms are stated on your booking voucher.',
      displayOrder: 3,
    },
    {
      scope: 'general' as const,
      category: 'general' as const,
      question: 'Can we request special dietary meals (Jain, Pure Vegetarian, Halal)?',
      answer:
        'Yes! We coordinate directly with all resorts, hotels, and houseboats to ensure your meal preferences are strictly observed throughout the journey without extra charge.',
      displayOrder: 4,
    },
    {
      scope: 'general' as const,
      category: 'general' as const,
      question: 'What safety precautions and support are available during the trip?',
      answer:
        'We offer 24/7 dedicated ground assistance, licensed local drivers, verified emergency contacts, and high-altitude medical equipment for alpine tours.',
      displayOrder: 5,
    },
    {
      scope: 'contact' as const,
      category: 'general' as const,
      question: 'What is the best way to contact KrikoTrip travel advisors?',
      answer:
        'You can reach us directly via WhatsApp, phone (+91 98765 43210), email (support@krikotrip.com), or by submitting the contact form on this page. Our travel consultants are available from 9:00 AM to 8:00 PM IST.',
      displayOrder: 1,
    },
    {
      scope: 'contact' as const,
      category: 'booking_payments' as const,
      question: 'How quickly can I expect a response to my custom trip enquiry?',
      answer:
        'Our dedicated holiday advisors typically respond within 30 to 60 minutes during business hours with a preliminary itinerary and pricing estimate.',
      displayOrder: 2,
    },
    {
      scope: 'contact' as const,
      category: 'general' as const,
      question: 'Do you offer emergency on-trip phone support?',
      answer:
        'Yes. All travelers receive a 24/7 direct helpline number connected to our on-ground tour coordination desk for immediate assistance anytime during the journey.',
      displayOrder: 3,
    },
    {
      scope: 'contact' as const,
      category: 'booking_payments' as const,
      question: 'Can I schedule a video or in-person consultation with a holiday planner?',
      answer:
        'Certainly! Leave a note in the contact form with your preferred time slot, and our destination expert will arrange a Google Meet or phone call at your convenience.',
      displayOrder: 4,
    },
  ]

  for (const faq of initialFaqs) {
    const [existing] = await db
      .select({ id: faqs.id })
      .from(faqs)
      .where(and(eq(faqs.question, faq.question), isNull(faqs.deletedAt)))
      .limit(1)

    if (existing) {
      await db
        .update(faqs)
        .set({
          scope: faq.scope,
          category: faq.category,
          answer: faq.answer,
          displayOrder: faq.displayOrder,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(faqs.id, existing.id))
    } else {
      await db.insert(faqs).values({
        scope: faq.scope,
        category: faq.category,
        question: faq.question,
        answer: faq.answer,
        displayOrder: faq.displayOrder,
        isActive: true,
      })
    }
  }

  logger.info('Home CMS seed finished successfully.')
}

if (process.argv[1]?.endsWith('seed-home-cms.ts')) {
  seedHomeCms()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, 'Home CMS seed failed')
      process.exit(1)
    })
}
