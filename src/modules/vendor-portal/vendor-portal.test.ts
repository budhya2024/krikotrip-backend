import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import {
  adminNotifications,
  auditLogs,
  emailOutbox,
  enquiries,
  enquiryStatusHistory,
  enquiryVendorOffers,
  itineraryDays,
  tourPackages,
  vendorNotifications,
  type EnquiryVendorOfferStatus,
  type InsertEnquiry,
} from '@/db/schema'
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
import { asAdmin, asVendor, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'
import { businessDateOf, addDaysToIsoDate } from './vendor-portal.policy'

type AuthHeader = { Authorization: string }

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const customerEmail = `vp.customer.${runId}@example.com`
const today = businessDateOf(new Date())
const pastDate = addDaysToIsoDate(today, -2) ?? today
const futureDate = addDaysToIsoDate(today, 30) ?? today

const forbiddenLeadKeys = [
  'markupPercent',
  'taxPercent',
  'discountPaise',
  'finalPricePaise',
  'estimatePaise',
  'unitPricePaise',
  'agencyMarginPaise',
  'couponDiscountPaise',
  'loyaltyPointsReserved',
  'loyaltyDiscountPaise',
  'adminNotes',
  'ipHash',
  'amountPaidPaise',
  'paymentMode',
  'baseCostPaise',
]

describe('vendor portal API (M19-B3)', () => {
  const vendorIds: string[] = []
  const userEmails: string[] = []
  const enquiryIds: string[] = []
  let pkg: PackageFixture
  let vendorId = ''
  let otherVendorId = ''
  let adminAuth: AuthHeader = { Authorization: '' }
  let managerAuth: AuthHeader = { Authorization: '' }
  let staffAuth: AuthHeader = { Authorization: '' }
  let otherAuth: AuthHeader = { Authorization: '' }

  const createMember = async (label: string, targetVendorId: string, role: 'vendor_admin' | 'vendor_manager' | 'staff') => {
    const email = `vp.portal.${label}.${runId}@example.com`
    userEmails.push(email)
    const user = await createUserFixture(email, `Portal ${label}`)
    await createVendorMemberFixture({ vendorId: targetVendorId, email, userId: user.userId, role })
    return asVendor({ userId: user.userId, email })
  }

  let operationsUserId = ''
  const asOperations = () => asAdmin({ userId: operationsUserId })

  const insertLead = async (
    values: Partial<InsertEnquiry> = {},
    offers?: ReadonlyArray<{ vendorId: string; status: EnquiryVendorOfferStatus }>,
  ) => {
    const owned = values.vendorLeadStatus === 'accepted'
    const ownerId = owned ? values.assignedVendorId ?? vendorId : null
    const [created] = await db
      .insert(enquiries)
      .values({
        reference: `KT-VP-${uuidv7().slice(-10)}`,
        source: 'package_booking',
        packageId: pkg.packageId,
        packageTitleSnapshot: 'Fixture Kerala Escape',
        destinationId: pkg.destinationId,
        customerName: 'Asha Menon Rao',
        customerEmail,
        phone: '9876543210',
        travelDate: futureDate,
        travellers: 2,
        message: 'Vegetarian meals please',
        status: 'new',
        unitPricePaise: 1_000_000,
        estimatePaise: 2_000_000,
        finalPricePaise: 2_000_000,
        markupPercent: '10',
        adminNotes: 'Internal only',
        ipHash: 'hashed-ip',
        vendorLeadStatus: 'sent_to_vendor',
        ...values,
        assignedVendorId: ownerId,
        vendorAssignedAt: owned ? new Date() : null,
      })
      .returning({ id: enquiries.id, reference: enquiries.reference })
    if (!created) throw new Error('Failed to insert lead')
    enquiryIds.push(created.id)
    const defaultOffers =
      ownerId !== null
        ? [{ vendorId: ownerId, status: 'accepted' as const }]
        : values.vendorLeadStatus === 'unassigned'
          ? []
          : [{ vendorId, status: 'open' as const }]
    const leadOffers = offers ?? defaultOffers
    if (leadOffers.length > 0) {
      await db.insert(enquiryVendorOffers).values(leadOffers.map((offer) => ({ enquiryId: created.id, ...offer })))
    }
    return created
  }

  const vendorNotificationsFor = (targetVendorId: string, entityId: string) =>
    db
      .select()
      .from(vendorNotifications)
      .where(and(eq(vendorNotifications.vendorId, targetVendorId), eq(vendorNotifications.entityId, entityId)))
      .orderBy(desc(vendorNotifications.createdAt))

  const adminNotificationsFor = (entityId: string) =>
    db.select().from(adminNotifications).where(eq(adminNotifications.entityId, entityId)).orderBy(desc(adminNotifications.createdAt))

  const loadEnquiry = async (id: string) => {
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id))
    if (!row) throw new Error('Enquiry missing')
    return row
  }

  beforeAll(async () => {
    await installTestJwks()
    pkg = await createPackageFixture()
    await db
      .update(tourPackages)
      .set({ tripFacts: { transport: 'Private SUV' } })
      .where(eq(tourPackages.id, pkg.packageId))
    await db.insert(itineraryDays).values([
      { packageId: pkg.packageId, dayNumber: 1, title: 'Arrive in Kochi', description: 'Arrival' },
      { packageId: pkg.packageId, dayNumber: 2, title: 'Alleppey houseboat', description: 'Backwaters' },
    ])
    const operationsEmail = `vp.operations.${runId}@example.com`
    userEmails.push(operationsEmail)
    operationsUserId = (await createUserFixture(operationsEmail, 'Ops Desk')).userId
    vendorId = (await createVendorFixture()).vendorId
    otherVendorId = (await createVendorFixture()).vendorId
    vendorIds.push(vendorId, otherVendorId)
    await addVendorTerritory(vendorId, pkg.destinationId)
    adminAuth = await createMember('admin', vendorId, 'vendor_admin')
    managerAuth = await createMember('manager', vendorId, 'vendor_manager')
    staffAuth = await createMember('staff', vendorId, 'staff')
    otherAuth = await createMember('other', otherVendorId, 'vendor_admin')
  })

  afterAll(async () => {
    if (enquiryIds.length > 0) {
      await db.delete(adminNotifications).where(inArray(adminNotifications.entityId, enquiryIds))
      await db.delete(enquiryStatusHistory).where(inArray(enquiryStatusHistory.enquiryId, enquiryIds))
      await db.delete(enquiries).where(inArray(enquiries.id, enquiryIds))
    }
    await db.delete(adminNotifications).where(inArray(adminNotifications.entityId, vendorIds))
    await db.delete(emailOutbox).where(eq(emailOutbox.toEmail, customerEmail))
    await removeVendorFixtures(vendorIds, userEmails)
    await pkg.cleanup()
    restoreDefaultJwks()
  })

  describe('session and profile', () => {
    it('returns the member and vendor profile', async () => {
      const res = await request.get('/api/v1/vendor/me').set(managerAuth)
      expect(res.status).toBe(200)
      expect(res.body.data.member).toMatchObject({ role: 'vendor_manager', status: 'active' })
      expect(res.body.data.vendor).toMatchObject({
        id: vendorId,
        status: 'active',
        availability: 'available',
        availabilitySetting: 'available',
        averageResponseMinutes: null,
      })
    })

    it('lets only vendor admins edit the profile', async () => {
      const body = { availability: 'unavailable', gstNumber: '29ABCDE1234F1Z5', maxActiveBookings: 5 }
      expect((await request.patch('/api/v1/vendor/profile').set(staffAuth).send(body)).status).toBe(403)
      expect((await request.patch('/api/v1/vendor/profile').set(managerAuth).send(body)).status).toBe(403)
      const res = await request.patch('/api/v1/vendor/profile').set(adminAuth).send(body)
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ availability: 'unavailable', gstNumber: '29ABCDE1234F1Z5', maxActiveBookings: 5 })
      expect((await adminNotificationsFor(vendorId))[0]?.title).toBe('Vendor updated their profile')
      await request.patch('/api/v1/vendor/profile').set(adminAuth).send({ availability: 'available' })
    })
  })

  describe('leads', () => {
    let newLeadId = ''
    let otherLeadId = ''

    beforeAll(async () => {
      newLeadId = (await insertLead()).id
      otherLeadId = (await insertLead({}, [{ vendorId: otherVendorId, status: 'open' }])).id
    })

    it('redacts contact details and never returns pricing or internal fields before accept', async () => {
      const list = await request.get('/api/v1/vendor/leads?status=new').set(staffAuth)
      expect(list.status).toBe(200)
      expect(list.body.meta).toMatchObject({ page: 1, limit: 20 })
      const lead = list.body.data.find((item: { id: string }) => item.id === newLeadId)
      expect(lead).toMatchObject({
        status: 'new',
        customerName: null,
        customerEmail: null,
        customerPhone: null,
        phoneCountryCode: null,
        message: null,
        canCancel: false,
        cancelUntil: null,
        cancelReason: null,
        destination: expect.stringContaining('Fixture Destination'),
        packageCategory: 'luxury',
        returnDate: addDaysToIsoDate(futureDate, 2),
        source: 'website',
      })
      expect(lead.responseDeadline).not.toBeNull()
      for (const key of forbiddenLeadKeys) {
        expect(lead).not.toHaveProperty(key)
      }
      expect(list.body.data.some((item: { id: string }) => item.id === otherLeadId)).toBe(false)
    })

    it('returns 404 for another vendor lead', async () => {
      expect((await request.get(`/api/v1/vendor/leads/${otherLeadId}`).set(adminAuth)).status).toBe(404)
      expect((await request.post(`/api/v1/vendor/leads/${otherLeadId}/notes`).set(adminAuth).send({ body: 'Hello' })).status).toBe(404)
      expect(
        (await request.put(`/api/v1/vendor/leads/${otherLeadId}/response`).set(adminAuth).send({ decision: 'accepted' })).status,
      ).toBe(404)
      expect((await request.post(`/api/v1/vendor/leads/${otherLeadId}/convert`).set(adminAuth).send({})).status).toBe(404)
    })

    it('hides notes from vendors who do not own the lead', async () => {
      const admin = await asOperations()
      await request.post(`/api/v1/admin/enquiries/${newLeadId}/notes`).set(admin).send({ body: 'Hidden ops note', visibleToVendor: false })
      const early = await request.post(`/api/v1/admin/enquiries/${newLeadId}/notes`).set(admin).send({ body: 'Customer prefers a sea view' })
      expect(early.status).toBe(201)
      expect(early.body.data).toMatchObject({ role: 'operations', visibleToVendor: true })
      expect((await vendorNotificationsFor(vendorId, newLeadId)).some((notice) => notice.title === 'New note from operations')).toBe(false)

      const detail = await request.get(`/api/v1/vendor/leads/${newLeadId}`).set(staffAuth)
      expect(detail.body.data.notes).toEqual([])
      const vendorNote = await request.post(`/api/v1/vendor/leads/${newLeadId}/notes`).set(staffAuth).send({ body: 'Rooms on hold' })
      expect(vendorNote.status).toBe(409)
    })

    it('enforces roles and the decline reason on responses', async () => {
      expect(
        (await request.put(`/api/v1/vendor/leads/${newLeadId}/response`).set(staffAuth).send({ decision: 'accepted' })).status,
      ).toBe(403)
      expect(
        (await request.put(`/api/v1/vendor/leads/${newLeadId}/response`).set(managerAuth).send({ decision: 'declined', note: 'no' }))
          .status,
      ).toBe(400)
    })

    it('accepts a lead, reveals contact details and moves the enquiry to in progress', async () => {
      const res = await request
        .put(`/api/v1/vendor/leads/${newLeadId}/response`)
        .set(managerAuth)
        .send({ decision: 'accepted', note: 'Happy to host' })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        status: 'accepted',
        customerName: 'Asha Menon Rao',
        customerEmail,
        customerPhone: '9876543210',
        phoneCountryCode: '+91',
        message: 'Vegetarian meals please',
      })
      expect(res.body.data.respondedAt).not.toBeNull()

      const enquiry = await loadEnquiry(newLeadId)
      expect(enquiry.status).toBe('in_progress')
      const [history] = await db
        .select()
        .from(enquiryStatusHistory)
        .where(and(eq(enquiryStatusHistory.enquiryId, newLeadId), eq(enquiryStatusHistory.toStatus, 'in_progress')))
      expect(history?.actorType).toBe('vendor')
      expect((await adminNotificationsFor(newLeadId)).some((notice) => notice.title === 'Vendor accepted lead')).toBe(true)
      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, newLeadId), eq(auditLogs.action, 'enquiry.vendor_response')))
      expect(audit?.actorType).toBe('vendor_member')

      const again = await request.put(`/api/v1/vendor/leads/${newLeadId}/response`).set(managerAuth).send({ decision: 'accepted' })
      expect(again.status).toBe(409)
    })

    it('shares vendor-visible operations notes with the owner and accepts its notes', async () => {
      const admin = await asOperations()
      const visible = await request.post(`/api/v1/admin/enquiries/${newLeadId}/notes`).set(admin).send({ body: 'Pickup from Kochi airport' })
      expect(visible.status).toBe(201)

      const vendorNote = await request.post(`/api/v1/vendor/leads/${newLeadId}/notes`).set(staffAuth).send({ body: 'Rooms on hold' })
      expect(vendorNote.status).toBe(201)
      expect(vendorNote.body.data).toMatchObject({ role: 'vendor', authorName: 'Fixture Member', body: 'Rooms on hold' })

      const detail = await request.get(`/api/v1/vendor/leads/${newLeadId}`).set(staffAuth)
      expect(detail.status).toBe(200)
      expect(detail.body.data.notes.map((note: { body: string }) => note.body)).toEqual([
        'Customer prefers a sea view',
        'Pickup from Kochi airport',
        'Rooms on hold',
      ])

      const adminNotes = await request.get(`/api/v1/admin/enquiries/${newLeadId}/notes`).set(admin)
      expect(adminNotes.body.data).toHaveLength(4)

      const notices = await vendorNotificationsFor(vendorId, newLeadId)
      expect(notices.filter((notice) => notice.title === 'New note from operations')).toHaveLength(1)
      expect((await adminNotificationsFor(newLeadId)).some((notice) => notice.title === 'Vendor added a note')).toBe(true)
    })

    it('declines a lead with a reason and keeps contact details hidden', async () => {
      const lead = await insertLead()
      const res = await request
        .put(`/api/v1/vendor/leads/${lead.id}/response`)
        .set(adminAuth)
        .send({ decision: 'declined', note: 'Fully booked that week' })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ status: 'rejected', rejectionReason: 'Fully booked that week', customerEmail: null })
      const notices = await adminNotificationsFor(lead.id)
      expect(notices.some((notice) => notice.title === 'Vendor declined lead')).toBe(true)
      expect(notices.some((notice) => notice.title === `No destination vendor took lead ${lead.reference}`)).toBe(true)
      expect((await loadEnquiry(lead.id)).vendorLeadStatus).toBe('unassigned')

      const rejected = await request.get('/api/v1/vendor/leads?status=rejected').set(adminAuth)
      expect(rejected.body.data.some((item: { id: string }) => item.id === lead.id)).toBe(true)
    })
  })

  describe('convert to booking', () => {
    it('refuses staff and leads that are not accepted', async () => {
      const lead = await insertLead()
      expect((await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(staffAuth).send({})).status).toBe(403)
      const res = await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(managerAuth).send({})
      expect(res.status).toBe(409)
    })

    it('confirms an accepted lead through the enquiry transition and keeps an admin price', async () => {
      const lead = await insertLead({
        status: 'in_progress',
        vendorLeadStatus: 'accepted',
        finalPricePaise: 2_500_000,
        vendorPayoutPaise: 1_800_000,
      })
      const res = await request
        .post(`/api/v1/vendor/leads/${lead.id}/convert`)
        .set(managerAuth)
        .send({ coordinatorName: 'Joseph K', coordinatorPhone: '+91 90000 11111' })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        id: lead.id,
        tourStatus: 'upcoming',
        bookingValuePaise: 1_800_000,
        payoutStatus: 'pending',
        customerPaymentStatus: 'unpaid',
        coordinatorName: 'Joseph K',
        coordinatorPhone: '+91 90000 11111',
        transportMode: 'Private SUV',
        itinerarySummary: ['Arrive in Kochi', 'Alleppey houseboat'],
        customerName: 'Asha Menon Rao',
      })
      expect(res.body.data).not.toHaveProperty('finalPricePaise')

      const enquiry = await loadEnquiry(lead.id)
      expect(enquiry.status).toBe('confirmed')
      expect(enquiry.confirmedAt).not.toBeNull()
      expect(enquiry.finalPricePaise).toBe(2_500_000)
      const [history] = await db
        .select()
        .from(enquiryStatusHistory)
        .where(and(eq(enquiryStatusHistory.enquiryId, lead.id), eq(enquiryStatusHistory.toStatus, 'confirmed')))
      expect(history?.actorType).toBe('vendor')
      const [audit] = await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, lead.id), eq(auditLogs.action, 'enquiry.status_transition')))
      expect(audit?.actorType).toBe('vendor_member')
      const [notice] = await adminNotificationsFor(lead.id)
      expect(notice?.title).toBe('Vendor confirmed a booking')
      const queued = await db.select().from(emailOutbox).where(eq(emailOutbox.toEmail, customerEmail))
      expect(queued.some((email) => email.template === 'booking_confirmed_customer')).toBe(true)

      const converted = await request.get('/api/v1/vendor/leads?status=converted').set(staffAuth)
      expect(converted.body.data.some((item: { id: string }) => item.id === lead.id)).toBe(true)
      expect((await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(managerAuth).send({})).status).toBe(409)
    })

    it('fills a missing final price from the customer estimate and asks admin to review', async () => {
      const lead = await insertLead({
        status: 'in_progress',
        vendorLeadStatus: 'accepted',
        travellers: 3,
        finalPricePaise: null,
        couponDiscountPaise: 50_000,
        loyaltyDiscountPaise: 20_000,
      })
      const res = await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(adminAuth).send({})
      expect(res.status).toBe(200)
      expect(res.body.data.coordinatorName).toBe('Fixture Member')

      const enquiry = await loadEnquiry(lead.id)
      expect(enquiry.status).toBe('confirmed')
      expect(enquiry.finalPricePaise).toBe(3 * 1_000_000 - 50_000 - 20_000)
      expect(enquiry.baseCostPaise).toBeNull()
      expect(enquiry.vendorPayoutPaise).toBeNull()
      const [notice] = await adminNotificationsFor(lead.id)
      expect(notice?.title).toBe('Vendor confirmed a booking: review pricing')
      expect(notice?.body).toContain('review the pricing and the vendor payout')
    })

    it('refuses to confirm a cancelled enquiry', async () => {
      const lead = await insertLead({ status: 'cancelled', vendorLeadStatus: 'accepted', cancelReason: 'Customer changed plans' })
      expect((await request.post(`/api/v1/vendor/leads/${lead.id}/convert`).set(adminAuth).send({})).status).toBe(409)
    })
  })

  describe('bookings and tour status', () => {
    let bookingId = ''
    let futureBookingId = ''
    let otherBookingId = ''

    beforeAll(async () => {
      const confirmed = { status: 'confirmed' as const, vendorLeadStatus: 'accepted' as const, confirmedAt: new Date() }
      bookingId = (await insertLead({ ...confirmed, travelDate: pastDate, vendorPayoutPaise: 900_000, returnDate: today })).id
      futureBookingId = (await insertLead({ ...confirmed })).id
      otherBookingId = (await insertLead({ ...confirmed, assignedVendorId: otherVendorId })).id
    })

    it('lists and shows bookings for this vendor only', async () => {
      const list = await request.get('/api/v1/vendor/bookings?status=upcoming').set(staffAuth)
      expect(list.status).toBe(200)
      const ids = list.body.data.map((item: { id: string }) => item.id)
      expect(ids).toContain(bookingId)
      expect(ids).not.toContain(otherBookingId)
      const detail = await request.get(`/api/v1/vendor/bookings/${bookingId}`).set(staffAuth)
      expect(detail.body.data).toMatchObject({ tourStartDate: pastDate, tourEndDate: today, coordinatorPhone: '+91 90000 00000' })
      expect((await request.get(`/api/v1/vendor/bookings/${otherBookingId}`).set(staffAuth)).status).toBe(404)
      expect(
        (await request.patch(`/api/v1/vendor/bookings/${otherBookingId}/tour-status`).set(adminAuth).send({ status: 'ongoing' })).status,
      ).toBe(404)
    })

    it('refuses staff and tours that have not started yet', async () => {
      expect(
        (await request.patch(`/api/v1/vendor/bookings/${bookingId}/tour-status`).set(staffAuth).send({ status: 'ongoing' })).status,
      ).toBe(403)
      const early = await request.patch(`/api/v1/vendor/bookings/${futureBookingId}/tour-status`).set(managerAuth).send({ status: 'ongoing' })
      expect(early.status).toBe(409)
    })

    it('marks a tour ongoing and then completed with history and notifications', async () => {
      const ongoing = await request.patch(`/api/v1/vendor/bookings/${bookingId}/tour-status`).set(managerAuth).send({ status: 'ongoing' })
      expect(ongoing.status).toBe(200)
      expect(ongoing.body.data.tourStatus).toBe('ongoing')
      expect(ongoing.body.data.startedAt).not.toBeNull()
      expect((await adminNotificationsFor(bookingId))[0]?.title).toBe('Vendor started a tour')

      const repeat = await request.patch(`/api/v1/vendor/bookings/${bookingId}/tour-status`).set(managerAuth).send({ status: 'ongoing' })
      expect(repeat.status).toBe(409)

      const completed = await request.patch(`/api/v1/vendor/bookings/${bookingId}/tour-status`).set(managerAuth).send({ status: 'completed' })
      expect(completed.status).toBe(200)
      expect(completed.body.data.tourStatus).toBe('completed')
      const enquiry = await loadEnquiry(bookingId)
      expect(enquiry.status).toBe('completed')
      expect(enquiry.completedAt).not.toBeNull()
      const history = await db.select().from(enquiryStatusHistory).where(eq(enquiryStatusHistory.enquiryId, bookingId))
      expect(history.filter((entry) => entry.actorType === 'vendor').map((entry) => entry.note)).toEqual(
        expect.arrayContaining(['Vendor marked the tour as ongoing', 'Vendor marked the tour as completed']),
      )
      const [notice] = await adminNotificationsFor(bookingId)
      expect(notice?.title).toBe('Vendor completed a tour')
      expect(notice?.body).toContain('payout is now due')

      const coordinator = await request
        .patch(`/api/v1/vendor/bookings/${bookingId}/coordinator`)
        .set(managerAuth)
        .send({ name: 'Late Change', phone: '+91 90000 22222' })
      expect(coordinator.status).toBe(409)
    })

    it('updates the coordinator of an upcoming tour', async () => {
      expect(
        (await request.patch(`/api/v1/vendor/bookings/${futureBookingId}/coordinator`).set(staffAuth).send({ name: 'A B', phone: '99999 00000' }))
          .status,
      ).toBe(403)
      const res = await request
        .patch(`/api/v1/vendor/bookings/${futureBookingId}/coordinator`)
        .set(managerAuth)
        .send({ name: 'Meera Pillai', phone: '+91 98470 12345' })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ coordinatorName: 'Meera Pillai', coordinatorPhone: '+91 98470 12345' })
    })
  })

  describe('vendor notifications for admin events', () => {
    it('notifies on assignment, reassignment and removal', async () => {
      const lead = await insertLead({ vendorLeadStatus: 'unassigned' })
      const admin = await asOperations()
      const assign = (target: string | null) =>
        request.put(`/api/v1/admin/enquiries/${lead.id}/vendor-assignment`).set(admin).send({ vendorId: target })

      const first = await assign(vendorId)
      expect(first.status).toBe(200)
      expect(first.body.data).toMatchObject({ assignedVendorId: vendorId, vendorLeadStatus: 'accepted' })
      expect((await loadEnquiry(lead.id)).vendorAssignedAt).not.toBeNull()
      expect((await vendorNotificationsFor(vendorId, lead.id))[0]?.title).toBe('New trip assigned')

      await assign(vendorId)
      expect(await vendorNotificationsFor(vendorId, lead.id)).toHaveLength(1)

      await assign(otherVendorId)
      expect((await vendorNotificationsFor(vendorId, lead.id))[0]?.title).toBe('Trip moved')
      expect((await vendorNotificationsFor(otherVendorId, lead.id))[0]?.title).toBe('New trip assigned')
      const moved = await request.get(`/api/v1/vendor/leads/${lead.id}`).set(adminAuth)
      expect(moved.body.data).toMatchObject({ status: 'reassigned', customerName: null })
    })

    it('notifies when admin changes or cancels a booking', async () => {
      const booking = await insertLead({ status: 'confirmed', vendorLeadStatus: 'accepted', confirmedAt: new Date() })
      const admin = await asOperations()
      const details = await request
        .patch(`/api/v1/admin/enquiries/${booking.id}/trip-details`)
        .set(admin)
        .send({ adults: 1, children: 1, originCity: 'Pune', budgetPaise: 3_000_000, returnDate: addDaysToIsoDate(futureDate, 5) })
      expect(details.status).toBe(200)
      expect(details.body.data).toMatchObject({ adults: 1, children: 1, originCity: 'Pune', budgetPaise: 3_000_000 })
      expect((await vendorNotificationsFor(vendorId, booking.id))[0]?.title).toBe('Booking details updated')

      const badSplit = await request.patch(`/api/v1/admin/enquiries/${booking.id}/trip-details`).set(admin).send({ adults: 3 })
      expect(badSplit.status).toBe(400)
      const badReturn = await request
        .patch(`/api/v1/admin/enquiries/${booking.id}/trip-details`)
        .set(admin)
        .send({ returnDate: addDaysToIsoDate(futureDate, -1) })
      expect(badReturn.status).toBe(400)

      const cancelled = await request
        .patch(`/api/v1/admin/enquiries/${booking.id}/status`)
        .set(admin)
        .send({ status: 'cancelled', cancelReason: 'Customer cancelled' })
      expect(cancelled.status).toBe(200)
      expect((await vendorNotificationsFor(vendorId, booking.id))[0]?.title).toBe('Booking cancelled')

      const bookingView = await request.get(`/api/v1/vendor/bookings/${booking.id}`).set(staffAuth)
      expect(bookingView.body.data.tourStatus).toBe('cancelled')
      expect(bookingView.body.data).not.toHaveProperty('cancelReason')
    })

    it('notifies on payouts and account changes, and lists payouts with totals', async () => {
      const tour = await insertLead({
        status: 'completed',
        vendorLeadStatus: 'accepted',
        confirmedAt: new Date(),
        completedAt: new Date(),
        vendorPayoutPaise: 400_000,
      })
      const admin = await asOperations()
      const payout = await request
        .post(`/api/v1/admin/vendors/${vendorId}/payouts`)
        .set(admin)
        .send({ enquiryId: tour.id, amountPaise: 150_000, status: 'pending' })
      expect(payout.status).toBe(201)
      const payoutId: string = payout.body.data.id
      expect((await vendorNotificationsFor(vendorId, payoutId))[0]?.title).toBe('Payout recorded')

      await request.patch(`/api/v1/admin/vendors/${vendorId}/payouts/${payoutId}`).set(admin).send({ status: 'paid' })
      expect((await vendorNotificationsFor(vendorId, payoutId))[0]?.title).toBe('Payout status updated')

      const payouts = await request.get('/api/v1/vendor/payouts').set(staffAuth)
      expect(payouts.status).toBe(200)
      expect(payouts.body.meta.summary.paidPaise).toBe(150_000)
      expect(payouts.body.data[0]).toMatchObject({ id: payoutId, enquiryReference: tour.reference, status: 'paid' })
      expect((await request.get('/api/v1/vendor/payouts').set(otherAuth)).body.data).toHaveLength(0)

      const booking = await request.get(`/api/v1/vendor/bookings/${tour.id}`).set(staffAuth)
      expect(booking.body.data).toMatchObject({ payoutPaidPaise: 150_000, payoutStatus: 'partial' })
    })

    it('lists notifications with an unread count and marks them read', async () => {
      const list = await request.get('/api/v1/vendor/notifications?unread=true&limit=50').set(staffAuth)
      expect(list.status).toBe(200)
      expect(list.body.meta.unreadCount).toBeGreaterThan(0)
      const [first] = list.body.data
      expect(first).toMatchObject({ read: false })

      expect((await request.post(`/api/v1/vendor/notifications/${first.id}/read`).set(otherAuth)).status).toBe(404)
      const markOne = await request.post(`/api/v1/vendor/notifications/${first.id}/read`).set(staffAuth)
      expect(markOne.body.data).toEqual({ updated: 1 })

      const markAll = await request.post('/api/v1/vendor/notifications/read-all').set(staffAuth)
      expect(markAll.status).toBe(200)
      expect(markAll.body.data.updated).toBe(list.body.meta.unreadCount - 1)
      const after = await request.get('/api/v1/vendor/notifications').set(staffAuth)
      expect(after.body.meta.unreadCount).toBe(0)
    })

    it('notifies on vendor status and portal access changes', async () => {
      const admin = await asOperations()
      await request.patch(`/api/v1/admin/vendors/${otherVendorId}/portal-access`).set(admin).send({ portalAccess: false })
      await request.patch(`/api/v1/admin/vendors/${otherVendorId}/portal-access`).set(admin).send({ portalAccess: true })
      await request.patch(`/api/v1/admin/vendors/${otherVendorId}/status`).set(admin).send({ status: 'suspended' })
      const accountNotices = await vendorNotificationsFor(otherVendorId, otherVendorId)
      expect(accountNotices.map((notice) => notice.title)).toEqual([
        'Account status updated',
        'Portal access enabled',
        'Portal access disabled',
      ])
      expect((await request.get('/api/v1/vendor/me').set(otherAuth)).status).toBe(403)
    })
  })

  describe('dashboard', () => {
    it('returns counts and recent items shaped for the dashboard', async () => {
      const res = await request.get('/api/v1/vendor/dashboard?period=all').set(staffAuth)
      expect(res.status).toBe(200)
      const data = res.body.data
      expect(data.range).toEqual({ from: null, to: null })
      expect(data.leads.total).toBeGreaterThanOrEqual(data.leads.new + data.leads.accepted + data.leads.rejected + data.leads.converted)
      expect(data.leads.rejected).toBeGreaterThanOrEqual(1)
      expect(data.leads.converted).toBeGreaterThanOrEqual(2)
      expect(data.tours.completed).toBeGreaterThanOrEqual(2)
      expect(data.earnings.paidPaise).toBe(150_000)
      expect(data.recentLeads.all.length).toBeLessThanOrEqual(5)
      expect(data.recentLeads.rejected.every((lead: { status: string }) => lead.status === 'rejected')).toBe(true)
      expect(
        data.recentLeads.accepted.every((lead: { status: string }) => lead.status === 'accepted' || lead.status === 'converted'),
      ).toBe(true)
      expect(data.recentCompletedTours.every((tour: { tourStatus: string }) => tour.tourStatus === 'completed')).toBe(true)

      const ranged = await request.get(`/api/v1/vendor/dashboard?from=2000-01-01&to=2000-12-31`).set(staffAuth)
      expect(ranged.body.data.leads.total).toBe(0)
      expect((await request.get('/api/v1/vendor/dashboard?from=2026-02-01&to=2026-01-01').set(staffAuth)).status).toBe(400)
    })
  })
})
