import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { users } from '@/db/schema/auth'
import { customerProfiles } from '@/db/schema/customer'
import { mediaAssets } from '@/db/schema/media'
import { invalidateAccountCache } from '@/integrations/auth/account'
import { publicObjectUrl } from '@/integrations/storage/object-storage'
import { AppError } from '@/shared/errors'
import type { CustomerProfile, UpdateCustomerProfileInput } from './customer.schemas'

export interface CustomerContext {
  userId: string
  email?: string | null
  emailVerified?: boolean
}

const resolveAvatarUrl = async (
  avatarMediaId: string | null | undefined,
  fallbackImage: string | null,
): Promise<string | null> => {
  if (!avatarMediaId) {
    return fallbackImage
  }
  const [asset] = await db
    .select({ objectKey: mediaAssets.objectKey, externalUrl: mediaAssets.externalUrl })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, avatarMediaId))
    .limit(1)

  if (!asset) {
    return fallbackImage
  }
  if (asset.objectKey) {
    return publicObjectUrl(asset.objectKey)
  }
  return asset.externalUrl ?? fallbackImage
}

const toProfileUser = (user: typeof users.$inferSelect) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerifiedAt !== null,
  image: user.image,
})

const formatCustomerProfile = (
  user: { id: string; name: string; email: string; emailVerified: boolean; image: string | null },
  profile: typeof customerProfiles.$inferSelect,
  avatarUrl: string | null,
): CustomerProfile => {
  const name = profile.fullName?.trim() || user.name.trim()
  const phone = profile.phone?.trim() || null
  const profileComplete = Boolean(name && phone)

  return {
    id: user.id,
    name,
    email: user.email,
    emailVerified: user.emailVerified,
    avatarUrl,
    phoneCountryCode: profile.phoneCountryCode,
    phone: profile.phone,
    location: profile.location,
    bio: profile.bio,
    marketingOptIn: profile.marketingOptIn,
    loyalty: {
      pointsBalance: profile.loyaltyPointsBalance,
      pointsLifetime: profile.loyaltyPointsLifetime,
      tier: profile.tier,
    },
    profileComplete,
    profileCompletedAt: profile.profileCompletedAt?.toISOString() ?? null,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  }
}

export const getOrCreateCustomerProfile = async (
  context: CustomerContext,
): Promise<CustomerProfile> => {
  let [profile] = await db
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, context.userId))
    .limit(1)

  if (!profile) {
    const [inserted] = await db
      .insert(customerProfiles)
      .values({
        userId: context.userId,
        loyaltyPointsBalance: 0,
        loyaltyPointsLifetime: 0,
        tier: 'silver_explorer',
        marketingOptIn: false,
      })
      .returning()
    profile = inserted
  }

  if (!profile) {
    throw new AppError('INTERNAL', 'Failed to initialize customer profile')
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, context.userId))
    .limit(1)

  const fallbackUser = user ? toProfileUser(user) : {
    id: context.userId,
    name: profile.fullName ?? 'Customer',
    email: context.email ?? `${context.userId}@example.com`,
    emailVerified: context.emailVerified ?? true,
    image: null,
  }

  const avatarUrl = await resolveAvatarUrl(profile.avatarMediaId, fallbackUser.image)
  return formatCustomerProfile(fallbackUser, profile, avatarUrl)
}

export const updateCustomerProfile = async (
  context: CustomerContext,
  input: UpdateCustomerProfileInput,
): Promise<CustomerProfile> => {
  let [profile] = await db
    .select()
    .from(customerProfiles)
    .where(eq(customerProfiles.userId, context.userId))
    .limit(1)

  if (!profile) {
    const [inserted] = await db
      .insert(customerProfiles)
      .values({
        userId: context.userId,
        fullName: input.name?.trim() || null,
        phoneCountryCode: input.phoneCountryCode ?? null,
        phone: input.phone ?? null,
        location: input.location ?? null,
        bio: input.bio ?? null,
        marketingOptIn: input.marketingOptIn ?? false,
      })
      .returning()
    profile = inserted
  }

  if (!profile) {
    throw new AppError('INTERNAL', 'Failed to initialize customer profile')
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, context.userId))
    .limit(1)

  const fallbackUser = user ? toProfileUser(user) : {
    id: context.userId,
    name: profile.fullName ?? 'Customer',
    email: context.email ?? `${context.userId}@example.com`,
    emailVerified: context.emailVerified ?? true,
    image: null,
  }

  const effectiveName =
    input.name !== undefined ? input.name.trim() : (profile.fullName?.trim() || fallbackUser.name.trim())
  const effectivePhone =
    input.phone !== undefined ? input.phone?.trim() || null : profile.phone?.trim() || null
  const isComplete = Boolean(effectiveName && effectivePhone)

  let profileCompletedAt = profile.profileCompletedAt
  if (isComplete && !profileCompletedAt) {
    profileCompletedAt = new Date()
  }

  const updateValues: Partial<typeof customerProfiles.$inferInsert> = {
    updatedAt: new Date(),
  }

  if (input.name !== undefined) {
    updateValues.fullName = input.name.trim()
  }
  if (input.phoneCountryCode !== undefined) {
    updateValues.phoneCountryCode = input.phoneCountryCode
  }
  if (input.phone !== undefined) {
    updateValues.phone = input.phone
  }
  if (input.location !== undefined) {
    updateValues.location = input.location
  }
  if (input.bio !== undefined) {
    updateValues.bio = input.bio
  }
  if (input.marketingOptIn !== undefined) {
    updateValues.marketingOptIn = input.marketingOptIn
  }
  if (profileCompletedAt !== profile.profileCompletedAt) {
    updateValues.profileCompletedAt = profileCompletedAt
  }

  const [updated] = await db
    .update(customerProfiles)
    .set(updateValues)
    .where(eq(customerProfiles.userId, context.userId))
    .returning()

  if (!updated) {
    throw new AppError('NOT_FOUND', 'Customer profile not found')
  }

  invalidateAccountCache(context.userId)
  const avatarUrl = await resolveAvatarUrl(updated.avatarMediaId, fallbackUser.image)
  return formatCustomerProfile(fallbackUser, updated, avatarUrl)
}
