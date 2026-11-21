import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { createTestApp } from '@/testing/app'
import { resetDatabase } from '@/testing/db'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('test harness', () => {
  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(() => {
    restoreDefaultJwks()
  })

  it('provides guest, customer, and admin authorization headers', async () => {
    const guest = asGuest()
    expect(guest).toEqual({})

    const customer = await asCustomer()
    expect(customer.Authorization.startsWith('Bearer ')).toBe(true)

    const admin = await asAdmin()
    expect(admin.Authorization.startsWith('Bearer ')).toBe(true)
  })

  it('authenticates session endpoint with supertest test app', async () => {
    const { request } = createTestApp()

    const guestRes = await request.get('/api/v1/session')
    expect(guestRes.status).toBe(401)
    expect(guestRes.body.error.code).toBe('UNAUTHENTICATED')

    const authHeader = await asCustomer({
      userId: '01a1ff00-0000-7000-8000-000000000010',
      email: 'alex@example.com',
      emailVerified: true,
    })

    const userRes = await request
      .get('/api/v1/session')
      .set('Authorization', authHeader.Authorization)

    expect(userRes.status).toBe(200)
    expect(userRes.body.data.userId).toBe('01a1ff00-0000-7000-8000-000000000010')
    expect(userRes.body.data.email).toBe('alex@example.com')
    expect(userRes.body.data.emailVerified).toBe(true)
  })

  it('resets database tables without error', async () => {
    await resetDatabase()
  }, 15000)
})
