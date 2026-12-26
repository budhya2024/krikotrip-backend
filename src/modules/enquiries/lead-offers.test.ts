import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, desc, eq, inArray, like, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import {
  adminNotifications,
  auditLogs,
  emailOutbox,
  enquiries,
  enquiryPaymentPlanItems,
  enquiryPayments,
  enquiryStatusHistory,
  enquiryVendorOffers,
  systemSettings,
  tourPackages,
  vendorNotifications,
  vendors,
  vendorTerritories,
  type EnquiryVendorOfferStatus,
  type InsertEnquiry,
} from '@/db/schema'
import {
  LEAD_NO_LONGER_OPEN_MESSAGE,
  LEAD_TAKEN_MESSAGE,
  VENDOR_PAYMENTS_RECORDED_MESSAGE,
} from '@/modules/vendor-portal/lead-offer.policy'
import { addDaysToIsoDate, businessDateOf } from '@/modules/vendor-portal/vendor-portal.policy'
import { createTestApp } from '@/testing/app'
import {
  addVendorTerritory,
  createPackageFixture,
  createUserFixture,
  createVendorFixture,
  createVendorMemberFixture,
  removeVendorFixtures,
  type PackageFixture,
} from '@/testing/fixtures'
import { asAdmin, asCustomer, asGuest, asVendor, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'

type AuthHeader = { Authorization: string }

interface PartnerFixture {
  vendorId: string
  businessName: string
  vendorEmail: string
  recipients: string[]
  adminAuth: AuthHeader
}

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const today = businessDateOf(new Date())
const futureDate = addDaysToIsoDate(today, 40) ?? today
let phoneSequence = 0
const uniquePhone = (): string => `9${String(Date.now() % 100000000).padStart(8, '0')}${phoneSequence++ % 10}`

describe('lead broadcast to destination vendors', () => {
  const vendorIds: string[] = []
  const userEmails: string[] = []
  const customerEmails: string[] = []
  const enquiryIds: string[] = []
  let pkg: PackageFixture
  let elsewherePkg: PackageFixture
  let emptyPkg: PackageFixture
  let packageSlug = ''
  let alpha: PartnerFixture
  let beta: PartnerFixture
  let gamma: PartnerFixture
  let alphaStaffAuth: AuthHeader = { Authorization: '' }
  let alphaManagerAuth: AuthHeader = { Authorization: '' }
  let ineligibleVendorIds: string[] = []
  let originalCutoffDays = 3

  const vendorEmailOf = async (vendorId: string) => {
    const [vendor] = await db.select({ email: vendors.email }).from(vendors).where(eq(vendors.id, vendorId))
    if (!vendor) throw new Error('Vendor missing')
    return vendor.email
  }

  const createMemberUser = async (label: string, vendorId: string, role: 'vendor_admin' | 'vendor_manager' | 'staff') => {
    const email = `lo.${label}.${runId}@example.com`
    userEmails.push(email)
    const user = await createUserFixture(email, `Partner ${label}`)
    await createVendorMemberFixture({ vendorId, email, userId: user.userId, role })
    return { email, auth: await asVendor({ userId: user.userId, email }) }
  }

  const createPartner = async (label: string): Promise<PartnerFixture> => {
    const vendor = await createVendorFixture()
    vendorIds.push(vendor.vendorId)
    await addVendorTerritory(vendor.vendorId, pkg.destinationId)
    const admin = await createMemberUser(`${label}.admin`, vendor.vendorId, 'vendor_admin')
    return {
      vendorId: vendor.vendorId,
      businessName: vendor.businessName,
      vendorEmail: await vendorEmailOf(vendor.vendorId),
      recipients: [await vendorEmailOf(vendor.vendorId), admin.email],
      adminAuth: admin.auth,
    }
  }

  const createIneligibleVendor = async (options: Parameters<typeof createVendorFixture>[0], destinationId: string) => {
    const vendor = await createVendorFixture(options)
    vendorIds.push(vendor.vendorId)
    await addVendorTerritory(vendor.vendorId, destinationId)
    return vendor.vendorId
  }

  const newCustomerEmail = (label: string) => {
    const email = `lo.customer.${label}.${runId}@example.com`
    customerEmails.push(email)
    return email
  }

  const insertLead = async (values: Partial<InsertEnquiry> = {}) => {
    const [created] = await db
      .insert(enquiries)
      .values({
        reference: `KT-LO-${uuidv7().slice(-10)}`,
        source: 'package_booking',
        packageId: pkg.packageId,
        packageTitleSnapshot: 'Fixture Kerala Escape',
        destinationId: pkg.destinationId,
        customerName: 'Ravi Kumar',
        customerEmail: newCustomerEmail(uuidv7().slice(-6)),
        phone: '9876543210',
        travelDate: futureDate,
        travellers: 2,
        message: 'Window seats please',
        status: 'new',
        ...values,
      })
      .returning()
    if (!created) throw new Error('Failed to insert lead')
    enquiryIds.push(created.id)
    return created
  }

  const insertOwnedLead = async (owner: PartnerFixture, values: Partial<InsertEnquiry> = {}) => {
    const lead = await insertLead({
      status: 'in_progress',
      vendorLeadStatus: 'accepted',
      assignedVendorId: owner.vendorId,
      vendorAssignedAt: new Date(),
      ...values,
    })
    await db.insert(enquiryVendorOffers).values({ enquiryId: lead.id, vendorId: owner.vendorId, status: 'accepted', respondedAt: new Date() })
    return lead
  }

  const insertOpenLead = async (partners: readonly PartnerFixture[]) => {
    const lead = await insertLead({ vendorLeadStatus: 'sent_to_vendor' })
    const status: EnquiryVendorOfferStatus = 'open'
    await db
      .insert(enquiryVendorOffers)
      .values(partners.map((partner) => ({ enquiryId: lead.id, vendorId: partner.vendorId, status })))
    return lead
  }

  const createPublicLead = async (label: string) => {
    const res = await request
      .post('/api/v1/enquiries')
      .set(asGuest())
      .send({
        packageSlug,
        travellers: 2,
        travelDate: futureDate,
        customerName: 'Meera Nair',
        customerEmail: newCustomerEmail(label),
        phoneCountryCode: '+91',
        phone: uniquePhone(),
        redeemLoyaltyPoints: false,
      })
    expect(res.status).toBe(201)
    enquiryIds.push(res.body.data.id)
    return { id: String(res.body.data.id), reference: String(res.body.data.reference), token: String(res.body.data.followUpToken) }
  }

  const finishBookingForm = (lead: { reference: string; token: string }) =>
    request.patch(`/api/v1/enquiries/${lead.reference}`).set(asGuest()).send({
      followUpToken: lead.token,
      travellers: 2,
      adults: 2,
      children: 0,
      durationPreference: '5_6_days',
      travelMode: 'flights',
      itineraryStyle: 'balanced',
    })

  const offerStatuses = async (enquiryId: string) => {
    const rows = await db
      .select({ vendorId: enquiryVendorOffers.vendorId, status: enquiryVendorOffers.status })
      .from(enquiryVendorOffers)
      .where(eq(enquiryVendorOffers.enquiryId, enquiryId))
    return new Map<string, EnquiryVendorOfferStatus>(rows.map((row) => [row.vendorId, row.status]))
  }

  const loadEnquiry = async (id: string) => {
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id))
    if (!row) throw new Error('Enquiry missing')
    return row
  }

  const emailsFor = async (template: string, reference: string) => {
    const rows = await db
      .select({ toEmail: emailOutbox.toEmail, payload: emailOutbox.payload })
      .from(emailOutbox)
      .where(and(eq(emailOutbox.template, template), sql`${emailOutbox.payload}->>'enquiryReference' = ${reference}`))
    return rows
  }

  const recipientsFor = async (template: string, reference: string) =>
    (await emailsFor(template, reference)).map((row) => row.toEmail).sort()

  const partnerRecipients = (...partners: PartnerFixture[]) =>
    partners.flatMap((partner) => partner.recipients).sort()

  const adminNotificationTitles = async (entityId: string) =>
    (
      await db.select().from(adminNotifications).where(eq(adminNotifications.entityId, entityId)).orderBy(desc(adminNotifications.createdAt))
    ).map((notice) => notice.title)

  const vendorNotificationTitles = async (vendorId: string, entityId: string) =>
    (
      await db
        .select()
        .from(vendorNotifications)
        .where(and(eq(vendorNotifications.vendorId, vendorId), eq(vendorNotifications.entityId, entityId)))
        .orderBy(desc(vendorNotifications.createdAt))
    ).map((notice) => notice.title)

  const portalLead = (auth: AuthHeader, enquiryId: string) => request.get(`/api/v1/vendor/leads/${enquiryId}`).set(auth)

  const broadcast = async (enquiryId: string) =>
    request.post(`/api/v1/admin/enquiries/${enquiryId}/vendor-broadcast`).set(await asAdmin())

  const customerUserIds = new Map<string, string>()

  const customerStatusOf = async (customerEmail: string, reference: string) => {
    const userId = customerUserIds.get(customerEmail) ?? uuidv7()
    customerUserIds.set(customerEmail, userId)
    const auth = await asCustomer({ userId, email: customerEmail })
    const res = await request.get(`/api/v1/me/bookings/${reference}`).set(auth)
    expect(res.status).toBe(200)
    return String(res.body.data.status)
  }

  beforeAll(async () => {
    await installTestJwks()
    pkg = await createPackageFixture()
    elsewherePkg = await createPackageFixture()
    emptyPkg = await createPackageFixture()
    const [packageRow] = await db.select({ slug: tourPackages.slug }).from(tourPackages).where(eq(tourPackages.id, pkg.packageId))
    packageSlug = packageRow?.slug ?? ''

    alpha = await createPartner('alpha')
    beta = await createPartner('beta')
    gamma = await createPartner('gamma')
    alphaStaffAuth = (await createMemberUser('alpha.staff', alpha.vendorId, 'staff')).auth
    const alphaManager = await createMemberUser('alpha.manager', alpha.vendorId, 'vendor_manager')
    alphaManagerAuth = alphaManager.auth
    alpha.recipients.push(alphaManager.email)
    await createVendorMemberFixture({ vendorId: alpha.vendorId, email: alpha.vendorEmail.toUpperCase(), role: 'vendor_manager' })
    await createVendorMemberFixture({
      vendorId: alpha.vendorId,
      email: `lo.alpha.invited.${runId}@example.com`,
      role: 'vendor_manager',
      status: 'invited',
    })

    ineligibleVendorIds = [
      await createIneligibleVendor({ status: 'pending_approval' }, pkg.destinationId),
      await createIneligibleVendor({ portalAccess: false }, pkg.destinationId),
      await createIneligibleVendor({}, elsewherePkg.destinationId),
    ]

    const [settings] = await db
      .select({ vendorCancelCutoffDays: systemSettings.vendorCancelCutoffDays })
      .from(systemSettings)
      .where(eq(systemSettings.id, 1))
    originalCutoffDays = settings?.vendorCancelCutoffDays ?? 3
    await db.update(systemSettings).set({ vendorCancelCutoffDays: 3 }).where(eq(systemSettings.id, 1))
  })

  afterAll(async () => {
    await db.update(systemSettings).set({ vendorCancelCutoffDays: originalCutoffDays }).where(eq(systemSettings.id, 1))
    if (enquiryIds.length > 0) {
      await db.delete(adminNotifications).where(inArray(adminNotifications.entityId, enquiryIds))
      await db.delete(enquiries).where(inArray(enquiries.id, enquiryIds))
    }
    const vendorEmails = [alpha, beta, gamma].map((partner) => partner.vendorEmail)
    await db.delete(emailOutbox).where(inArray(emailOutbox.toEmail, [...vendorEmails, ...userEmails, ...customerEmails]))
    await removeVendorFixtures(vendorIds, userEmails)
    await pkg.cleanup()
    await elsewherePkg.cleanup()
    await emptyPkg.cleanup()
    restoreDefaultJwks()
  })

  describe('automatic offer when the booking form is finished', () => {
    it('never offers a lead that stopped at step 1 or a callback request', async () => {
      const lead = await createPublicLead('step1')
      const contactOnly = await request
        .patch(`/api/v1/enquiries/${lead.reference}`)
        .set(asGuest())
        .send({ followUpToken: lead.token, customerName: 'Meera N' })
      expect(contactOnly.status).toBe(200)
      expect((await offerStatuses(lead.id)).size).toBe(0)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')

      const callback = await request
        .post('/api/v1/callback-requests')
        .set(asGuest())
        .send({ customerName: 'Callback Guest', customerEmail: newCustomerEmail('callback'), phone: uniquePhone(), packageSlug })
      expect(callback.status).toBe(201)
      enquiryIds.push(callback.body.data.id)
      expect((await offerStatuses(callback.body.data.id)).size).toBe(0)
    })

    it('offers the lead to every eligible destination vendor once, with emails and notifications', async () => {
      const lead = await createPublicLead('step4')
      expect((await finishBookingForm(lead)).status).toBe(200)

      const offers = await offerStatuses(lead.id)
      expect([...offers.keys()].sort()).toEqual([alpha.vendorId, beta.vendorId, gamma.vendorId].sort())
      expect([...offers.values()].every((status) => status === 'open')).toBe(true)
      for (const vendorId of ineligibleVendorIds) {
        expect(offers.has(vendorId)).toBe(false)
      }
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('sent_to_vendor')

      const offered = await emailsFor('vendor_lead_offered', lead.reference)
      expect(offered.map((row) => row.toEmail).sort()).toEqual(partnerRecipients(alpha, beta, gamma))
      for (const row of offered) {
        expect(row.payload).not.toHaveProperty('customerName')
        expect(row.payload).not.toHaveProperty('customerEmail')
        expect(row.payload).toMatchObject({ durationLabel: '5-6 days', travellers: 2 })
      }
      expect(await vendorNotificationTitles(beta.vendorId, lead.id)).toEqual(['New lead available'])
      const history = await db.select().from(enquiryStatusHistory).where(eq(enquiryStatusHistory.enquiryId, lead.id))
      expect(history.some((entry) => entry.note === 'Sent to 3 destination vendors')).toBe(true)

      expect((await finishBookingForm(lead)).status).toBe(200)
      expect((await emailsFor('vendor_lead_offered', lead.reference)).length).toBe(offered.length)
      expect((await offerStatuses(lead.id)).size).toBe(3)
    })

    it('does not offer a lead without a destination', async () => {
      const lead = await createPublicLead('nodest')
      await db.update(enquiries).set({ destinationId: null }).where(eq(enquiries.id, lead.id))
      expect((await finishBookingForm(lead)).status).toBe(200)
      expect((await offerStatuses(lead.id)).size).toBe(0)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
    })
  })

  describe('vendor responses', () => {
    it('hides the guest contact until a vendor accepts and lets exactly one of two racing vendors win', async () => {
      const lead = await insertLead()
      expect((await broadcast(lead.id)).status).toBe(200)

      const before = await portalLead(beta.adminAuth, lead.id)
      expect(before.body.data).toMatchObject({
        status: 'new',
        customerName: null,
        customerEmail: null,
        customerPhone: null,
        phoneCountryCode: null,
        message: null,
      })
      expect(before.body.data.responseDeadline).not.toBeNull()

      const [alphaRes, betaRes] = await Promise.all([
        request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(alpha.adminAuth).send({ decision: 'accepted' }),
        request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(beta.adminAuth).send({ decision: 'accepted' }),
      ])
      expect([alphaRes.status, betaRes.status].sort()).toEqual([200, 409])
      const [winner, loser, loserRes] =
        alphaRes.status === 200 ? [alpha, beta, betaRes] : [beta, alpha, alphaRes]
      expect(loserRes.body.error.message).toBe(LEAD_TAKEN_MESSAGE)

      const owned = await portalLead(winner.adminAuth, lead.id)
      expect(owned.body.data).toMatchObject({ status: 'accepted', customerName: 'Ravi Kumar', message: 'Window seats please' })
      expect(owned.body.data.responseDeadline).toBeNull()
      const lost = await portalLead(loser.adminAuth, lead.id)
      expect(lost.body.data).toMatchObject({ status: 'taken', customerName: null, customerEmail: null })
      expect((await portalLead(gamma.adminAuth, lead.id)).body.data.status).toBe('taken')

      const enquiry = await loadEnquiry(lead.id)
      expect(enquiry).toMatchObject({ assignedVendorId: winner.vendorId, vendorLeadStatus: 'accepted', status: 'in_progress' })
      expect(enquiry.vendorAssignedAt).not.toBeNull()
      const offers = await offerStatuses(lead.id)
      expect(offers.get(winner.vendorId)).toBe('accepted')
      expect(offers.get(loser.vendorId)).toBe('closed')
      expect(offers.get(gamma.vendorId)).toBe('closed')
      expect(await customerStatusOf(enquiry.customerEmail ?? '', enquiry.reference)).toBe('Confirmed')

      const declineAfter = await request
        .put(`/api/v1/vendor/leads/${lead.id}/response`)
        .set(gamma.adminAuth)
        .send({ decision: 'declined', note: 'Too late now' })
      expect(declineAfter.status).toBe(409)
    })

    it('keeps the lead with vendors until the last open offer is declined', async () => {
      const lead = await insertLead()
      await broadcast(lead.id)
      const decline = (partner: PartnerFixture) =>
        request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(partner.adminAuth).send({ decision: 'declined', note: 'Fully booked' })

      expect((await decline(alpha)).body.data).toMatchObject({ status: 'rejected', rejectionReason: 'Fully booked' })
      expect((await decline(beta)).status).toBe(200)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('sent_to_vendor')
      expect(await adminNotificationTitles(lead.id)).not.toContain(`No destination vendor took lead ${lead.reference}`)

      expect((await decline(gamma)).status).toBe(200)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect(await adminNotificationTitles(lead.id)).toContain(`No destination vendor took lead ${lead.reference}`)
      expect(await customerStatusOf(lead.customerEmail ?? '', lead.reference)).toBe('Pending')
    })
  })

  describe('admin broadcast', () => {
    it('sends the lead to destination vendors and reports them in the admin views', async () => {
      const lead = await insertLead()
      const res = await broadcast(lead.id)
      expect(res.status).toBe(200)
      expect(res.body.data).toEqual({ vendorLeadStatus: 'sent_to_vendor', sentCount: 3 })
      expect(await recipientsFor('vendor_lead_offered', lead.reference)).toEqual(partnerRecipients(alpha, beta, gamma))
      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, lead.id), eq(auditLogs.action, 'enquiry.vendor_broadcast')))
      expect(audit?.changes).toMatchObject({ sentCount: 3 })

      await request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(gamma.adminAuth).send({ decision: 'declined', note: 'No guides free' })

      const admin = await asAdmin()
      const detail = await request.get(`/api/v1/admin/enquiries/${lead.id}`).set(admin)
      expect(detail.status).toBe(200)
      expect(detail.body.data).toMatchObject({ vendorLeadStatus: 'sent_to_vendor', openOfferCount: 2, assignedVendorName: null })
      expect(detail.body.data.vendorOffers).toHaveLength(3)
      expect(detail.body.data.vendorOffers[0]).toMatchObject({
        vendorId: gamma.vendorId,
        vendorName: gamma.businessName,
        status: 'declined',
        note: 'No guides free',
      })

      const list = await request.get(`/api/v1/admin/enquiries?q=${lead.reference}`).set(admin)
      expect(list.body.data[0]).toMatchObject({ id: lead.id, openOfferCount: 2, assignedVendorName: null })
    })

    it('refuses owned and closed leads, and leads without a destination', async () => {
      const owned = await insertOwnedLead(alpha)
      expect((await broadcast(owned.id)).status).toBe(409)
      const cancelled = await insertLead({ status: 'cancelled', cancelReason: 'Plans changed' })
      expect((await broadcast(cancelled.id)).status).toBe(409)
      const noDestination = await insertLead({ destinationId: null })
      expect((await broadcast(noDestination.id)).status).toBe(400)
    })

    it('leaves the lead unassigned when no vendor is eligible', async () => {
      const lead = await insertLead({ destinationId: emptyPkg.destinationId })
      const res = await broadcast(lead.id)
      expect(res.status).toBe(200)
      expect(res.body.data).toEqual({ vendorLeadStatus: 'unassigned', sentCount: 0 })
    })

    it('closes open offers when admin cancels the enquiry', async () => {
      const lead = await insertLead()
      await broadcast(lead.id)
      const res = await request
        .patch(`/api/v1/admin/enquiries/${lead.id}/status`)
        .set(await asAdmin())
        .send({ status: 'cancelled', cancelReason: 'Customer changed plans' })
      expect(res.status).toBe(200)
      expect([...(await offerStatuses(lead.id)).values()].every((status) => status === 'closed')).toBe(true)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect((await portalLead(beta.adminAuth, lead.id)).body.data.status).toBe('closed')
    })
  })

  describe('admin closing and deleting leads', () => {
    const setStatus = async (enquiryId: string, status: string, cancelReason?: string) =>
      request
        .patch(`/api/v1/admin/enquiries/${enquiryId}/status`)
        .set(await asAdmin())
        .send(cancelReason ? { status, cancelReason } : { status })

    const portalLeadIds = async (auth: AuthHeader, status: string) => {
      const res = await request.get(`/api/v1/vendor/leads?status=${status}&limit=100`).set(auth)
      expect(res.status).toBe(200)
      return res.body.data.map((lead: { id: string }) => lead.id)
    }

    it('closes open offers when admin confirms or completes a lead no partner took', async () => {
      const lead = await insertLead({ status: 'in_progress' })
      await broadcast(lead.id)
      expect((await setStatus(lead.id, 'confirmed')).status).toBe(200)
      expect([...(await offerStatuses(lead.id)).values()].every((status) => status === 'closed')).toBe(true)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect((await portalLead(beta.adminAuth, lead.id)).body.data.status).toBe('closed')

      const confirmedLead = await insertLead({ status: 'confirmed', confirmedAt: new Date() })
      await broadcast(confirmedLead.id)
      expect((await loadEnquiry(confirmedLead.id)).vendorLeadStatus).toBe('sent_to_vendor')
      expect((await setStatus(confirmedLead.id, 'completed')).status).toBe(200)
      expect([...(await offerStatuses(confirmedLead.id)).values()].every((status) => status === 'closed')).toBe(true)
      expect((await loadEnquiry(confirmedLead.id)).vendorLeadStatus).toBe('unassigned')
    })

    it('keeps the partner on a lead admin confirms', async () => {
      const lead = await insertOwnedLead(alpha)
      expect((await setStatus(lead.id, 'confirmed')).status).toBe(200)
      expect(await loadEnquiry(lead.id)).toMatchObject({ vendorLeadStatus: 'accepted', assignedVendorId: alpha.vendorId })
      expect((await offerStatuses(lead.id)).get(alpha.vendorId)).toBe('accepted')
      expect((await portalLead(alpha.adminAuth, lead.id)).body.data.status).toBe('converted')
    })

    it('shows an owned lead admin cancelled as closed, with no convert or cancel action', async () => {
      const lead = await insertOwnedLead(alpha)
      expect((await setStatus(lead.id, 'cancelled', 'Customer changed plans')).status).toBe(200)
      const detail = await portalLead(alpha.adminAuth, lead.id)
      expect(detail.body.data).toMatchObject({ status: 'closed', canCancel: false, customerName: null })
      expect(await portalLeadIds(alpha.adminAuth, 'closed')).toContain(lead.id)
      expect(await portalLeadIds(alpha.adminAuth, 'accepted')).not.toContain(lead.id)
      expect(await portalLeadIds(alpha.adminAuth, 'converted')).not.toContain(lead.id)
      expect((await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(alpha.adminAuth).send({})).status).toBe(409)
    })

    it('removes the partner and tells them when admin deletes an owned lead', async () => {
      const lead = await insertOwnedLead(alpha)
      const res = await request.delete(`/api/v1/admin/enquiries/${lead.id}`).set(await asAdmin())
      expect(res.status).toBe(200)
      expect(await loadEnquiry(lead.id)).toMatchObject({
        assignedVendorId: null,
        vendorLeadStatus: 'unassigned',
        vendorAssignedAt: null,
      })
      expect((await offerStatuses(lead.id)).get(alpha.vendorId)).toBe('removed')
      expect(await recipientsFor('vendor_lead_removed', lead.reference)).toEqual(partnerRecipients(alpha))
      expect(await vendorNotificationTitles(alpha.vendorId, lead.id)).toContain('Trip moved')
      expect((await portalLead(alpha.adminAuth, lead.id)).status).toBe(404)
    })

    it('closes every open offer when admin deletes a lead still with vendors', async () => {
      const lead = await insertOpenLead([alpha, beta])
      const res = await request.delete(`/api/v1/admin/enquiries/${lead.id}`).set(await asAdmin())
      expect(res.status).toBe(200)
      const offers = await offerStatuses(lead.id)
      expect([offers.get(alpha.vendorId), offers.get(beta.vendorId)]).toEqual(['closed', 'closed'])
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect(await recipientsFor('vendor_lead_removed', lead.reference)).toEqual([])
    })
  })

  describe('admin assignment', () => {
    it('gives the lead to a vendor at once, reassigns it and removes the partner', async () => {
      const lead = await insertLead()
      await broadcast(lead.id)
      const admin = await asAdmin()
      const assign = (vendorId: string | null) =>
        request.put(`/api/v1/admin/enquiries/${lead.id}/vendor-assignment`).set(admin).send({ vendorId, note: 'Called the partner' })
      const customerEmailsBefore = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, lead.customerEmail ?? ''))

      const first = await assign(alpha.vendorId)
      expect(first.status).toBe(200)
      expect(first.body.data).toEqual({
        id: lead.id,
        assignedVendorId: alpha.vendorId,
        vendorLeadStatus: 'accepted',
        vendorCollectionReset: false,
      })
      expect(await loadEnquiry(lead.id)).toMatchObject({ status: 'in_progress', assignedVendorId: alpha.vendorId })
      let offers = await offerStatuses(lead.id)
      expect([offers.get(alpha.vendorId), offers.get(beta.vendorId), offers.get(gamma.vendorId)]).toEqual(['accepted', 'closed', 'closed'])
      expect(await recipientsFor('vendor_lead_assigned', lead.reference)).toEqual(partnerRecipients(alpha))
      expect((await portalLead(alpha.adminAuth, lead.id)).body.data).toMatchObject({ status: 'accepted', customerName: 'Ravi Kumar' })
      expect((await portalLead(beta.adminAuth, lead.id)).body.data.status).toBe('taken')

      const second = await assign(beta.vendorId)
      expect(second.body.data).toMatchObject({ assignedVendorId: beta.vendorId, vendorLeadStatus: 'accepted' })
      offers = await offerStatuses(lead.id)
      expect([offers.get(alpha.vendorId), offers.get(beta.vendorId)]).toEqual(['removed', 'accepted'])
      expect(await recipientsFor('vendor_lead_removed', lead.reference)).toEqual(partnerRecipients(alpha))
      expect(await recipientsFor('vendor_lead_assigned', lead.reference)).toEqual(partnerRecipients(alpha, beta))
      expect(await vendorNotificationTitles(alpha.vendorId, lead.id)).toContain('Trip moved')
      expect((await portalLead(alpha.adminAuth, lead.id)).body.data).toMatchObject({ status: 'reassigned', customerName: null })

      const removed = await assign(null)
      expect(removed.body.data).toEqual({
        id: lead.id,
        assignedVendorId: null,
        vendorLeadStatus: 'unassigned',
        vendorCollectionReset: false,
      })
      expect(await loadEnquiry(lead.id)).toMatchObject({ status: 'in_progress', assignedVendorId: null, vendorLeadStatus: 'unassigned' })
      expect((await offerStatuses(lead.id)).get(beta.vendorId)).toBe('removed')
      expect(await recipientsFor('vendor_lead_removed', lead.reference)).toEqual(partnerRecipients(alpha, beta))

      const customerEmailsAfter = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, lead.customerEmail ?? ''))
      expect(customerEmailsAfter).toHaveLength(customerEmailsBefore.length)
    })

    it('turns vendor collection off when admin reassigns or removes the partner, but not on the first assignment', async () => {
      const lead = await insertLead({ vendorCollectionAllowed: true, finalPricePaise: 100_000 })
      await db.insert(enquiryPaymentPlanItems).values([
        { enquiryId: lead.id, sortOrder: 0, label: 'Advance', amountPaise: 40_000, dueOn: 'trip_start', collector: 'vendor' },
        { enquiryId: lead.id, sortOrder: 1, label: 'Balance', amountPaise: 60_000, dueOn: 'trip_end', collector: 'agency' },
      ])
      const admin = await asAdmin()
      const assign = (vendorId: string | null) =>
        request.put(`/api/v1/admin/enquiries/${lead.id}/vendor-assignment`).set(admin).send({ vendorId })
      const collectorsOf = async () =>
        (
          await db
            .select({ collector: enquiryPaymentPlanItems.collector })
            .from(enquiryPaymentPlanItems)
            .where(eq(enquiryPaymentPlanItems.enquiryId, lead.id))
            .orderBy(enquiryPaymentPlanItems.sortOrder)
        ).map((item) => item.collector)

      const first = await assign(alpha.vendorId)
      expect(first.body.data.vendorCollectionReset).toBe(false)
      expect((await loadEnquiry(lead.id)).vendorCollectionAllowed).toBe(true)
      expect(await collectorsOf()).toEqual(['vendor', 'agency'])

      const reassigned = await assign(beta.vendorId)
      expect(reassigned.body.data.vendorCollectionReset).toBe(true)
      expect((await loadEnquiry(lead.id)).vendorCollectionAllowed).toBe(false)
      expect(await collectorsOf()).toEqual(['agency', 'agency'])
      const [history] = await db
        .select({ note: enquiryStatusHistory.note })
        .from(enquiryStatusHistory)
        .where(and(eq(enquiryStatusHistory.enquiryId, lead.id), like(enquiryStatusHistory.note, 'Reassigned%')))
      expect(history?.note).toContain('Vendor payment collection has been turned off. 1 vendor payment plan part moved to the agency.')

      await db.update(enquiries).set({ vendorCollectionAllowed: true }).where(eq(enquiries.id, lead.id))
      const removed = await assign(null)
      expect(removed.body.data.vendorCollectionReset).toBe(true)
      expect((await loadEnquiry(lead.id)).vendorCollectionAllowed).toBe(false)
    })
  })

  describe('vendor cancellation', () => {
    const cancel = (auth: AuthHeader, enquiryId: string, reason: string) =>
      request.post(`/api/v1/vendor/leads/${enquiryId}/cancel`).set(auth).send({ reason })

    it('cancels a confirmed trip, sends it back to pending and reopens it to the other vendors', async () => {
      const lead = await insertLead()
      await broadcast(lead.id)
      await request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(alpha.adminAuth).send({ decision: 'accepted' })
      const converted = await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(alpha.adminAuth).send({})
      expect(converted.status).toBe(200)
      expect(await customerStatusOf(lead.customerEmail ?? '', lead.reference)).toBe('Confirmed')
      const offeredBefore = (await emailsFor('vendor_lead_offered', lead.reference)).length

      const owned = await portalLead(alpha.adminAuth, lead.id)
      expect(owned.body.data).toMatchObject({
        status: 'converted',
        canCancel: true,
        cancelUntil: addDaysToIsoDate(futureDate, -4),
        cancelBlockedReason: null,
      })

      expect((await cancel(alphaStaffAuth, lead.id, 'Our bus broke down')).status).toBe(403)
      expect((await cancel(beta.adminAuth, lead.id, 'Our bus broke down')).status).toBe(409)
      expect((await cancel(alpha.adminAuth, lead.id, 'no')).status).toBe(400)

      const res = await cancel(alphaManagerAuth, lead.id, 'Our bus broke down')
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        status: 'cancelled',
        cancelReason: 'Our bus broke down',
        canCancel: false,
        cancelUntil: null,
        customerName: null,
      })

      const enquiry = await loadEnquiry(lead.id)
      expect(enquiry).toMatchObject({
        status: 'pending',
        confirmedAt: null,
        assignedVendorId: null,
        vendorLeadStatus: 'sent_to_vendor',
        vendorCoordinatorName: null,
      })
      const offers = await offerStatuses(lead.id)
      expect([offers.get(alpha.vendorId), offers.get(beta.vendorId), offers.get(gamma.vendorId)]).toEqual(['cancelled', 'open', 'open'])
      const offered = await emailsFor('vendor_lead_offered', lead.reference)
      expect(offered.length - offeredBefore).toBe(partnerRecipients(beta, gamma).length)
      expect((await portalLead(beta.adminAuth, lead.id)).body.data.status).toBe('new')

      const history = await db.select().from(enquiryStatusHistory).where(eq(enquiryStatusHistory.enquiryId, lead.id))
      const cancelEntry = history.find((entry) => entry.note === `Cancelled by ${alpha.businessName}: Our bus broke down`)
      expect(cancelEntry).toMatchObject({ fromStatus: 'confirmed', toStatus: 'pending', actorType: 'vendor' })
      expect(history.some((entry) => entry.note === 'Reopened to 2 destination vendors')).toBe(true)
      expect(await adminNotificationTitles(lead.id)).toContain('Vendor cancelled a trip')
      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, lead.id), eq(auditLogs.action, 'enquiry.vendor_cancel')))
      expect(audit?.actorType).toBe('vendor_member')
      expect(await customerStatusOf(lead.customerEmail ?? '', lead.reference)).toBe('Pending')

      const again = await broadcast(lead.id)
      expect(again.body.data).toEqual({ vendorLeadStatus: 'sent_to_vendor', sentCount: 2 })
      expect((await offerStatuses(lead.id)).get(alpha.vendorId)).toBe('cancelled')
    })

    it('allows cancelling until the cut-off and refuses it from the day after', async () => {
      const inWindow = await insertOwnedLead(alpha, { travelDate: addDaysToIsoDate(today, 4) })
      const view = await portalLead(alpha.adminAuth, inWindow.id)
      expect(view.body.data).toMatchObject({ canCancel: true, cancelUntil: today })

      const closed = await insertOwnedLead(alpha, { travelDate: addDaysToIsoDate(today, 3) })
      const closedView = await portalLead(alpha.adminAuth, closed.id)
      expect(closedView.body.data).toMatchObject({ canCancel: false, cancelUntil: addDaysToIsoDate(today, -1) })
      expect(closedView.body.data.cancelBlockedReason).toStartWith('The cancellation window closed on')
      const refused = await cancel(alpha.adminAuth, closed.id, 'Driver unavailable')
      expect(refused.status).toBe(409)
      expect(refused.body.error.message).toMatch(/^The cancellation window closed on .+\. Call KrikoTrip to cancel this trip\.$/)

      expect((await cancel(alpha.adminAuth, inWindow.id, 'Driver unavailable')).status).toBe(200)
    })

    it('refuses to cancel a trip with customer payments the vendor recorded', async () => {
      const lead = await insertOwnedLead(alpha)
      await db.insert(enquiryPayments).values({
        enquiryId: lead.id,
        receiptNumber: `RCPT-LO-${uuidv7().slice(-10)}`,
        kind: 'payment',
        amountPaise: 50_000,
        method: 'cash',
        receivedAt: new Date(),
        party: 'vendor',
        vendorId: alpha.vendorId,
        handledByName: 'Partner Desk',
        status: 'confirmed',
        recordedByRole: 'vendor_member',
        editableUntil: new Date(),
      })
      const blockedView = (await portalLead(alpha.adminAuth, lead.id)).body.data
      expect(blockedView.canCancel).toBe(false)
      expect(blockedView.cancelBlockedReason).toBe(VENDOR_PAYMENTS_RECORDED_MESSAGE)
      const res = await cancel(alpha.adminAuth, lead.id, 'Hotel overbooked')
      expect(res.status).toBe(409)
      expect(res.body.error.message).toBe(VENDOR_PAYMENTS_RECORDED_MESSAGE)
    })

    it('turns vendor collection off and moves vendor payment parts to the agency', async () => {
      const lead = await insertOwnedLead(alpha, { vendorCollectionAllowed: true, finalPricePaise: 100_000 })
      await db.insert(enquiryPaymentPlanItems).values([
        { enquiryId: lead.id, sortOrder: 0, label: 'Advance', amountPaise: 40_000, dueOn: 'trip_start', collector: 'vendor' },
        { enquiryId: lead.id, sortOrder: 1, label: 'Balance', amountPaise: 60_000, dueOn: 'trip_end', collector: 'agency' },
      ])

      expect((await cancel(alpha.adminAuth, lead.id, 'Hotel overbooked')).status).toBe(200)

      expect((await loadEnquiry(lead.id)).vendorCollectionAllowed).toBe(false)
      const planItems = await db
        .select({ collector: enquiryPaymentPlanItems.collector })
        .from(enquiryPaymentPlanItems)
        .where(eq(enquiryPaymentPlanItems.enquiryId, lead.id))
      expect(planItems.map((item) => item.collector)).toEqual(['agency', 'agency'])
      const [notice] = await db
        .select({ body: adminNotifications.body })
        .from(adminNotifications)
        .where(and(eq(adminNotifications.entityId, lead.id), eq(adminNotifications.title, 'Vendor cancelled a trip')))
      expect(notice?.body).toContain('Vendor payment collection has been turned off. 1 vendor payment plan part moved to the agency.')
    })
  })

  describe('vendors that stop being eligible', () => {
    const noVendorTitle = (reference: string) => `No destination vendor took lead ${reference}`

    it('closes the offers of a suspended vendor and hands the lead back once no open offer is left', async () => {
      const delta = await createPartner('delta')
      const epsilon = await createPartner('epsilon')
      const lead = await insertOpenLead([delta, epsilon])

      const suspended = await request
        .patch(`/api/v1/admin/vendors/${delta.vendorId}/status`)
        .set(await asAdmin())
        .send({ status: 'suspended' })
      expect(suspended.status).toBe(200)
      let offers = await offerStatuses(lead.id)
      expect([offers.get(delta.vendorId), offers.get(epsilon.vendorId)]).toEqual(['closed', 'open'])
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('sent_to_vendor')
      expect(await adminNotificationTitles(lead.id)).not.toContain(noVendorTitle(lead.reference))

      const accessOff = await request
        .patch(`/api/v1/admin/vendors/${epsilon.vendorId}/portal-access`)
        .set(await asAdmin())
        .send({ portalAccess: false })
      expect(accessOff.status).toBe(200)
      offers = await offerStatuses(lead.id)
      expect(offers.get(epsilon.vendorId)).toBe('closed')
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect(await adminNotificationTitles(lead.id)).toContain(noVendorTitle(lead.reference))
      const history = await db.select().from(enquiryStatusHistory).where(eq(enquiryStatusHistory.enquiryId, lead.id))
      expect(history.some((entry) => entry.note === `Closed the offer to ${delta.businessName}: vendor status changed to suspended`)).toBe(true)

      const detail = await request.get(`/api/v1/admin/enquiries/${lead.id}`).set(await asAdmin())
      expect(detail.body.data.openOfferCount).toBe(0)
    })

    it('closes the offer of a vendor moved to another destination and keeps its other offers', async () => {
      const zeta = await createPartner('zeta')
      const movingLead = await insertOpenLead([zeta, alpha])
      const keptLead = await insertOpenLead([zeta])
      await db.update(enquiries).set({ destinationId: elsewherePkg.destinationId }).where(eq(enquiries.id, keptLead.id))

      const moved = await request
        .put(`/api/v1/admin/vendors/${zeta.vendorId}/territories`)
        .set(await asAdmin())
        .send({ destinationId: elsewherePkg.destinationId })
      expect(moved.status).toBe(200)
      const offers = await offerStatuses(movingLead.id)
      expect([offers.get(zeta.vendorId), offers.get(alpha.vendorId)]).toEqual(['closed', 'open'])
      expect((await loadEnquiry(movingLead.id)).vendorLeadStatus).toBe('sent_to_vendor')
      expect((await offerStatuses(keptLead.id)).get(zeta.vendorId)).toBe('open')

      const accept = await request
        .put(`/api/v1/vendor/leads/${movingLead.id}/response`)
        .set(zeta.adminAuth)
        .send({ decision: 'accepted' })
      expect(accept.status).toBe(409)
    })

    it('refuses acceptance from a vendor that no longer serves the destination', async () => {
      const eta = await createPartner('eta')
      const lead = await insertOpenLead([eta])
      await db.delete(vendorTerritories).where(eq(vendorTerritories.vendorId, eta.vendorId))

      const res = await request.put(`/api/v1/vendor/leads/${lead.id}/response`).set(eta.adminAuth).send({ decision: 'accepted' })
      expect(res.status).toBe(409)
      expect(res.body.error.message).toBe(LEAD_NO_LONGER_OPEN_MESSAGE)
      expect(await loadEnquiry(lead.id)).toMatchObject({ assignedVendorId: null, vendorLeadStatus: 'sent_to_vendor' })
    })

    it('closes the offers of a deleted vendor and hands the lead back to admin', async () => {
      const theta = await createPartner('theta')
      const lead = await insertOpenLead([theta])

      const deleted = await request.delete(`/api/v1/admin/vendors/${theta.vendorId}`).set(await asAdmin())
      expect(deleted.status).toBe(200)
      expect((await offerStatuses(lead.id)).get(theta.vendorId)).toBe('closed')
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')
      expect(await adminNotificationTitles(lead.id)).toContain(noVendorTitle(lead.reference))
    })

    it('leaves admin direct assignments out of the vendor response time', async () => {
      const iota = await createPartner('iota')
      const answered = await insertLead()
      const sentAt = new Date(Date.now() - 10 * 60 * 60 * 1000)
      await db.insert(enquiryVendorOffers).values({
        enquiryId: answered.id,
        vendorId: iota.vendorId,
        status: 'declined',
        sentAt,
        respondedAt: new Date(sentAt.getTime() + 10 * 60 * 60 * 1000),
      })
      const assigned = await insertLead()
      const assign = await request
        .put(`/api/v1/admin/enquiries/${assigned.id}/vendor-assignment`)
        .set(await asAdmin())
        .send({ vendorId: iota.vendorId })
      expect(assign.status).toBe(200)

      const me = await request.get('/api/v1/vendor/me').set(iota.adminAuth)
      expect(me.status).toBe(200)
      expect(me.body.data.vendor.averageResponseMinutes).toBe(600)
    })
  })
})
