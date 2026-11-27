import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, tourPackages } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('destinations module (M3-B1)', () => {
  const { request } = createTestApp()
  const testSuffix = Date.now().toString(36)
  let createdDestinationId: string
  let secondDestinationId: string

  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    const idsToClean = [createdDestinationId, secondDestinationId].filter(Boolean)
    if (idsToClean.length > 0) {
      await db.delete(destinations).where(inArray(destinations.id, idsToClean))
    }
    await restoreDefaultJwks()
  })

  it('rejects unauthenticated requests to admin destinations', async () => {
    const res = await request
      .post('/api/v1/admin/destinations')
      .set(asGuest())
      .send({
        name: `Unauth Destination ${testSuffix}`,
        region: 'Test Region',
      })

    expect(res.status).toBe(401)
  })

  it('rejects customer requests to admin destinations with 403', async () => {
    const res = await request
      .post('/api/v1/admin/destinations')
      .set(await asCustomer())
      .send({
        name: `Customer Destination ${testSuffix}`,
        region: 'Test Region',
      })

    expect(res.status).toBe(403)
  })

  it('creates destination as admin with auto-generated slug', async () => {
    const res = await request
      .post('/api/v1/admin/destinations')
      .set(await asAdmin())
      .send({
        name: `Kashmir Valley ${testSuffix}`,
        region: 'Jammu and Kashmir',
        summary: 'Beautiful valleys and lakes',
        activitiesLabel: '12 Activities',
        isFeatured: true,
        isVendorTerritory: true,
        displayOrder: 1,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.name).toBe(`Kashmir Valley ${testSuffix}`)
    expect(res.body.data.region).toBe('Jammu and Kashmir')
    expect(res.body.data.isFeatured).toBe(true)
    expect(res.body.data.isVendorTerritory).toBe(true)
    expect(res.body.data.isActive).toBe(true)
    expect(res.body.data.id).toBeDefined()

    createdDestinationId = res.body.data.id
  })

  it('creates second destination for reorder and filtering tests', async () => {
    const res = await request
      .post('/api/v1/admin/destinations')
      .set(await asAdmin())
      .send({
        name: `Andaman Beaches ${testSuffix}`,
        region: 'Andaman & Nicobar Islands',
        summary: 'Tropical island getaways',
        activitiesLabel: '08 Activities',
        isFeatured: false,
        isVendorTerritory: true,
        displayOrder: 2,
      })

    expect(res.status).toBe(201)
    secondDestinationId = res.body.data.id
  })

  it('prevents duplicate slug creation', async () => {
    const res = await request
      .post('/api/v1/admin/destinations')
      .set(await asAdmin())
      .send({
        name: `Kashmir Valley ${testSuffix}`,
        region: 'Jammu and Kashmir',
      })

    expect(res.status).toBe(409)
  })

  it('updates destination details', async () => {
    const res = await request
      .put(`/api/v1/admin/destinations/${createdDestinationId}`)
      .set(await asAdmin())
      .send({
        name: `Kashmir Valley Updated ${testSuffix}`,
        region: 'Jammu and Kashmir',
        summary: 'Updated summary description',
        activitiesLabel: '15 Activities',
        isFeatured: true,
        isVendorTerritory: true,
        displayOrder: 1,
        isActive: true,
      })

    expect(res.status).toBe(200)
    expect(res.body.data.name).toBe(`Kashmir Valley Updated ${testSuffix}`)
    expect(res.body.data.activitiesLabel).toBe('15 Activities')
  })

  it('toggles destination active status', async () => {
    const res = await request
      .patch(`/api/v1/admin/destinations/${secondDestinationId}/active`)
      .set(await asAdmin())
      .send({ isActive: false })

    expect(res.status).toBe(200)
    expect(res.body.data.isActive).toBe(false)
  })

  it('reorders destinations', async () => {
    const res = await request
      .put('/api/v1/admin/destinations/order')
      .set(await asAdmin())
      .send({
        items: [
          { id: secondDestinationId, displayOrder: 1 },
          { id: createdDestinationId, displayOrder: 2 },
        ],
      })

    expect(res.status).toBe(204)
  })

  it('lists destinations for public customer site', async () => {
    const resAll = await request.get('/api/v1/destinations')
    expect(resAll.status).toBe(200)
    expect(Array.isArray(resAll.body.data)).toBe(true)

    const foundActive = resAll.body.data.find(
      (d: { id: string }) => d.id === createdDestinationId,
    )
    expect(foundActive).toBeDefined()

    const foundInactive = resAll.body.data.find(
      (d: { id: string }) => d.id === secondDestinationId,
    )
    expect(foundInactive).toBeUndefined()

    const resFeatured = await request.get('/api/v1/destinations?featured=true')
    expect(resFeatured.status).toBe(200)
    const allFeatured = resFeatured.body.data.every(
      (d: { isFeatured: boolean }) => d.isFeatured === true,
    )
    expect(allFeatured).toBe(true)
  })

  it('soft deletes destination as admin', async () => {
    const res = await request
      .delete(`/api/v1/admin/destinations/${createdDestinationId}`)
      .set(await asAdmin())

    expect(res.status).toBe(204)

    const getRes = await request
      .get(`/api/v1/admin/destinations/${createdDestinationId}`)
      .set(await asAdmin())

    expect(getRes.status).toBe(404)
  })

  it('refuses to delete a destination that still has tour packages', async () => {
    const [packageWithDestination] = await db
      .select({ destinationId: tourPackages.destinationId })
      .from(tourPackages)
      .where(isNull(tourPackages.deletedAt))
      .limit(1)
    expect(packageWithDestination).toBeDefined()
    const destinationId = packageWithDestination?.destinationId ?? ''

    const res = await request
      .delete(`/api/v1/admin/destinations/${destinationId}`)
      .set(await asAdmin())

    expect(res.status).toBe(409)
    expect(res.body.error.message).toContain('tour package')

    const [stillThere] = await db
      .select({ id: destinations.id })
      .from(destinations)
      .where(and(inArray(destinations.id, [destinationId]), isNull(destinations.deletedAt)))
    expect(stillThere).toBeDefined()
  })
})
