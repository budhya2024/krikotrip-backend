import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import { vendorMembers, vendors } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  createUserFixture,
  createVendorFixture,
  createVendorMemberFixture,
  removeVendorFixtures,
} from '@/testing/fixtures'
import { asVendor, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const memberEmail = `vendor.auth.${runId}@example.com`
const outsiderEmail = `vendor.outsider.${runId}@example.com`

const setCookieLines = (response: { headers: Record<string, unknown> }): string[] => {
  const header = response.headers['set-cookie']
  return Array.isArray(header) ? header.map(String) : []
}

const cookieValue = (lines: string[], name: string): string | null => {
  const line = lines.find((entry) => entry.startsWith(`${name}=`))
  return line ? (line.split(';')[0] ?? '').slice(name.length + 1) : null
}

describe('vendor identity (M19-B1)', () => {
  const vendorIds: string[] = []
  let vendorId = ''
  let memberId = ''
  let password = ''
  let userId = ''

  const signIn = (email = memberEmail, secret = password) =>
    request.post('/api/v1/auth/vendor/sign-in').send({ email, password: secret })

  beforeAll(async () => {
    const vendor = await createVendorFixture()
    vendorId = vendor.vendorId
    vendorIds.push(vendorId)
    const user = await createUserFixture(memberEmail)
    await createUserFixture(outsiderEmail)
    userId = user.userId
    password = user.password
    memberId = await createVendorMemberFixture({ vendorId, email: memberEmail, userId })
  })

  afterAll(async () => {
    await removeVendorFixtures(vendorIds, [memberEmail, outsiderEmail])
    restoreDefaultJwks()
  })

  it('signs an active member in with vendor cookies and refreshes with the vendor refresh cookie', async () => {
    const res = await signIn()
    expect(res.status).toBe(200)
    expect(res.body.data.user.email).toBe(memberEmail)
    const lines = setCookieLines(res)
    expect(cookieValue(lines, 'kt_vendor_access')).toBeTruthy()
    expect(cookieValue(lines, 'kt_access')).toBeNull()

    const refresh = await request
      .post('/api/v1/auth/vendor/refresh')
      .set('Cookie', `kt_vendor_refresh=${cookieValue(lines, 'kt_vendor_refresh') ?? ''}`)
    expect(refresh.status).toBe(200)

    const [member] = await db.select().from(vendorMembers).where(eq(vendorMembers.id, memberId))
    expect(member?.lastSeenAt).not.toBeNull()
  })

  it('refuses users without a vendor membership', async () => {
    const res = await signIn(outsiderEmail)
    expect(res.status).toBe(403)
    expect(res.body.error.message).toBe('This account is not a member of any vendor')
  })

  it('refuses sign-in while the vendor is inactive, the portal is off or the member is disabled', async () => {
    await db.update(vendors).set({ status: 'suspended' }).where(eq(vendors.id, vendorId))
    expect((await signIn()).status).toBe(403)

    await db.update(vendors).set({ status: 'active', portalAccess: false }).where(eq(vendors.id, vendorId))
    const portalOff = await signIn()
    expect(portalOff.status).toBe(403)
    expect(portalOff.body.error.message).toBe('Portal login is turned off for your business. Please contact KrikoTrip.')

    await db.update(vendors).set({ portalAccess: true }).where(eq(vendors.id, vendorId))
    await db.update(vendorMembers).set({ status: 'disabled' }).where(eq(vendorMembers.id, memberId))
    expect((await signIn()).status).toBe(403)

    await db.update(vendorMembers).set({ status: 'active' }).where(eq(vendorMembers.id, memberId))
    expect((await signIn()).status).toBe(200)
  })

  it('keeps one active membership per user', async () => {
    const other = await createVendorFixture()
    vendorIds.push(other.vendorId)
    await expect(
      createVendorMemberFixture({ vendorId: other.vendorId, email: memberEmail, userId }),
    ).rejects.toThrow()
  })

  it('does not let vendor tokens reach admin routes', async () => {
    await installTestJwks()
    const vendor = await asVendor({ userId, email: memberEmail })
    const adminRes = await request.get('/api/v1/admin/vendors').set(vendor)
    expect(adminRes.status).toBe(403)
  })
})
