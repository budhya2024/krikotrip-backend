import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import express from 'express'
import supertest from 'supertest'
import { authenticate } from '@/middleware/authenticate'
import {
  requireAuth,
  requireSuperAdmin,
  requireVerifiedCustomer,
  requireVendorMember,
} from '@/middleware/guards'
import { errorHandler } from '@/middleware/error-handler'
import {
  asAdmin,
  asCustomer,
  asGuest,
  asVendor,
  installTestJwks,
  restoreDefaultJwks,
  signTestToken,
} from '@/testing/tokens'
import { resolveAccount } from '@/integrations/auth/account'

describe('guards and account resolution', () => {
  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(() => {
    restoreDefaultJwks()
  })

  const app = express()
  app.use(express.json())
  app.use(authenticate)

  app.get('/probe/auth', requireAuth, (_req, res) => {
    res.json({ success: true, message: 'authenticated' })
  })

  app.get('/probe/customer', requireVerifiedCustomer, (_req, res) => {
    res.json({ success: true, message: 'verified customer' })
  })

  app.get('/probe/admin', requireSuperAdmin, (_req, res) => {
    res.json({ success: true, message: 'super admin' })
  })

  app.get('/probe/vendor', requireVendorMember(), (_req, res) => {
    res.json({ success: true, message: 'vendor' })
  })

  app.use(errorHandler)
  const request = supertest(app)

  it('rejects guest with 401 on protected routes', async () => {
    const authRes = await request.get('/probe/auth').set(asGuest())
    expect(authRes.status).toBe(401)
    expect(authRes.body.error.code).toBe('UNAUTHENTICATED')

    const customerRes = await request.get('/probe/customer').set(asGuest())
    expect(customerRes.status).toBe(401)

    const adminRes = await request.get('/probe/admin').set(asGuest())
    expect(adminRes.status).toBe(401)
  })

  it('allows verified customer on customer probe but rejects on admin probe with 403', async () => {
    const authHeader = await asCustomer()

    const customerRes = await request.get('/probe/customer').set(authHeader)
    expect(customerRes.status).toBe(200)
    expect(customerRes.body.message).toBe('verified customer')

    const adminRes = await request.get('/probe/admin').set(authHeader)
    expect(adminRes.status).toBe(403)
    expect(adminRes.body.error.code).toBe('FORBIDDEN')
    expect(adminRes.body.error.message).toBe('Super admin access required')
  })

  it('rejects unverified customer on requireVerifiedCustomer with 403', async () => {
    const authHeader = await asCustomer({ emailVerified: false })
    const res = await request.get('/probe/customer').set(authHeader)
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('FORBIDDEN')
    expect(res.body.error.message).toBe('Email verification required')
  })

  it('rejects banned user on all protected routes with 403', async () => {
    const bannedCustomer = await asCustomer({ banned: true })
    const res1 = await request.get('/probe/auth').set(bannedCustomer)
    expect(res1.status).toBe(403)
    expect(res1.body.error.message).toBe('Account has been suspended')

    const res2 = await request.get('/probe/customer').set(bannedCustomer)
    expect(res2.status).toBe(403)

    const bannedAdmin = await asAdmin({ banned: true })
    const res3 = await request.get('/probe/admin').set(bannedAdmin)
    expect(res3.status).toBe(403)
  })

  it('allows super admin on admin probe', async () => {
    const authHeader = await asAdmin()
    const res = await request.get('/probe/admin').set(authHeader)
    expect(res.status).toBe(200)
    expect(res.body.message).toBe('super admin')
  })

  it('rejects customer tokens on requireVendorMember', async () => {
    const authHeader = await asCustomer()
    const res = await request.get('/probe/vendor').set(authHeader)
    expect(res.status).toBe(403)
    expect(res.body.error.message).toBe('Vendor member access required')
  })

  it('rejects vendor tokens for users without a vendor membership', async () => {
    const authHeader = await asVendor({ userId: '01a1ff00-0000-7000-8000-000000000098', email: 'nobody@example.com' })
    const res = await request.get('/probe/vendor').set(authHeader)
    expect(res.status).toBe(403)
    expect(res.body.error.message).toBe('This account is not a member of any vendor')
  })

  it('resolves account caching within 60s', async () => {
    const userId = '01a1ff00-0000-7000-8000-000000000099'
    await signTestToken({
      userId,
      email: 'cached@example.com',
      emailVerified: true,
    })

    const acc1 = await resolveAccount(userId)
    const acc2 = await resolveAccount(userId)
    expect(acc1).toBe(acc2)
    expect(acc1.email).toBe('cached@example.com')
  })
})
