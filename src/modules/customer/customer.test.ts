import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { createTestApp } from '@/testing/app'
import { resetDatabase } from '@/testing/db'
import {
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('customer profiles API', () => {
  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    restoreDefaultJwks()
    await resetDatabase()
  })

  const { request } = createTestApp()

  it('rejects guest on GET /api/v1/me with 401', async () => {
    const res = await request.get('/api/v1/me').set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects unverified customer on GET /api/v1/me with 403', async () => {
    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000010',
      emailVerified: false,
    })
    const res = await request.get('/api/v1/me').set(authHeader)
    expect(res.status).toBe(403)
    expect(res.body.error.message).toBe('Email verification required')
  })

  it('lazily provisions customer profile on GET /api/v1/me', async () => {
    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000011',
      email: 'customer11@example.com',
      emailVerified: true,
    })

    const res = await request.get('/api/v1/me').set(authHeader)
    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe('01a1ff00-0000-7000-8000-000000000011')
    expect(res.body.data.email).toBe('customer11@example.com')
    expect(res.body.data.loyalty.pointsBalance).toBe(0)
    expect(res.body.data.loyalty.tier).toBe('silver_explorer')
    expect(res.body.data.profileComplete).toBe(false)
    expect(res.body.data.profileCompletedAt).toBeNull()
  })

  it('updates customer profile on PATCH /api/v1/me and marks profileComplete', async () => {
    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000012',
      email: 'customer12@example.com',
      emailVerified: true,
    })

    const patchRes = await request
      .patch('/api/v1/me')
      .set(authHeader)
      .send({
        name: 'Aarav Sharma',
        phoneCountryCode: '+91',
        phone: '9876543210',
        location: 'Mumbai, Maharashtra',
        bio: 'Avid traveler and mountain lover',
        marketingOptIn: true,
      })

    expect(patchRes.status).toBe(200)
    expect(patchRes.body.data.name).toBe('Aarav Sharma')
    expect(patchRes.body.data.phoneCountryCode).toBe('+91')
    expect(patchRes.body.data.phone).toBe('9876543210')
    expect(patchRes.body.data.location).toBe('Mumbai, Maharashtra')
    expect(patchRes.body.data.bio).toBe('Avid traveler and mountain lover')
    expect(patchRes.body.data.marketingOptIn).toBe(true)
    expect(patchRes.body.data.profileComplete).toBe(true)
    expect(patchRes.body.data.profileCompletedAt).not.toBeNull()

    const getRes = await request.get('/api/v1/me').set(authHeader)
    expect(getRes.status).toBe(200)
    expect(getRes.body.data.name).toBe('Aarav Sharma')
    expect(getRes.body.data.phone).toBe('9876543210')
    expect(getRes.body.data.profileComplete).toBe(true)
  })

  it('rejects invalid country code on PATCH /api/v1/me with 400', async () => {
    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000013',
    })

    const res = await request
      .patch('/api/v1/me')
      .set(authHeader)
      .send({
        phoneCountryCode: 'invalid',
      })

    expect(res.status).toBe(400)
  })

  it('rejects phone numbers that are not valid digits for the country', async () => {
    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000013',
    })

    const letters = await request
      .patch('/api/v1/me')
      .set(authHeader)
      .send({ phoneCountryCode: '+91', phone: 'call-me' })
    expect(letters.status).toBe(400)

    const shortIndian = await request
      .patch('/api/v1/me')
      .set(authHeader)
      .send({ phoneCountryCode: '+91', phone: '12345678' })
    expect(shortIndian.status).toBe(400)

    const spaced = await request
      .patch('/api/v1/me')
      .set(authHeader)
      .send({ phoneCountryCode: '+91', phone: '98765 43210' })
    expect(spaced.status).toBe(200)
    expect(spaced.body.data.phone).toBe('9876543210')
  })
})
