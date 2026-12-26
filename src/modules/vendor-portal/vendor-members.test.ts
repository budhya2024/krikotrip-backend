import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import { emailOutbox, enquiries, users, vendorMembers, vendors } from '@/db/schema'
import { signAccessToken } from '@/integrations/auth/access-token'
import { setTestAccountResolver } from '@/integrations/auth/account'
import { createTestApp } from '@/testing/app'
import {
  createUserFixture,
  createVendorFixture,
  createVendorMemberFixture,
  fixturePassword,
  removeVendorFixtures,
} from '@/testing/fixtures'
import { asAdmin, asVendor, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const emailFor = (label: string) => `vp.members.${label}.${runId}@example.com`

const tokenFromUrl = (inviteUrl: string): string => new URL(inviteUrl).searchParams.get('token') ?? ''

const setCookieLines = (response: { headers: Record<string, unknown> }): string[] => {
  const header = response.headers['set-cookie']
  return Array.isArray(header) ? header.map(String) : []
}

describe('vendor members and invitations (M19-B2)', () => {
  const vendorIds: string[] = []
  const userEmails: string[] = []
  let vendorId = ''
  let otherVendorId = ''
  let adminMemberId = ''
  let adminAuth: { Authorization: string } = { Authorization: '' }
  let staffAuth: { Authorization: string } = { Authorization: '' }
  let otherMemberId = ''

  const createMemberUser = async (label: string, targetVendorId: string, role: 'vendor_admin' | 'vendor_manager' | 'staff') => {
    const email = emailFor(label)
    userEmails.push(email)
    const user = await createUserFixture(email, `Member ${label}`)
    const memberId = await createVendorMemberFixture({ vendorId: targetVendorId, email, userId: user.userId, role })
    return { memberId, auth: await asVendor({ userId: user.userId, email }), userId: user.userId, email }
  }

  const adminInvite = async (email: string, role = 'vendor_manager', targetVendorId = vendorId) =>
    request
      .post(`/api/v1/admin/vendors/${targetVendorId}/members`)
      .set(await asAdmin())
      .send({ name: 'Invited Person', email, role })

  beforeAll(async () => {
    await installTestJwks()
    vendorId = (await createVendorFixture()).vendorId
    otherVendorId = (await createVendorFixture()).vendorId
    vendorIds.push(vendorId, otherVendorId)
    const admin = await createMemberUser('admin', vendorId, 'vendor_admin')
    adminMemberId = admin.memberId
    adminAuth = admin.auth
    staffAuth = (await createMemberUser('staff', vendorId, 'staff')).auth
    otherMemberId = (await createMemberUser('other-admin', otherVendorId, 'vendor_admin')).memberId
  })

  afterAll(async () => {
    await db.delete(emailOutbox).where(inArray(emailOutbox.toEmail, userEmails))
    await removeVendorFixtures(vendorIds, userEmails)
    restoreDefaultJwks()
  })

  it('invites a member with a shareable link and stores only the token hash', async () => {
    const email = emailFor('new-user')
    userEmails.push(email)
    const res = await adminInvite(email)
    expect(res.status).toBe(201)
    expect(res.body.data.member).toMatchObject({ email, role: 'vendor_manager', status: 'invited', invitePending: true })
    expect(res.body.data.member.inviteTokenHash).toBeUndefined()
    const token = tokenFromUrl(res.body.data.inviteUrl)
    expect(res.body.data.inviteUrl.startsWith('http://localhost:5175/accept-invite?token=')).toBe(true)

    const [stored] = await db.select().from(vendorMembers).where(eq(vendorMembers.id, res.body.data.member.id))
    expect(stored?.inviteTokenHash).not.toBe(token)
    expect(stored?.inviteTokenHash).toMatch(/^[a-f0-9]{64}$/)

    const queuedEmails = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, email))
    expect(queuedEmails.length).toBe(0)

    expect((await adminInvite(email.toUpperCase())).status).toBe(409)
  })

  it('previews and accepts an invite as a new user, then refuses the used token', async () => {
    const email = emailFor('accept-new')
    userEmails.push(email)
    const token = tokenFromUrl((await adminInvite(email, 'staff')).body.data.inviteUrl)

    const preview = await request.get(`/api/v1/vendor/invitations/${token}`)
    expect(preview.status).toBe(200)
    expect(preview.body.data).toMatchObject({ memberName: 'Invited Person', email, role: 'staff', requiresPassword: false })

    expect((await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'short' })).status).toBe(400)

    const accepted = await request
      .post('/api/v1/vendor/invitations/accept')
      .send({ token, name: 'Ravi Kumar', password: 'Houseboat-Sunset-2026' })
    expect(accepted.status).toBe(200)
    expect(accepted.body.data.user).toMatchObject({ email, name: 'Ravi Kumar', emailVerified: false })
    const cookies = setCookieLines(accepted)
    expect(cookies.some((line) => line.startsWith('kt_vendor_access='))).toBe(true)
    expect(cookies.some((line) => line.startsWith('kt_vendor_refresh='))).toBe(true)

    const [member] = await db.select().from(vendorMembers).where(eq(vendorMembers.email, email))
    expect(member?.status).toBe('active')
    expect(member?.userId).toBe(accepted.body.data.user.id)
    expect(member?.inviteTokenHash).toBeNull()

    expect((await request.get(`/api/v1/vendor/invitations/${token}`)).status).toBe(404)
    expect(
      (await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'Houseboat-Sunset-2026' })).status,
    ).toBe(404)

    const signIn = await request.post('/api/v1/auth/vendor/sign-in').send({ email, password: 'Houseboat-Sunset-2026' })
    expect(signIn.status).toBe(200)
  })

  it('requires the existing password when the email already has an account', async () => {
    const email = emailFor('existing')
    userEmails.push(email)
    await createUserFixture(email, 'Existing Person')
    const token = tokenFromUrl((await adminInvite(email)).body.data.inviteUrl)

    const preview = await request.get(`/api/v1/vendor/invitations/${token}`)
    expect(preview.body.data.requiresPassword).toBe(true)

    const wrong = await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'Wrong-Password-99' })
    expect(wrong.status).toBe(401)

    const right = await request.post('/api/v1/vendor/invitations/accept').send({ token, password: fixturePassword })
    expect(right.status).toBe(200)
    expect(right.body.data.user.name).toBe('Existing Person')
  })

  it('refuses an account that already belongs to another vendor', async () => {
    const email = emailFor('other-admin')
    const token = tokenFromUrl((await adminInvite(email)).body.data.inviteUrl)
    const res = await request.post('/api/v1/vendor/invitations/accept').send({ token, password: fixturePassword })
    expect(res.status).toBe(409)
  })

  it('returns 410 for expired invites and 404 for unknown tokens', async () => {
    const email = emailFor('expired')
    userEmails.push(email)
    const invite = await adminInvite(email)
    const token = tokenFromUrl(invite.body.data.inviteUrl)
    await db
      .update(vendorMembers)
      .set({ inviteExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(vendorMembers.id, invite.body.data.member.id))

    expect((await request.get(`/api/v1/vendor/invitations/${token}`)).status).toBe(410)
    expect((await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'Long-Enough-Pass' })).status).toBe(410)
    expect((await request.get('/api/v1/vendor/invitations/this-token-does-not-exist-at-all')).status).toBe(404)
  })

  it('re-issues an invite with a new link and invalidates the old one', async () => {
    const email = emailFor('reinvite')
    userEmails.push(email)
    const invite = await adminInvite(email)
    const oldToken = tokenFromUrl(invite.body.data.inviteUrl)
    const reinvite = await request
      .post(`/api/v1/admin/vendors/${vendorId}/members/${invite.body.data.member.id}/invite`)
      .set(await asAdmin())
    expect(reinvite.status).toBe(200)
    const newToken = tokenFromUrl(reinvite.body.data.inviteUrl)
    expect(newToken).not.toBe(oldToken)
    expect((await request.get(`/api/v1/vendor/invitations/${oldToken}`)).status).toBe(404)
    expect((await request.get(`/api/v1/vendor/invitations/${newToken}`)).status).toBe(200)

    const activeReinvite = await request
      .post(`/api/v1/admin/vendors/${vendorId}/members/${adminMemberId}/invite`)
      .set(await asAdmin())
    expect(activeReinvite.status).toBe(409)
  })

  it('returns a disabled member who never accepted to invited, so a new link can be sent', async () => {
    const email = emailFor('reenable')
    userEmails.push(email)
    const invite = await adminInvite(email)
    const memberId = invite.body.data.member.id
    const memberPath = `/api/v1/admin/vendors/${vendorId}/members/${memberId}`
    expect((await request.patch(memberPath).set(await asAdmin()).send({ status: 'disabled' })).body.data.status).toBe('disabled')
    expect((await request.get(`/api/v1/vendor/invitations/${tokenFromUrl(invite.body.data.inviteUrl)}`)).status).toBe(404)
    const enabled = await request.patch(memberPath).set(await asAdmin()).send({ status: 'active' })
    expect(enabled.status).toBe(200)
    expect(enabled.body.data.status).toBe('invited')
    const reinvite = await request.post(`${memberPath}/invite`).set(await asAdmin())
    expect(reinvite.status).toBe(200)
    expect((await request.get(`/api/v1/vendor/invitations/${tokenFromUrl(reinvite.body.data.inviteUrl)}`)).status).toBe(200)
  })

  it('refuses invites until the vendor is approved and has portal login', async () => {
    const closed = await createVendorFixture({ portalAccess: false })
    const pending = await createVendorFixture({ status: 'pending_approval', portalAccess: false })
    vendorIds.push(closed.vendorId, pending.vendorId)
    for (const target of [closed.vendorId, pending.vendorId]) {
      const res = await adminInvite(emailFor(`closed-${target.slice(-6)}`), 'staff', target)
      expect(res.status).toBe(409)
      expect(res.body.error.details.reason).toBe('portal_not_ready')
    }
  })

  it('tells the invitee on the invite page when portal login was turned off after inviting', async () => {
    const open = await createVendorFixture()
    vendorIds.push(open.vendorId)
    const email = emailFor('switched-off')
    userEmails.push(email)
    const token = tokenFromUrl((await adminInvite(email, 'staff', open.vendorId)).body.data.inviteUrl)
    expect((await request.get(`/api/v1/vendor/invitations/${token}`)).body.data.accessBlockedReason).toBeNull()
    await db.update(vendors).set({ portalAccess: false }).where(eq(vendors.id, open.vendorId))
    const preview = await request.get(`/api/v1/vendor/invitations/${token}`)
    expect(preview.status).toBe(200)
    expect(preview.body.data.accessBlockedReason).toContain('Portal login is turned off')
    const res = await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'Long-Enough-Pass' })
    expect(res.status).toBe(403)
  })

  it('gives portal login in one step: approves, turns on login and invites the contact person', async () => {
    const pending = await createVendorFixture({ status: 'pending_approval', portalAccess: false })
    vendorIds.push(pending.vendorId)
    const setupPath = `/api/v1/admin/vendors/${pending.vendorId}/portal-login`
    const first = await request.post(setupPath).set(await asAdmin())
    expect(first.status).toBe(200)
    const { vendor, owner } = first.body.data
    userEmails.push(vendor.email)
    expect(vendor.status).toBe('active')
    expect(vendor.portalAccess).toBe(true)
    expect(owner.member).toMatchObject({ email: vendor.email, role: 'vendor_admin', status: 'invited' })
    expect(typeof owner.emailSent).toBe('boolean')
    const token = tokenFromUrl(owner.inviteUrl)
    expect((await request.get(`/api/v1/vendor/invitations/${token}`)).body.data.accessBlockedReason).toBeNull()
    const accepted = await request.post('/api/v1/vendor/invitations/accept').send({ token, password: 'Long-Enough-Pass' })
    expect(accepted.status).toBe(200)

    const again = await request.post(setupPath).set(await asAdmin())
    expect(again.status).toBe(200)
    expect(again.body.data.owner.inviteUrl).toBeNull()
    expect(again.body.data.owner.member.status).toBe('active')
  })

  it('brings back a suspended vendor and a disabled owner who never joined', async () => {
    const open = await createVendorFixture()
    vendorIds.push(open.vendorId)
    const setupPath = `/api/v1/admin/vendors/${open.vendorId}/portal-login`
    const first = (await request.post(setupPath).set(await asAdmin())).body.data
    userEmails.push(first.vendor.email)
    const ownerPath = `/api/v1/admin/vendors/${open.vendorId}/members/${first.owner.member.id}`
    expect((await request.patch(ownerPath).set(await asAdmin()).send({ status: 'disabled' })).status).toBe(200)
    expect(
      (await request.patch(`/api/v1/admin/vendors/${open.vendorId}/status`).set(await asAdmin()).send({ status: 'suspended' })).status,
    ).toBe(200)

    const again = await request.post(setupPath).set(await asAdmin())
    expect(again.status).toBe(200)
    expect(again.body.data.vendor).toMatchObject({ status: 'active', portalAccess: true })
    expect(again.body.data.owner.member.status).toBe('invited')
    const token = tokenFromUrl(again.body.data.owner.inviteUrl)
    expect((await request.get(`/api/v1/vendor/invitations/${token}`)).status).toBe(200)
  })

  it('lets only vendor admins manage members from the portal', async () => {
    expect((await request.get('/api/v1/vendor/members').set(staffAuth)).status).toBe(403)
    expect((await request.post('/api/v1/vendor/members').set(staffAuth).send({ name: 'X', email: emailFor('x'), role: 'staff' })).status).toBe(403)

    const list = await request.get('/api/v1/vendor/members').set(adminAuth)
    expect(list.status).toBe(200)
    expect(list.body.data.some((member: { id: string }) => member.id === otherMemberId)).toBe(false)
    expect(list.body.data.some((member: { id: string }) => member.id === adminMemberId)).toBe(true)

    const email = emailFor('portal-invite')
    userEmails.push(email)
    const invite = await request.post('/api/v1/vendor/members').set(adminAuth).send({ name: 'Portal Invite', email, role: 'staff' })
    expect(invite.status).toBe(201)
    expect(invite.body.data.inviteUrl).toContain('token=')

    const promote = await request
      .patch(`/api/v1/vendor/members/${invite.body.data.member.id}`)
      .set(adminAuth)
      .send({ role: 'vendor_manager' })
    expect(promote.status).toBe(200)
    expect(promote.body.data.role).toBe('vendor_manager')

    const activateInvite = await request
      .patch(`/api/v1/vendor/members/${invite.body.data.member.id}`)
      .set(adminAuth)
      .send({ status: 'active' })
    expect(activateInvite.status).toBe(409)

    const removed = await request.delete(`/api/v1/vendor/members/${invite.body.data.member.id}`).set(adminAuth)
    expect(removed.status).toBe(200)
    expect(removed.body.data).toEqual({ deleted: true })
  })

  it('does not treat an invite-created account as a verified customer email', async () => {
    const email = emailFor('portal-invite-unverified')
    userEmails.push(email)
    const invite = await request
      .post('/api/v1/vendor/members')
      .set(adminAuth)
      .send({ name: 'Self Accepted', email, role: 'staff' })
    expect(invite.status).toBe(201)

    const accepted = await request
      .post('/api/v1/vendor/invitations/accept')
      .send({ token: tokenFromUrl(invite.body.data.inviteUrl), password: 'Houseboat-Sunset-2026' })
    expect(accepted.status).toBe(200)
    expect(accepted.body.data.user.emailVerified).toBe(false)
    const userId: string = accepted.body.data.user.id

    const [stored] = await db.select({ emailVerifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.id, userId))
    expect(stored?.emailVerifiedAt).toBeNull()

    const [guestEnquiry] = await db
      .insert(enquiries)
      .values({
        reference: `KT-VM-${uuidv7().slice(-10)}`,
        source: 'package_booking',
        customerName: 'Guest Traveller',
        customerEmail: email.toUpperCase(),
        phone: '9811122233',
        travellers: 2,
        status: 'new',
      })
      .returning({ id: enquiries.id })
    if (!guestEnquiry) throw new Error('Failed to insert guest enquiry')

    setTestAccountResolver(null)
    try {
      const vendorAuth = { Authorization: `Bearer ${await signAccessToken({ userId, audience: 'vendor' })}` }
      const session = await request.get('/api/v1/vendor/me').set(vendorAuth)
      expect(session.status).toBe(200)
      expect((await request.get('/api/v1/vendor/leads').set(vendorAuth)).status).toBe(200)

      const customerAuth = { Authorization: `Bearer ${await signAccessToken({ userId, audience: 'customer' })}` }
      const bookings = await request.get('/api/v1/me/bookings').set(customerAuth)
      expect(bookings.status).toBe(403)
      expect(bookings.body.error.message).toBe('Email verification required')

      const [enquiry] = await db
        .select({ customerUserId: enquiries.customerUserId })
        .from(enquiries)
        .where(eq(enquiries.id, guestEnquiry.id))
      expect(enquiry?.customerUserId).toBeNull()
    } finally {
      await installTestJwks()
      await db.delete(enquiries).where(eq(enquiries.id, guestEnquiry.id))
    }
  })

  it('keeps the last active vendor admin and stops self-removal', async () => {
    const demote = await request.patch(`/api/v1/vendor/members/${adminMemberId}`).set(adminAuth).send({ role: 'staff' })
    expect(demote.status).toBe(409)
    expect(demote.body.error.message).toBe('A vendor must keep at least one active vendor admin')

    const disableSelf = await request.patch(`/api/v1/vendor/members/${adminMemberId}`).set(adminAuth).send({ status: 'disabled' })
    expect(disableSelf.status).toBe(409)

    const removeSelf = await request.delete(`/api/v1/vendor/members/${adminMemberId}`).set(adminAuth)
    expect(removeSelf.status).toBe(409)

    const adminDisable = await request
      .patch(`/api/v1/admin/vendors/${vendorId}/members/${adminMemberId}`)
      .set(await asAdmin())
      .send({ status: 'disabled' })
    expect(adminDisable.status).toBe(409)
  })

  it('returns 404 for another vendor member', async () => {
    expect(
      (await request.patch(`/api/v1/vendor/members/${otherMemberId}`).set(adminAuth).send({ role: 'staff' })).status,
    ).toBe(404)
    expect((await request.delete(`/api/v1/vendor/members/${otherMemberId}`).set(adminAuth)).status).toBe(404)
    expect((await request.post(`/api/v1/vendor/members/${otherMemberId}/invite`).set(adminAuth)).status).toBe(404)
    expect(
      (await request.patch(`/api/v1/admin/vendors/${vendorId}/members/${otherMemberId}`).set(await asAdmin()).send({ role: 'staff' }))
        .status,
    ).toBe(404)
  })

  it('lets admins disable and remove members and revokes their access', async () => {
    const manager = await createMemberUser('manager', vendorId, 'vendor_manager')
    expect((await request.get('/api/v1/vendor/me').set(manager.auth)).status).toBe(200)

    const disabled = await request
      .patch(`/api/v1/admin/vendors/${vendorId}/members/${manager.memberId}`)
      .set(await asAdmin())
      .send({ status: 'disabled' })
    expect(disabled.status).toBe(200)
    expect(disabled.body.data.status).toBe('disabled')
    expect((await request.get('/api/v1/vendor/me').set(manager.auth)).status).toBe(403)

    const removed = await request.delete(`/api/v1/admin/vendors/${vendorId}/members/${manager.memberId}`).set(await asAdmin())
    expect(removed.status).toBe(200)
    const [stillThere] = await db.select().from(vendorMembers).where(eq(vendorMembers.id, manager.memberId))
    expect(stillThere).toBeUndefined()
    const [user] = await db.select().from(users).where(eq(users.id, manager.userId))
    expect(user?.email).toBe(manager.email)
  })
})
