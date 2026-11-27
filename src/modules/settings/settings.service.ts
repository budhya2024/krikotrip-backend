import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { systemSettings, type SystemSettings } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { getActivePublicCoupons } from '@/modules/coupons/coupons.service'
import type {
  AdminSettings,
  PublicSettings,
  UpdateAdminSettingsInput,
} from './settings.schemas'

export interface SettingsAuditContext {
  actorUserId: string
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

const defaultAgencyDetails = {
  agencyName: 'KrikoTrip Holidays & Luxury Travels',
  tagline: 'Your Gateway to Extraordinary Journeys',
  contactEmail: 'info@krikotrips.com',
  supportPhone: '+91 8250338715',
  whatsappNumber: '+91 8250338715',
  address: 'BL-A Shop-GLP/5 676 Green Land Park, Sonarpur, Kolkata - 700103',
  mapEmbedUrl:
    'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d14748.241355447664!2d88.4239!3d22.4419!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3a02720d440939fb%3A0xb35a396e6255776a!2sSonarpur%2C%20Kolkata%2C%20West%20Bengal%20700103!5e0!3m2!1sen!2sin!4v1700000000000!5m2!1sen!2sin',
  currency: 'INR',
  timezone: 'Asia/Kolkata',
  bookingAutoConfirm: false,
  emailNotifications: true,
  smsAlerts: false,
  socialLinks: {
    facebook: 'https://facebook.com/krikotrip',
    instagram: 'https://instagram.com/krikotrip',
    youtube: 'https://youtube.com/@krikotrip',
    pinterest: 'https://pinterest.com/krikotrip',
  },
  homeStats: [
    { id: 'tours', label: 'Tour Completed', value: '1000+', number: '1000+' },
    { id: 'experience', label: 'Travel Experience', value: '10+', number: '10+' },
    { id: 'travelers', label: 'Happy Traveler', value: '1+', number: '1+' },
    { id: 'retention', label: 'Retention Rate', value: '98%', number: '98%' },
  ],
  loyaltyConfig: {
    pointValuePaise: 100,
    earnPercent: 1,
    redeemMaxPercentOfOrder: 100,
    tiers: [
      { tier: 'silver_explorer', minLifetimePoints: 0 },
      { tier: 'gold_explorer', minLifetimePoints: 1000 },
      { tier: 'platinum_elite', minLifetimePoints: 5000 },
    ],
    signupBonusPoints: 0,
  },
  reviewConfig: {
    autoApproveVerified: false,
  },
}

const serializeAdminSettings = (row: SystemSettings): AdminSettings => ({
  id: row.id,
  superAdminUserId: row.superAdminUserId,
  agencyName: row.agencyName,
  tagline: row.tagline,
  contactEmail: row.contactEmail,
  supportPhone: row.supportPhone,
  whatsappNumber: row.whatsappNumber,
  address: row.address,
  mapEmbedUrl: row.mapEmbedUrl,
  currency: row.currency,
  timezone: row.timezone,
  bookingAutoConfirm: row.bookingAutoConfirm,
  emailNotifications: row.emailNotifications,
  smsAlerts: row.smsAlerts,
  socialLinks: (row.socialLinks as Record<string, string>) ?? {},
  homeStats: (row.homeStats as AdminSettings['homeStats']) ?? [],
  loyaltyConfig: (row.loyaltyConfig as Record<string, unknown>) ?? {},
  reviewConfig: row.reviewConfig ?? { autoApproveVerified: false },
  updatedByUserId: row.updatedByUserId,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

export const getOrCreateSettingsRow = async (): Promise<SystemSettings> => {
  const [existing] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)

  if (existing) {
    return existing
  }

  const [created] = await db
    .insert(systemSettings)
    .values({
      id: 1,
      ...defaultAgencyDetails,
    })
    .returning()

  if (!created) {
    throw new Error('Failed to create default system settings row')
  }

  return created
}

export const getPublicSettings = async (): Promise<PublicSettings> => {
  const row = await getOrCreateSettingsRow()
  const loyaltyConfig = (row.loyaltyConfig as Record<string, unknown>) ?? {}
  const pointValuePaise =
    typeof loyaltyConfig.pointValuePaise === 'number'
      ? loyaltyConfig.pointValuePaise
      : 100
  const earnPercent =
    typeof loyaltyConfig.earnPercent === 'number'
      ? loyaltyConfig.earnPercent
      : 1

  return {
    agencyName: row.agencyName,
    tagline: row.tagline,
    contactEmail: row.contactEmail,
    supportPhone: row.supportPhone,
    whatsappNumber: row.whatsappNumber,
    address: row.address,
    mapEmbedUrl: row.mapEmbedUrl,
    currency: row.currency,
    timezone: row.timezone,
    socialLinks: (row.socialLinks as Record<string, string>) ?? {},
    homeStats: (row.homeStats as PublicSettings['homeStats']) ?? [],
    publicCoupons: await getActivePublicCoupons(),
    loyaltyDisplay: {
      pointValuePaise,
      earnPercent,
    },
  }
}

export const getAdminSettings = async (): Promise<AdminSettings> => {
  const row = await getOrCreateSettingsRow()
  return serializeAdminSettings(row)
}

export const updateAdminSettings = async (
  input: UpdateAdminSettingsInput,
  auditContext: SettingsAuditContext,
): Promise<AdminSettings> => {
  await getOrCreateSettingsRow()

  const { homeStats, socialLinks, ...restInput } = input

  const updatePayload: Record<string, unknown> = {
    ...restInput,
    updatedByUserId: auditContext.actorUserId ?? null,
    updatedAt: new Date(),
  }

  if (socialLinks !== undefined) {
    updatePayload.socialLinks = Object.fromEntries(
      Object.entries(socialLinks).filter(([, link]) => link.trim() !== ''),
    )
  }

  if (homeStats !== undefined) {
    updatePayload.homeStats = homeStats.map((s) => ({
      label: s.label,
      value: s.value,
      icon: s.icon,
    }))
  }

  const [updated] = await db
    .update(systemSettings)
    .set(updatePayload)
    .where(eq(systemSettings.id, 1))
    .returning()

  if (!updated) {
    throw new Error('Failed to update system settings')
  }

  await auditLog(db, {
    actorUserId: auditContext.actorUserId ?? null,
    actorType: 'super_admin',
    action: 'update',
    entityType: 'system_settings',
    entityId: '1',
    changes: input as Record<string, unknown>,
    ip: auditContext.ip ?? null,
    userAgent: auditContext.userAgent ?? null,
    requestId: auditContext.requestId ?? null,
  })

  await contentChanged(['settings'])

  return serializeAdminSettings(updated)
}

export const seedDefaultSettings = async (): Promise<AdminSettings> => {
  const [existing] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)

  if (!existing) {
    const [created] = await db
      .insert(systemSettings)
      .values({
        id: 1,
        ...defaultAgencyDetails,
      })
      .returning()
    if (!created) {
      throw new Error('Failed to seed default settings')
    }
    return serializeAdminSettings(created)
  }

  const [updated] = await db
    .update(systemSettings)
    .set({
      agencyName: defaultAgencyDetails.agencyName,
      tagline: defaultAgencyDetails.tagline,
      contactEmail: defaultAgencyDetails.contactEmail,
      supportPhone: defaultAgencyDetails.supportPhone,
      whatsappNumber: defaultAgencyDetails.whatsappNumber,
      address: defaultAgencyDetails.address,
      mapEmbedUrl: defaultAgencyDetails.mapEmbedUrl,
      currency: defaultAgencyDetails.currency,
      timezone: defaultAgencyDetails.timezone,
      bookingAutoConfirm: defaultAgencyDetails.bookingAutoConfirm,
      emailNotifications: defaultAgencyDetails.emailNotifications,
      smsAlerts: defaultAgencyDetails.smsAlerts,
      socialLinks: defaultAgencyDetails.socialLinks,
      homeStats: defaultAgencyDetails.homeStats,
      loyaltyConfig: defaultAgencyDetails.loyaltyConfig,
      reviewConfig: defaultAgencyDetails.reviewConfig,
      updatedAt: new Date(),
    })
    .where(eq(systemSettings.id, 1))
    .returning()

  if (!updated) {
    throw new Error('Failed to update seeded settings')
  }

  return serializeAdminSettings(updated)
}
