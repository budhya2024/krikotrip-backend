import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { couponPackages, couponRedemptions, coupons, revalidationOutbox, tourPackages } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'
import { seedCoupons } from './coupons.service'

describe('Coupons module (M11-B1)', () => {
  const { request } = createTestApp()
  const createdCouponIds: string[] = []
  let testPackageSlug = ''

  beforeAll(async () => {
    await installTestJwks()
    await seedCoupons()

    const [pkg] = await db
      .select({ slug: tourPackages.slug })
      .from(tourPackages)
      .where(eq(tourPackages.status, 'published'))
      .limit(1)

    if (pkg) {
      testPackageSlug = pkg.slug
    }
  }, 30000)

  afterAll(async () => {
    if (createdCouponIds.length > 0) {
      await db
        .delete(couponPackages)
        .where(inArray(couponPackages.couponId, createdCouponIds))
      await db
        .delete(couponRedemptions)
        .where(inArray(couponRedemptions.couponId, createdCouponIds))
      await db.delete(coupons).where(inArray(coupons.id, createdCouponIds))
    }
    restoreDefaultJwks()
  }, 30000)

  it('rejects unauthenticated requests to admin coupons', async () => {
    const res = await request.get('/api/v1/admin/coupons').set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects customer requests with 403', async () => {
    const res = await request.get('/api/v1/admin/coupons').set(await asCustomer())
    expect(res.status).toBe(403)
  })

  it('validates a seeded public coupon code via POST /api/v1/coupons/validate', async () => {
    if (!testPackageSlug) return

    const res = await request
      .post('/api/v1/coupons/validate')
      .set(asGuest())
      .send({
        code: 'KRIKO10',
        packageSlug: testPackageSlug,
        travellers: 2,
      })

    expect(res.status).toBe(200)
    expect(res.body.data.code).toBe('KRIKO10')
    expect(res.body.data.discountType).toBe('percent')
    expect(res.body.data.discountPaise).toBeGreaterThan(0)
    expect(res.body.data.finalEstimatePaise).toBeLessThan(
      res.body.data.originalEstimatePaise,
    )
  }, 30000)

  it('returns generic error when validating invalid coupon code', async () => {
    if (!testPackageSlug) return

    const res = await request
      .post('/api/v1/coupons/validate')
      .set(asGuest())
      .send({
        code: 'NONEXISTENT99',
        packageSlug: testPackageSlug,
        travellers: 1,
      })

    expect(res.status).toBe(400)
    expect(res.body.error).toBeDefined()
  }, 30000)

  it('creates, retrieves, updates, toggles and soft-deletes a coupon in admin', async () => {
    const createRes = await request
      .post('/api/v1/admin/coupons')
      .set(await asAdmin())
      .send({
        code: `AUTOTEST_${Date.now()}`,
        description: 'Auto test special promotion',
        discountType: 'fixed',
        discountValue: 2500,
        minOrderPaise: 1000000,
        isPublic: true,
        isActive: true,
        appliesTo: 'all',
      })

    expect(createRes.status).toBe(201)
    expect(createRes.body.data.id).toBeDefined()
    const couponId = createRes.body.data.id
    createdCouponIds.push(couponId)

    const detailRes = await request
      .get(`/api/v1/admin/coupons/${couponId}`)
      .set(await asAdmin())

    expect(detailRes.status).toBe(200)
    expect(detailRes.body.data.id).toBe(couponId)
    expect(detailRes.body.data.discountValue).toBe(2500)

    const updateRes = await request
      .put(`/api/v1/admin/coupons/${couponId}`)
      .set(await asAdmin())
      .send({
        description: 'Updated test description',
        discountValue: 3000,
      })

    expect(updateRes.status).toBe(200)
    expect(updateRes.body.data.description).toBe('Updated test description')
    expect(updateRes.body.data.discountValue).toBe(3000)

    const toggleRes = await request
      .patch(`/api/v1/admin/coupons/${couponId}/active`)
      .set(await asAdmin())
      .send({
        isActive: false,
      })

    expect(toggleRes.status).toBe(200)
    expect(toggleRes.body.data.isActive).toBe(false)

    const redemptionsRes = await request
      .get(`/api/v1/admin/coupons/${couponId}/redemptions`)
      .set(await asAdmin())

    expect(redemptionsRes.status).toBe(200)
    expect(redemptionsRes.body.data).toBeInstanceOf(Array)

    const deleteRes = await request
      .delete(`/api/v1/admin/coupons/${couponId}`)
      .set(await asAdmin())

    expect(deleteRes.status).toBe(200)
    expect(deleteRes.body.data.success).toBe(true)

    const afterDeleteRes = await request
      .get(`/api/v1/admin/coupons/${couponId}`)
      .set(await asAdmin())

    expect(afterDeleteRes.status).toBe(404)
  }, 30000)

  it('lists coupons in admin with search and pagination', async () => {
    const res = await request.get('/api/v1/admin/coupons').set(await asAdmin())
    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    expect(res.body.meta.total).toBeGreaterThanOrEqual(1)
  }, 30000)

  it('includes public coupons in GET /api/v1/site/settings', async () => {
    const res = await request.get('/api/v1/site/settings').set(asGuest())
    expect(res.status).toBe(200)
    expect(res.body.data.publicCoupons).toBeInstanceOf(Array)
    expect(res.body.data.publicCoupons.length).toBeGreaterThanOrEqual(1)
  }, 30000)

  it('rejects invalid coupon rules', async () => {
    const admin = await asAdmin()
    const base = { discountType: 'percent', discountValue: 10, appliesTo: 'all' }
    const create = (body: Record<string, unknown>) =>
      request.post('/api/v1/admin/coupons').set(admin).send({ code: `RULE${Date.now()}`, ...base, ...body })

    expect((await create({ discountValue: 150 })).status).toBe(400)
    expect((await create({ code: 'bad code!' })).status).toBe(400)
    expect(
      (await create({ validFrom: '2027-03-01T00:00:00.000Z', validUntil: '2027-02-01T00:00:00.000Z' })).status,
    ).toBe(400)
    const noPackages = await create({ appliesTo: 'selected_packages', packageIds: [] })
    expect(noPackages.status).toBe(400)
    expect(noPackages.body.error.message).toContain('at least one package')
    const missingPackage = await create({
      appliesTo: 'selected_packages',
      packageIds: ['01a1ff00-0000-7000-8000-00000000dead'],
    })
    expect(missingPackage.status).toBe(400)

    const created = await create({})
    expect(created.status).toBe(201)
    createdCouponIds.push(created.body.data.id)
    const switchToPercentOver100 = await request
      .put(`/api/v1/admin/coupons/${created.body.data.id}`)
      .set(admin)
      .send({ discountValue: 120 })
    expect(switchToPercentOver100.status).toBe(400)
  }, 30000)

  it('refreshes the site when public coupons change and hides exhausted ones', async () => {
    const admin = await asAdmin()
    const code = `PUB${Date.now()}`
    const created = await request
      .post('/api/v1/admin/coupons')
      .set(admin)
      .send({ code, discountType: 'percent', discountValue: 5, isPublic: true, usageLimit: 1 })
    expect(created.status).toBe(201)
    createdCouponIds.push(created.body.data.id)

    const [outboxRow] = await db
      .select({ tags: revalidationOutbox.tags })
      .from(revalidationOutbox)
      .orderBy(desc(revalidationOutbox.createdAt))
      .limit(1)
    expect(outboxRow?.tags).toContain('settings')

    const listed = await request.get('/api/v1/site/settings').set(asGuest())
    const publicCoupon = listed.body.data.publicCoupons.find((coupon: { code: string }) => coupon.code === code)
    expect(publicCoupon).toEqual({
      code,
      description: null,
      discountType: 'percent',
      discountValue: 5,
      maxDiscountPaise: null,
      minOrderPaise: null,
    })

    await db.update(coupons).set({ usedCount: 1 }).where(eq(coupons.id, created.body.data.id))
    const exhausted = await request.get('/api/v1/site/settings').set(asGuest())
    expect(exhausted.body.data.publicCoupons.some((coupon: { code: string }) => coupon.code === code)).toBe(false)
  }, 30000)

  it('lets a deleted coupon code be reused', async () => {
    const admin = await asAdmin()
    const code = `REUSE${Date.now()}`
    const first = await request
      .post('/api/v1/admin/coupons')
      .set(admin)
      .send({ code, discountType: 'fixed', discountValue: 100 })
    expect(first.status).toBe(201)
    createdCouponIds.push(first.body.data.id)
    expect((await request.delete(`/api/v1/admin/coupons/${first.body.data.id}`).set(admin)).status).toBe(200)

    const second = await request
      .post('/api/v1/admin/coupons')
      .set(admin)
      .send({ code, discountType: 'fixed', discountValue: 200 })
    expect(second.status).toBe(201)
    createdCouponIds.push(second.body.data.id)
    expect(second.body.data.code).toBe(code)
  }, 30000)

  it('ignores released redemptions for the per-user limit and shows enquiry details', async () => {
    if (!testPackageSlug) return
    const admin = await asAdmin()
    const customerUserId = '01a1ff00-0000-7000-8000-000000000301'
    const code = `ONCE${Date.now()}`
    const created = await request
      .post('/api/v1/admin/coupons')
      .set(admin)
      .send({ code, discountType: 'percent', discountValue: 5, perUserLimit: 1 })
    expect(created.status).toBe(201)
    const couponId = created.body.data.id
    createdCouponIds.push(couponId)

    await db.insert(couponRedemptions).values({
      couponId,
      customerUserId,
      discountPaise: 1000,
      status: 'released',
    })
    const validateRes = await request
      .post('/api/v1/coupons/validate')
      .set(await asCustomer({ userId: customerUserId }))
      .send({ code, packageSlug: testPackageSlug, travellers: 1 })
    expect(validateRes.status).toBe(200)

    const redemptionsRes = await request.get(`/api/v1/admin/coupons/${couponId}/redemptions`).set(admin)
    expect(redemptionsRes.status).toBe(200)
    expect(redemptionsRes.body.data[0]).toHaveProperty('enquiryReference', null)
    expect(redemptionsRes.body.data[0]).toHaveProperty('customerName', null)
  }, 30000)
})
