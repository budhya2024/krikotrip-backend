import { eq, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import {
  destinations,
  packageThemes,
  tourPackages,
  travelThemes,
  users,
  vendorMembers,
  vendorPayouts,
  vendors,
  vendorTerritories,
  type VendorMemberStatus,
  type VendorPortalRole,
  type VendorStatus,
} from '@/db/schema'

export interface PackageFixture {
  destinationId: string
  packageId: string
  themeId: string
  cleanup: () => Promise<void>
}

export const createPackageFixture = async (): Promise<PackageFixture> => {
  const suffix = uuidv7().slice(-12)
  const destinationId = uuidv7()
  const packageId = uuidv7()
  const themeId = uuidv7()

  await db.insert(destinations).values({
    id: destinationId,
    name: `Fixture Destination ${suffix}`,
    slug: `fixture-destination-${suffix}`,
    region: 'North',
    isActive: true,
  })
  await db.insert(travelThemes).values({
    id: themeId,
    name: `Fixture Theme ${suffix}`,
    slug: `fixture-theme-${suffix}`,
  })
  await db.insert(tourPackages).values({
    id: packageId,
    title: `Fixture Package ${suffix}`,
    slug: `fixture-package-${suffix}`,
    destinationId,
    locationLabel: 'Fixture Location',
    days: 3,
    nights: 2,
    travelType: 'family',
    category: 'luxury',
    shortDescription: 'Fixture package',
    overview: 'Fixture package overview',
    status: 'published',
    pricePaise: 1000000n,
  })
  await db.insert(packageThemes).values({ packageId, themeId })

  return {
    destinationId,
    packageId,
    themeId,
    cleanup: async () => {
      await db.delete(packageThemes).where(eq(packageThemes.packageId, packageId))
      await db.delete(tourPackages).where(eq(tourPackages.id, packageId))
      await db.delete(travelThemes).where(eq(travelThemes.id, themeId))
      await db.delete(destinations).where(eq(destinations.id, destinationId))
    },
  }
}

export interface VendorFixtureOptions {
  status?: VendorStatus
  portalAccess?: boolean
}

export interface VendorFixture {
  vendorId: string
  businessName: string
}

export const createVendorFixture = async (options: VendorFixtureOptions = {}): Promise<VendorFixture> => {
  const suffix = uuidv7().slice(-12)
  const businessName = `Fixture Vendor ${suffix}`
  const [created] = await db
    .insert(vendors)
    .values({
      code: `VND-FX-${suffix}`,
      registrationId: `VR-FX-${suffix}`,
      businessName,
      contactPerson: 'Fixture Contact',
      email: `vendor.${suffix}@example.com`,
      phone: '+91 90000 00000',
      category: 'tour_operator',
      location: 'Fixture City',
      status: options.status ?? 'active',
      portalAccess: options.portalAccess ?? true,
    })
    .returning({ id: vendors.id })
  if (!created) {
    throw new Error('Failed to create vendor fixture')
  }
  return { vendorId: created.id, businessName }
}

export const addVendorTerritory = async (vendorId: string, destinationId: string) => {
  await db.insert(vendorTerritories).values({ vendorId, destinationId })
}

export interface UserFixture {
  userId: string
  email: string
  password: string
}

export const fixturePassword = 'Backwater-Cruise-2026'

export const createUserFixture = async (email: string, name = 'Fixture User'): Promise<UserFixture> => {
  const [created] = await db
    .insert(users)
    .values({
      email,
      name,
      passwordHash: await Bun.password.hash(fixturePassword, 'argon2id'),
      emailVerifiedAt: new Date(),
    })
    .returning({ id: users.id })
  if (!created) {
    throw new Error('Failed to create user fixture')
  }
  return { userId: created.id, email, password: fixturePassword }
}

export interface VendorMemberFixtureInput {
  vendorId: string
  email: string
  userId?: string | null
  role?: VendorPortalRole
  status?: VendorMemberStatus
}

export const createVendorMemberFixture = async (input: VendorMemberFixtureInput): Promise<string> => {
  const [created] = await db
    .insert(vendorMembers)
    .values({
      vendorId: input.vendorId,
      userId: input.userId ?? null,
      email: input.email,
      name: 'Fixture Member',
      portalRole: input.role ?? 'vendor_admin',
      status: input.status ?? 'active',
    })
    .returning({ id: vendorMembers.id })
  if (!created) {
    throw new Error('Failed to create vendor member fixture')
  }
  return created.id
}

export const removeVendorFixtures = async (vendorIds: readonly string[], userEmails: readonly string[]) => {
  if (vendorIds.length > 0) {
    const vendorIdList = [...vendorIds]
    await db.delete(vendorPayouts).where(inArray(vendorPayouts.vendorId, vendorIdList))
    await db.delete(vendorMembers).where(inArray(vendorMembers.vendorId, vendorIdList))
    await db.delete(vendorTerritories).where(inArray(vendorTerritories.vendorId, vendorIdList))
    await db.delete(vendors).where(inArray(vendors.id, vendorIdList))
  }
  if (userEmails.length > 0) {
    await db.delete(users).where(inArray(users.email, [...userEmails]))
  }
}
