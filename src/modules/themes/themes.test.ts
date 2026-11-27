import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray, isNull } from 'drizzle-orm'
import { db } from '@/db/client'
import { packageThemes, tourPackages, travelThemes } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('travel themes module (M3-B1)', () => {
  const { request } = createTestApp()
  const testSuffix = Date.now().toString(36)
  let createdThemeId: string
  let secondThemeId: string

  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    const idsToClean = [createdThemeId, secondThemeId].filter(Boolean)
    if (idsToClean.length > 0) {
      await db.delete(travelThemes).where(inArray(travelThemes.id, idsToClean))
    }
    await restoreDefaultJwks()
  })

  it('rejects unauthenticated requests to admin themes', async () => {
    const res = await request
      .post('/api/v1/admin/themes')
      .set(asGuest())
      .send({
        name: `Unauth Theme ${testSuffix}`,
      })

    expect(res.status).toBe(401)
  })

  it('rejects customer requests to admin themes with 403', async () => {
    const res = await request
      .post('/api/v1/admin/themes')
      .set(await asCustomer())
      .send({
        name: `Customer Theme ${testSuffix}`,
      })

    expect(res.status).toBe(403)
  })

  it('creates travel theme as admin with default linkUrl', async () => {
    const res = await request
      .post('/api/v1/admin/themes')
      .set(await asAdmin())
      .send({
        name: `Honeymoon Special ${testSuffix}`,
        displayOrder: 1,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.name).toBe(`Honeymoon Special ${testSuffix}`)
    expect(res.body.data.isActive).toBe(true)

    createdThemeId = res.body.data.id
  })

  it('creates second theme with custom linkUrl', async () => {
    const res = await request
      .post('/api/v1/admin/themes')
      .set(await asAdmin())
      .send({
        name: `Mountain Treks ${testSuffix}`,
        linkUrl: '/custom-trek-packages',
        displayOrder: 2,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.linkUrl).toBe('/custom-trek-packages')
    expect(res.body.data.effectiveLinkUrl).toBe('/custom-trek-packages')

    secondThemeId = res.body.data.id
  })

  it('updates travel theme', async () => {
    const res = await request
      .put(`/api/v1/admin/themes/${createdThemeId}`)
      .set(await asAdmin())
      .send({
        name: `Honeymoon & Romantic ${testSuffix}`,
        linkUrl: `/tour-packages?theme=honeymoon-${testSuffix}`,
        displayOrder: 1,
        isActive: true,
      })

    expect(res.status).toBe(200)
    expect(res.body.data.name).toBe(`Honeymoon & Romantic ${testSuffix}`)
    expect(res.body.data.linkUrl).toBe(`/tour-packages?theme=honeymoon-${testSuffix}`)
  })

  it('toggles theme active status', async () => {
    const res = await request
      .patch(`/api/v1/admin/themes/${secondThemeId}/active`)
      .set(await asAdmin())
      .send({ isActive: false })

    expect(res.status).toBe(200)
    expect(res.body.data.isActive).toBe(false)
  })

  it('reorders travel themes', async () => {
    const res = await request
      .put('/api/v1/admin/themes/order')
      .set(await asAdmin())
      .send({
        items: [
          { id: secondThemeId, displayOrder: 1 },
          { id: createdThemeId, displayOrder: 2 },
        ],
      })

    expect(res.status).toBe(204)
  })

  it('lists themes for public customer site', async () => {
    const res = await request.get('/api/v1/themes')
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)

    const foundActive = res.body.data.find(
      (t: { id: string }) => t.id === createdThemeId,
    )
    expect(foundActive).toBeDefined()
    expect(foundActive.linkUrl).toBe(`/tour-packages?theme=honeymoon-${testSuffix}`)

    const foundInactive = res.body.data.find(
      (t: { id: string }) => t.id === secondThemeId,
    )
    expect(foundInactive).toBeUndefined()
  })

  it('deletes travel theme as admin', async () => {
    const res = await request
      .delete(`/api/v1/admin/themes/${createdThemeId}`)
      .set(await asAdmin())

    expect(res.status).toBe(204)

    const getRes = await request
      .get(`/api/v1/admin/themes/${createdThemeId}`)
      .set(await asAdmin())

    expect(getRes.status).toBe(404)
  })

  it('rejects unsafe theme links', async () => {
    const adminAuth = await asAdmin()
    for (const linkUrl of ['javascript:alert(1)', 'https://evil.example.com/x', '//evil.example.com']) {
      const res = await request
        .post('/api/v1/admin/themes')
        .set(adminAuth)
        .send({ name: `Unsafe Link ${Date.now()}`, linkUrl })
      expect(res.status).toBe(400)
    }
  })

  it('refuses to delete a theme that is assigned to tour packages', async () => {
    const [assignment] = await db
      .select({ themeId: packageThemes.themeId })
      .from(packageThemes)
      .innerJoin(tourPackages, eq(tourPackages.id, packageThemes.packageId))
      .where(isNull(tourPackages.deletedAt))
      .limit(1)
    expect(assignment).toBeDefined()

    const res = await request
      .delete(`/api/v1/admin/themes/${assignment?.themeId ?? ''}`)
      .set(await asAdmin())

    expect(res.status).toBe(409)
    expect(res.body.error.message).toContain('tour package')
  })
})
