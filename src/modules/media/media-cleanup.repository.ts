import { and, eq, isNotNull, isNull, lt, not, sql } from 'drizzle-orm'
import { env } from '@/config/env'
import { db } from '@/db/client'
import {
  adminProfiles,
  blogPosts,
  customerProfiles,
  destinations,
  enquiryPayments,
  galleryItems,
  homeOffers,
  itineraryDayMedia,
  itineraryDays,
  mediaAssets,
  packageMedia,
  reviewMedia,
  reviews,
  tourPackages,
  travelThemes,
  trendingVideos,
} from '@/db/schema'

export const TRACKED_IMAGE_REFERENCE_COLUMNS = [
  'admin_profiles.avatar_media_id',
  'blog_posts.author_avatar_media_id',
  'blog_posts.cover_media_id',
  'customer_profiles.avatar_media_id',
  'destinations.hero_media_id',
  'enquiry_payments.proof_media_id',
  'gallery_items.image_media_id',
  'home_offers.photo_media_id',
  'itinerary_day_media.media_id',
  'package_media.media_id',
  'review_media.media_id',
  'reviews.author_avatar_media_id',
  'tour_packages.cover_media_id',
  'travel_themes.photo_media_id',
  'trending_videos.thumbnail_media_id',
  'trending_videos.video_media_id',
]

const imageInUse = sql`(
  exists (select 1 from ${destinations} where ${destinations.heroMediaId} = ${mediaAssets.id} and ${destinations.deletedAt} is null)
  or exists (select 1 from ${travelThemes} where ${travelThemes.photoMediaId} = ${mediaAssets.id})
  or exists (select 1 from ${tourPackages} where ${tourPackages.coverMediaId} = ${mediaAssets.id} and ${tourPackages.deletedAt} is null)
  or exists (
    select 1 from ${packageMedia}
    inner join ${tourPackages} on ${tourPackages.id} = ${packageMedia.packageId}
    where ${packageMedia.mediaId} = ${mediaAssets.id} and ${tourPackages.deletedAt} is null
  )
  or exists (
    select 1 from ${itineraryDayMedia}
    inner join ${itineraryDays} on ${itineraryDays.id} = ${itineraryDayMedia.itineraryDayId}
    inner join ${tourPackages} on ${tourPackages.id} = ${itineraryDays.packageId}
    where ${itineraryDayMedia.mediaId} = ${mediaAssets.id} and ${tourPackages.deletedAt} is null
  )
  or exists (select 1 from ${homeOffers} where ${homeOffers.photoMediaId} = ${mediaAssets.id} and ${homeOffers.deletedAt} is null)
  or exists (
    select 1 from ${trendingVideos}
    where (${trendingVideos.thumbnailMediaId} = ${mediaAssets.id} or ${trendingVideos.videoMediaId} = ${mediaAssets.id})
      and ${trendingVideos.deletedAt} is null
  )
  or exists (select 1 from ${galleryItems} where ${galleryItems.imageMediaId} = ${mediaAssets.id} and ${galleryItems.deletedAt} is null)
  or exists (
    select 1 from ${blogPosts}
    where ${blogPosts.deletedAt} is null
      and (
        ${blogPosts.coverMediaId} = ${mediaAssets.id}
        or ${blogPosts.authorAvatarMediaId} = ${mediaAssets.id}
        or position(${mediaAssets.objectKey} in ${blogPosts.contentMarkdown}) > 0
      )
  )
  or exists (select 1 from ${reviews} where ${reviews.authorAvatarMediaId} = ${mediaAssets.id} and ${reviews.deletedAt} is null)
  or exists (
    select 1 from ${reviewMedia}
    inner join ${reviews} on ${reviews.id} = ${reviewMedia.reviewId}
    where ${reviewMedia.mediaId} = ${mediaAssets.id} and ${reviews.deletedAt} is null
  )
  or exists (
    select 1 from ${customerProfiles}
    where ${customerProfiles.avatarMediaId} = ${mediaAssets.id} and ${customerProfiles.deletedAt} is null
  )
  or exists (select 1 from ${adminProfiles} where ${adminProfiles.avatarMediaId} = ${mediaAssets.id})
  or exists (select 1 from ${enquiryPayments} where ${enquiryPayments.proofMediaId} = ${mediaAssets.id})
)`

const cleanableImage = () =>
  and(
    eq(mediaAssets.source, 'storage'),
    eq(mediaAssets.kind, 'image'),
    eq(mediaAssets.status, 'ready'),
    eq(mediaAssets.bucket, env.STORAGE_PUBLIC_BUCKET),
    isNotNull(mediaAssets.objectKey),
    isNull(mediaAssets.deletedAt),
  )

export interface ExpiredUnusedImage {
  id: string
  objectKey: string
}

export const clearUnusedMarkOnUsedImages = async (): Promise<number> => {
  const rows = await db
    .update(mediaAssets)
    .set({ unusedSince: null })
    .where(and(cleanableImage(), isNotNull(mediaAssets.unusedSince), imageInUse))
    .returning({ id: mediaAssets.id })
  return rows.length
}

export const markNewlyUnusedImages = async (now: Date): Promise<number> => {
  const rows = await db
    .update(mediaAssets)
    .set({ unusedSince: now })
    .where(and(cleanableImage(), isNull(mediaAssets.unusedSince), not(imageInUse)))
    .returning({ id: mediaAssets.id })
  return rows.length
}

export const listExpiredUnusedImages = async (cutoff: Date, limit: number): Promise<ExpiredUnusedImage[]> => {
  const rows = await db
    .select({ id: mediaAssets.id, objectKey: mediaAssets.objectKey })
    .from(mediaAssets)
    .where(and(cleanableImage(), lt(mediaAssets.unusedSince, cutoff), not(imageInUse)))
    .orderBy(mediaAssets.unusedSince)
    .limit(limit)
  return rows.flatMap((row) => (row.objectKey ? [{ id: row.id, objectKey: row.objectKey }] : []))
}

export const retireUnusedImage = async (id: string, cutoff: Date, now: Date): Promise<boolean> => {
  const rows = await db
    .update(mediaAssets)
    .set({ deletedAt: now })
    .where(and(eq(mediaAssets.id, id), cleanableImage(), lt(mediaAssets.unusedSince, cutoff), not(imageInUse)))
    .returning({ id: mediaAssets.id })
  return rows.length > 0
}

export const restoreRetiredImage = async (id: string): Promise<void> => {
  await db.update(mediaAssets).set({ deletedAt: null }).where(eq(mediaAssets.id, id))
}
