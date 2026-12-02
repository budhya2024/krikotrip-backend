import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import { destinations, packageThemes, tourPackages, travelThemes } from '@/db/schema'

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
