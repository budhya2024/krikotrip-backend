import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  adminNotifications,
  destinations,
  enquiries,
  enquiryStatusHistory,
  vendorMembers,
  vendorPayouts,
  vendors,
  vendorTerritories,
  vendorTourFeedback,
} from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Vendors Module (M15-B1 to M15-B4)', () => {
  const { request } = createTestApp()

  const testDestinationId = '01a2ff00-0000-7000-8000-000000000301'
  const testDestinationId2 = '01a2ff00-0000-7000-8000-000000000302'
  const testCustomerUserId = '01a2ff00-0000-7000-8000-000000000303'

  const createdVendorIds: string[] = []
  const createdEnquiryIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()

    await db
      .insert(destinations)
      .values([
        {
          id: testDestinationId,
          name: 'Goa Vendor Territory',
          slug: 'goa-vendor-territory',
          region: 'West India',
          country: 'India',
          summary: 'Territory for testing vendors',
          isActive: true,
          isVendorTerritory: true,
        },
        {
          id: testDestinationId2,
          name: 'Kerala Vendor Territory',
          slug: 'kerala-vendor-territory',
          region: 'South India',
          country: 'India',
          summary: 'Second territory for testing vendors',
          isActive: true,
          isVendorTerritory: true,
        },
      ])
      .onConflictDoNothing()
  }, 30000)

  afterAll(async () => {
    if (createdEnquiryIds.length) {
      await db
        .delete(vendorTourFeedback)
        .where(inArray(vendorTourFeedback.enquiryId, createdEnquiryIds))
      await db
        .delete(vendorPayouts)
        .where(inArray(vendorPayouts.enquiryId, createdEnquiryIds))
      await db
        .delete(enquiryStatusHistory)
        .where(inArray(enquiryStatusHistory.enquiryId, createdEnquiryIds))
      await db
        .delete(enquiries)
        .where(inArray(enquiries.id, createdEnquiryIds))
    }

    if (createdVendorIds.length) {
      await db
        .delete(vendorMembers)
        .where(inArray(vendorMembers.vendorId, createdVendorIds))
      await db
        .delete(vendorTerritories)
        .where(inArray(vendorTerritories.vendorId, createdVendorIds))
      await db
        .delete(vendorPayouts)
        .where(inArray(vendorPayouts.vendorId, createdVendorIds))
      await db
        .delete(vendors)
        .where(inArray(vendors.id, createdVendorIds))
    }

    await db
      .delete(adminNotifications)
      .where(eq(adminNotifications.type, 'vendor'))

    await db
      .delete(destinations)
      .where(inArray(destinations.id, [testDestinationId, testDestinationId2]))

    restoreDefaultJwks()
  }, 30000)

  describe('Authorization guards', () => {
    it('rejects guest requests with 401', async () => {
      const res = await request.get('/api/v1/admin/vendors').set(asGuest())
      expect(res.status).toBe(401)
    })

    it('rejects customer requests with 403', async () => {
      const auth = await asCustomer({ userId: testCustomerUserId })
      const res = await request.get('/api/v1/admin/vendors').set(auth)
      expect(res.status).toBe(403)
    })
  })

  let testVendorId = ''

  describe('Admin vendor creation and registration (M15-B2, U13)', () => {
    it('creates a new vendor without password, with invited member and territories', async () => {
      const auth = await asAdmin()
      const res = await request
        .post('/api/v1/admin/vendors')
        .set(auth)
        .send({
          businessName: 'Coastal Adventures Goa',
          contactPerson: 'Vikram Joshi',
          email: 'vikram.joshi@coastal-adv.com',
          phone: '+91 98234 56789',
          category: 'tour_operator',
          location: 'Panaji, Goa',
          commissionPercent: 12.5,
          status: 'pending_approval',
          portalAccess: false,
          destinationId: testDestinationId,
          notes: 'Specializes in water sports and spice plantation tours',
        })

      expect(res.status).toBe(201)
      expect(res.body.data).toBeDefined()
      const vendor = res.body.data
      expect(vendor.businessName).toBe('Coastal Adventures Goa')
      expect(vendor.contactPerson).toBe('Vikram Joshi')
      expect(vendor.email).toBe('vikram.joshi@coastal-adv.com')
      expect(vendor.category).toBe('tour_operator')
      expect(vendor.commissionPercent).toBe(12.5)
      expect(vendor.status).toBe('pending_approval')
      expect(vendor.code).toMatch(/^VND-TO-\d{4}$/)
      expect(vendor.registrationId).toMatch(/^VR-\d{4}-\d{4}$/)
      expect(vendor.territories.length).toBe(1)
      expect(vendor.territories[0].name).toBe('Goa Vendor Territory')
      expect(vendor.members.length).toBe(1)
      expect(vendor.members[0].status).toBe('invited')
      expect(vendor.members[0].email).toBe('vikram.joshi@coastal-adv.com')

      testVendorId = vendor.id
      createdVendorIds.push(vendor.id)
    })

    it('validates invalid commission percent', async () => {
      const auth = await asAdmin()
      const res = await request
        .post('/api/v1/admin/vendors')
        .set(auth)
        .send({
          businessName: 'Invalid Commission Operator',
          contactPerson: 'Test Person',
          email: 'test@invalid.com',
          phone: '+91 98765 43210',
          category: 'tour_operator',
          location: 'Goa',
          commissionPercent: 150,
          destinationId: testDestinationId,
        })

      expect(res.status).toBe(400)
    })

    it('requires exactly one destination for a new vendor', async () => {
      const auth = await asAdmin()
      const vendorBody = {
        businessName: 'Destinationless Tours',
        contactPerson: 'Asha Rao',
        email: 'asha.rao@destinationless.example',
        phone: '+91 98765 43210',
        category: 'tour_operator',
        location: 'Goa',
      }
      const withoutDestination = await request.post('/api/v1/admin/vendors').set(auth).send(vendorBody)
      expect(withoutDestination.status).toBe(400)
      const withList = await request
        .post('/api/v1/admin/vendors')
        .set(auth)
        .send({ ...vendorBody, destinationIds: [testDestinationId, testDestinationId2] })
      expect(withList.status).toBe(400)
      const withMissingDestination = await request
        .post('/api/v1/admin/vendors')
        .set(auth)
        .send({ ...vendorBody, destinationId: '01a2ff00-0000-7000-8000-00000000beef' })
      expect(withMissingDestination.status).toBe(400)
    })
  })

  describe('Admin vendor listing and facets (M15-B2, M15-A1)', () => {
    it('lists vendors with pagination, facets, and stats', async () => {
      const auth = await asAdmin()
      const res = await request
        .get('/api/v1/admin/vendors')
        .set(auth)
        .query({ search: 'Coastal Adventures' })

      expect(res.status).toBe(200)
      expect(res.body.data.items).toBeDefined()
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(1)
      expect(res.body.data.facets.byStatus).toBeDefined()
      expect(res.body.data.facets.byCategory).toBeDefined()
      expect(res.body.data.stats.totalVendors).toBeGreaterThanOrEqual(1)

      const found = res.body.data.items.find((v: { id: string }) => v.id === testVendorId)
      expect(found).toBeDefined()
      expect(found.businessName).toBe('Coastal Adventures Goa')
      expect(found.assignedDestinations).toContain('Goa Vendor Territory')
    })

    it('filters vendors by status and category', async () => {
      const auth = await asAdmin()
      const res = await request
        .get('/api/v1/admin/vendors')
        .set(auth)
        .query({ status: 'pending_approval', category: 'tour_operator' })

      expect(res.status).toBe(200)
      expect(res.body.data.items.some((v: { id: string }) => v.id === testVendorId)).toBe(true)
    })
  })

  describe('Admin vendor status, territories, and portal access (M15-B2, M15-A3)', () => {
    it('updates vendor details', async () => {
      const auth = await asAdmin()
      const res = await request
        .patch(`/api/v1/admin/vendors/${testVendorId}`)
        .set(auth)
        .send({
          location: 'Margao, Goa',
          commissionPercent: 14.0,
        })

      expect(res.status).toBe(200)
      expect(res.body.data.location).toBe('Margao, Goa')
      expect(res.body.data.commissionPercent).toBe(14.0)
    })

    it('updates vendor status from pending_approval to active', async () => {
      const auth = await asAdmin()
      const res = await request
        .patch(`/api/v1/admin/vendors/${testVendorId}/status`)
        .set(auth)
        .send({ status: 'active' })

      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('active')
      expect(res.body.data.allowedTransitions).toEqual(['suspended'])
    })

    it('rejects invalid status transition from active to pending_approval', async () => {
      const auth = await asAdmin()
      const res = await request
        .patch(`/api/v1/admin/vendors/${testVendorId}/status`)
        .set(auth)
        .send({ status: 'pending_approval' })

      expect(res.status).toBe(400)
    })

    it('toggles portal access', async () => {
      const auth = await asAdmin()
      const res = await request
        .patch(`/api/v1/admin/vendors/${testVendorId}/portal-access`)
        .set(auth)
        .send({ portalAccess: true })

      expect(res.status).toBe(200)
      expect(res.body.data.portalAccess).toBe(true)
    })

    it('moves the vendor to a different single destination', async () => {
      const auth = await asAdmin()
      const res = await request
        .put(`/api/v1/admin/vendors/${testVendorId}/territories`)
        .set(auth)
        .send({ destinationId: testDestinationId2 })

      expect(res.status).toBe(200)
      expect(res.body.data.territories.length).toBe(1)
      expect(res.body.data.assignedDestinations).toEqual(['Kerala Vendor Territory'])
    })
  })

  describe('Vendor members and payouts (M15-B4, M15-A4)', () => {
    it('invites a new member to the vendor', async () => {
      const auth = await asAdmin()
      const res = await request
        .post(`/api/v1/admin/vendors/${testVendorId}/members`)
        .set(auth)
        .send({
          email: 'operations@coastal-adv.com',
          name: 'Priya Sharma',
          role: 'vendor_manager',
        })

      expect(res.status).toBe(201)
      expect(res.body.data.member.email).toBe('operations@coastal-adv.com')
      expect(res.body.data.member.role).toBe('vendor_manager')
      expect(res.body.data.member.status).toBe('invited')
      expect(res.body.data.member.invitePending).toBe(true)
      expect(res.body.data.inviteUrl).toContain('/accept-invite?token=')
    })

    it('lists vendor members', async () => {
      const auth = await asAdmin()
      const res = await request
        .get(`/api/v1/admin/vendors/${testVendorId}/members`)
        .set(auth)

      expect(res.status).toBe(200)
      expect(res.body.data.length).toBe(2)
    })

    let payoutId = ''

    it('creates and updates a payout for the vendor', async () => {
      const auth = await asAdmin()
      const createRes = await request
        .post(`/api/v1/admin/vendors/${testVendorId}/payouts`)
        .set(auth)
        .send({
          amountPaise: 4500000,
          status: 'pending',
          reference: 'TXN-VND-001',
          notes: 'Advance payout for group tour',
        })

      expect(createRes.status).toBe(201)
      expect(createRes.body.data.amountPaise).toBe(4500000)
      expect(createRes.body.data.status).toBe('pending')
      payoutId = createRes.body.data.id

      const updateRes = await request
        .patch(`/api/v1/admin/vendors/${testVendorId}/payouts/${payoutId}`)
        .set(auth)
        .send({
          status: 'paid',
          paidAt: new Date().toISOString(),
          reference: 'UTR-HDFC-998877',
        })

      expect(updateRes.status).toBe(200)
      expect(updateRes.body.data.status).toBe('paid')
      expect(updateRes.body.data.reference).toBe('UTR-HDFC-998877')

      const listRes = await request
        .get(`/api/v1/admin/vendors/${testVendorId}/payouts`)
        .set(auth)

      expect(listRes.status).toBe(200)
      expect(listRes.body.data.length).toBeGreaterThanOrEqual(1)
    })
  })

  describe('Lead assignment, vendor response, and completed tours workflow (M15-B3, M15-A5)', () => {
    let testEnquiryId = ''

    beforeAll(async () => {
      const [created] = await db
        .insert(enquiries)
        .values({
          reference: 'KT-2611-VND001',
          source: 'package_booking',
          customerName: 'Rahul Verma',
          customerEmail: 'rahul.verma@example.com',
          phoneCountryCode: '+91',
          phone: '9811122233',
          travellers: 2,
          destinationId: testDestinationId,
          status: 'new',
          vendorLeadStatus: 'unassigned',
          baseCostPaise: 3000000,
          finalPricePaise: 3800000,
          vendorPayoutPaise: 3000000,
        })
        .returning()

      if (!created) {
        throw new Error('Failed to create enquiry')
      }

      testEnquiryId = created.id
      createdEnquiryIds.push(created.id)
    }, 30000)

    it('assigns enquiry to vendor', async () => {
      const auth = await asAdmin()
      const res = await request
        .put(`/api/v1/admin/enquiries/${testEnquiryId}/vendor-assignment`)
        .set(auth)
        .send({
          vendorId: testVendorId,
          note: 'Assigned for Goa water sports package',
        })

      expect(res.status).toBe(200)
      expect(res.body.data.assignedVendorId).toBe(testVendorId)
      expect(res.body.data.vendorLeadStatus).toBe('sent_to_vendor')

      const notif = await db
        .select()
        .from(adminNotifications)
        .where(eq(adminNotifications.entityId, testEnquiryId))
      expect(notif.length).toBeGreaterThanOrEqual(1)
    })

    it('records vendor response accepted: moves enquiry from new to in_progress', async () => {
      const auth = await asAdmin()
      const res = await request
        .put(`/api/v1/admin/enquiries/${testEnquiryId}/vendor-response`)
        .set(auth)
        .send({
          decision: 'accepted',
          note: 'Vendor confirmed boat and guide availability',
        })

      expect(res.status).toBe(200)
      expect(res.body.data.vendorLeadStatus).toBe('accepted')
      expect(res.body.data.status).toBe('in_progress')
    })

    it('completes the enquiry and appears under vendor completed tours', async () => {
      await db
        .update(enquiries)
        .set({
          status: 'completed',
          completedAt: new Date(),
        })
        .where(eq(enquiries.id, testEnquiryId))

      const auth = await asAdmin()
      const res = await request
        .get(`/api/v1/admin/vendors/${testVendorId}/completed-tours`)
        .set(auth)

      expect(res.status).toBe(200)
      expect(res.body.data.length).toBeGreaterThanOrEqual(1)
      const tour = res.body.data.find((t: { id: string }) => t.id === testEnquiryId)
      expect(tour).toBeDefined()
      expect(tour.customerName).toBe('Rahul Verma')
      expect(tour.reference).toBe('KT-2611-VND001')
    })

    it('records tour rating and feedback, recomputing vendor rating average', async () => {
      const auth = await asAdmin()
      const res = await request
        .put(`/api/v1/admin/enquiries/${testEnquiryId}/vendor-feedback`)
        .set(auth)
        .send({
          rating: 5,
          feedback: 'Clients had an amazing parasailing and scuba experience',
        })

      expect(res.status).toBe(200)
      expect(res.body.data.rating).toBe(5)
      expect(res.body.data.feedback).toBe(
        'Clients had an amazing parasailing and scuba experience',
      )

      const vendorRes = await request
        .get(`/api/v1/admin/vendors/${testVendorId}`)
        .set(auth)

      expect(vendorRes.status).toBe(200)
      expect(vendorRes.body.data.ratingAvg).toBe(5)
      expect(vendorRes.body.data.toursCompleted).toBe(1)
    })

    it('links payouts only to completed tours of the vendor and locks settled payouts', async () => {
      const auth = await asAdmin()
      const payouts = (body: Record<string, unknown>) =>
        request.post(`/api/v1/admin/vendors/${testVendorId}/payouts`).set(auth).send(body)

      expect((await payouts({ amountPaise: 100000, status: 'failed' })).status).toBe(400)
      expect((await payouts({ amountPaise: 3_000_000_000 })).status).toBe(400)
      expect((await payouts({ amountPaise: 100000, enquiryId: '01a2ff00-0000-7000-8000-00000000dead' })).status).toBe(400)
      expect((await payouts({ amountPaise: 100000, paidAt: new Date().toISOString() })).status).toBe(400)

      const linked = await payouts({ amountPaise: 3000000, enquiryId: testEnquiryId })
      expect(linked.status).toBe(201)
      expect((await payouts({ amountPaise: 3000000, enquiryId: testEnquiryId })).status).toBe(409)

      const payoutPath = `/api/v1/admin/vendors/${testVendorId}/payouts/${linked.body.data.id}`
      expect((await request.patch(payoutPath).set(auth).send({})).status).toBe(400)
      const paid = await request.patch(payoutPath).set(auth).send({ status: 'paid' })
      expect(paid.status).toBe(200)
      expect(paid.body.data.paidAt).not.toBeNull()
      expect((await request.patch(payoutPath).set(auth).send({ amountPaise: 1 })).status).toBe(400)
      expect((await request.patch(payoutPath).set(auth).send({ notes: 'Settled by bank transfer' })).status).toBe(200)

      const tours = await request.get(`/api/v1/admin/vendors/${testVendorId}/completed-tours`).set(auth)
      const tour = tours.body.data.find((item: { id: string }) => item.id === testEnquiryId)
      expect(tour.payoutStatus).toBe('paid')
    }, 30000)

    it('validates territories, ids and empty updates, and requires active vendors for portal access', async () => {
      const auth = await asAdmin()
      const territories = await request
        .put(`/api/v1/admin/vendors/${testVendorId}/territories`)
        .set(auth)
        .send({ destinationIds: [testDestinationId, testDestinationId2] })
      expect(territories.status).toBe(400)
      const missingTerritory = await request
        .put(`/api/v1/admin/vendors/${testVendorId}/territories`)
        .set(auth)
        .send({ destinationId: '01a2ff00-0000-7000-8000-00000000beef' })
      expect(missingTerritory.status).toBe(400)

      expect((await request.patch(`/api/v1/admin/vendors/${testVendorId}`).set(auth).send({})).status).toBe(400)
      expect((await request.get('/api/v1/admin/vendors/not-a-uuid').set(auth)).status).toBe(400)
      expect(
        (await request.get('/api/v1/admin/vendors/01a2ff00-0000-7000-8000-00000000beef/members').set(auth)).status,
      ).toBe(404)

      const suspended = await request.patch(`/api/v1/admin/vendors/${testVendorId}/status`).set(auth).send({ status: 'suspended' })
      expect(suspended.status).toBe(200)
      expect(suspended.body.data.portalAccess).toBe(false)
      expect(
        (await request.patch(`/api/v1/admin/vendors/${testVendorId}/portal-access`).set(auth).send({ portalAccess: true })).status,
      ).toBe(400)
      expect((await request.patch(`/api/v1/admin/vendors/${testVendorId}/status`).set(auth).send({ status: 'active' })).status).toBe(200)
    }, 30000)

    it('refuses to delete a vendor with open bookings', async () => {
      const auth = await asAdmin()
      const [openEnquiry] = await db
        .insert(enquiries)
        .values({
          reference: `KT-2611-VND${Date.now().toString().slice(-3)}`,
          source: 'package_booking',
          customerName: 'Open Lead',
          phoneCountryCode: '+91',
          phone: '9811122244',
          travellers: 1,
          status: 'in_progress',
          assignedVendorId: testVendorId,
          vendorLeadStatus: 'accepted',
        })
        .returning()
      if (!openEnquiry) throw new Error('Failed to create open enquiry')
      createdEnquiryIds.push(openEnquiry.id)

      const blocked = await request.delete(`/api/v1/admin/vendors/${testVendorId}`).set(auth)
      expect(blocked.status).toBe(409)
      expect(blocked.body.error.message).toContain('1 open booking')

      await db.update(enquiries).set({ status: 'cancelled', cancelReason: 'Test cleanup' }).where(eq(enquiries.id, openEnquiry.id))
    }, 30000)
  })

  describe('Vendor deletion', () => {
    it('soft deletes the vendor', async () => {
      const auth = await asAdmin()
      const res = await request
        .delete(`/api/v1/admin/vendors/${testVendorId}`)
        .set(auth)

      expect(res.status).toBe(200)
      expect(res.body.data.success).toBe(true)

      const getRes = await request
        .get(`/api/v1/admin/vendors/${testVendorId}`)
        .set(auth)

      expect(getRes.status).toBe(404)
    })
  })
})
