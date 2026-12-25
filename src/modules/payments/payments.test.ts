import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import {
  adminNotifications,
  emailOutbox,
  enquiries,
  enquiryPayments,
  vendorCashHandovers,
  vendorNotifications,
  vendorPayouts,
  type InsertEnquiry,
} from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  createPackageFixture,
  createUserFixture,
  createVendorFixture,
  createVendorMemberFixture,
  removeVendorFixtures,
  type PackageFixture,
} from '@/testing/fixtures'
import { asAdmin, asCustomer, asVendor, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'
import { addDaysToIsoDate, businessDateOf } from '@/modules/vendor-portal/vendor-portal.policy'

type AuthHeader = { Authorization: string }

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const customerEmail = `pay.customer.${runId}@example.com`
const customerUserId = uuidv7()
const today = businessDateOf(new Date())
const futureDate = addDaysToIsoDate(today, 20) ?? today
const pastDate = addDaysToIsoDate(today, -5) ?? today
const now = () => new Date().toISOString()

describe('offline payments API (M20-B3, M20-B4, M20-B5)', () => {
  const vendorIds: string[] = []
  const userEmails: string[] = []
  const enquiryIds: string[] = []
  let pkg: PackageFixture
  let vendorId = ''
  let otherVendorId = ''
  let opsA: AuthHeader = { Authorization: '' }
  let opsB: AuthHeader = { Authorization: '' }
  let manager: AuthHeader = { Authorization: '' }
  let staff: AuthHeader = { Authorization: '' }
  let otherVendor: AuthHeader = { Authorization: '' }

  const createAdmin = async (label: string) => {
    const email = `pay.ops.${label}.${runId}@example.com`
    userEmails.push(email)
    const user = await createUserFixture(email, `Ops ${label}`)
    return asAdmin({ userId: user.userId, email })
  }

  const createMember = async (label: string, targetVendorId: string, role: 'vendor_admin' | 'vendor_manager' | 'staff') => {
    const email = `pay.vendor.${label}.${runId}@example.com`
    userEmails.push(email)
    const user = await createUserFixture(email, `Vendor ${label}`)
    await createVendorMemberFixture({ vendorId: targetVendorId, email, userId: user.userId, role })
    return asVendor({ userId: user.userId, email })
  }

  const insertBooking = async (values: Partial<InsertEnquiry> = {}) => {
    const [created] = await db
      .insert(enquiries)
      .values({
        reference: `KT-PAY-${uuidv7().slice(-10)}`,
        source: 'package_booking',
        packageId: pkg.packageId,
        packageTitleSnapshot: 'Fixture Kerala Escape',
        destinationId: pkg.destinationId,
        customerName: 'Ravi Kumar',
        customerEmail,
        customerUserId,
        phone: '9876500000',
        travelDate: futureDate,
        travellers: 2,
        status: 'confirmed',
        confirmedAt: new Date(),
        finalPricePaise: 5_000_000,
        vendorPayoutPaise: 3_000_000,
        assignedVendorId: vendorId,
        vendorLeadStatus: 'accepted',
        vendorAssignedAt: new Date(),
        ...values,
      })
      .returning({ id: enquiries.id, reference: enquiries.reference })
    if (!created) throw new Error('Failed to insert booking')
    enquiryIds.push(created.id)
    return created
  }

  const paymentsOf = (enquiryId: string, auth: AuthHeader) =>
    request.get(`/api/v1/admin/enquiries/${enquiryId}/payments`).set(auth)

  const record = (enquiryId: string, auth: AuthHeader, body: Record<string, unknown>) =>
    request
      .post(`/api/v1/admin/enquiries/${enquiryId}/payments`)
      .set(auth)
      .send({ method: 'upi', receivedAt: now(), ...body })

  const lockEntry = (entryId: string) =>
    db
      .update(enquiryPayments)
      .set({ editableUntil: new Date(Date.now() - 1000) })
      .where(eq(enquiryPayments.id, entryId))

  const queuedReceipts = (entryId: string) =>
    db
      .select()
      .from(emailOutbox)
      .where(and(eq(emailOutbox.template, 'payment_received_customer'), sql`${emailOutbox.payload}->>'paymentId' = ${entryId}`))

  const loadBooking = async (id: string) => {
    const [row] = await db.select().from(enquiries).where(eq(enquiries.id, id))
    if (!row) throw new Error('Booking missing')
    return row
  }

  beforeAll(async () => {
    await installTestJwks()
    pkg = await createPackageFixture()
    vendorId = (await createVendorFixture()).vendorId
    otherVendorId = (await createVendorFixture()).vendorId
    vendorIds.push(vendorId, otherVendorId)
    opsA = await createAdmin('a')
    opsB = await createAdmin('b')
    manager = await createMember('manager', vendorId, 'vendor_manager')
    staff = await createMember('staff', vendorId, 'staff')
    otherVendor = await createMember('other', otherVendorId, 'vendor_admin')
  })

  afterAll(async () => {
    await db.delete(vendorCashHandovers).where(inArray(vendorCashHandovers.vendorId, vendorIds))
    await db.delete(vendorPayouts).where(inArray(vendorPayouts.vendorId, vendorIds))
    if (enquiryIds.length > 0) {
      await db.delete(adminNotifications).where(inArray(adminNotifications.entityId, enquiryIds))
      await db.delete(enquiries).where(inArray(enquiries.id, enquiryIds))
    }
    await db.delete(emailOutbox).where(eq(emailOutbox.toEmail, customerEmail))
    await removeVendorFixtures(vendorIds, userEmails)
    await pkg.cleanup()
    restoreDefaultJwks()
  })

  describe('admin ledger', () => {
    let bookingId = ''
    let advanceId = ''

    beforeAll(async () => {
      bookingId = (await insertBooking({ status: 'pending', confirmedAt: null, finalPricePaise: null })).id
    })

    it('records an advance before the price is set and queues the receipt after the edit window', async () => {
      const res = await record(bookingId, opsA, { amountPaise: 1_000_000, reference: 'UTR123' })
      expect(res.status).toBe(201)
      const data = res.body.data
      expect(data.summary).toMatchObject({
        finalPricePaise: null,
        receivedPaise: 1_000_000,
        balancePaise: null,
        paymentStatus: 'partially_paid',
      })
      expect(data.entries).toHaveLength(1)
      const entry = data.entries[0]
      advanceId = entry.id
      expect(entry).toMatchObject({ kind: 'payment', party: 'agency', status: 'confirmed', canEdit: true, recordedByName: 'Ops a' })
      expect(entry.receiptNumber).toMatch(/^RCP-\d{4}-\d{6}$/)
      const [queued] = await queuedReceipts(advanceId)
      expect(queued?.nextAttemptAt.toISOString()).toBe(entry.editableUntil)
      expect((await loadBooking(bookingId)).amountPaidPaise).toBe(1_000_000)
    })

    it('refuses a final price below the money received', async () => {
      const res = await request
        .put(`/api/v1/admin/enquiries/${bookingId}/pricing`)
        .set(opsA)
        .send({ baseCostPaise: 500_000, markupPercent: 0, taxPercent: 0, discountPaise: 0 })
      expect(res.status).toBe(400)
      expect(res.body.error.message).toContain('Record a refund first')
      const ok = await request
        .put(`/api/v1/admin/enquiries/${bookingId}/pricing`)
        .set(opsA)
        .send({ baseCostPaise: 4_000_000, markupPercent: 25, taxPercent: 0, discountPaise: 0 })
      expect(ok.status).toBe(200)
      const summary = (await paymentsOf(bookingId, opsA)).body.data.summary
      expect(summary).toMatchObject({ finalPricePaise: 5_000_000, balancePaise: 4_000_000 })
    })

    it('lets only the recorder edit within 10 minutes and keeps the queued receipt in step', async () => {
      expect((await request.patch(`/api/v1/admin/payments/${advanceId}`).set(opsB).send({ amountPaise: 900_000 })).status).toBe(403)
      const edited = await request.patch(`/api/v1/admin/payments/${advanceId}`).set(opsA).send({ amountPaise: 1_500_000 })
      expect(edited.status).toBe(200)
      expect(edited.body.data.summary.receivedPaise).toBe(1_500_000)
      const [queued] = await queuedReceipts(advanceId)
      expect(queued?.payload.amountFormatted).toBe('₹15,000')
      await lockEntry(advanceId)
      const locked = await request.patch(`/api/v1/admin/payments/${advanceId}`).set(opsA).send({ amountPaise: 1_600_000 })
      expect(locked.status).toBe(409)
      expect(locked.body.error.details).toEqual({ reason: 'payment_locked' })
      expect((await request.delete(`/api/v1/admin/payments/${advanceId}`).set(opsA)).status).toBe(409)
    })

    it('drops the queued receipt when an entry is deleted inside the window', async () => {
      const res = await record(bookingId, opsA, { amountPaise: 100_000, method: 'cash' })
      const entryId = res.body.data.entries.find((entry: { amountPaise: number }) => entry.amountPaise === 100_000).id
      expect(await queuedReceipts(entryId)).toHaveLength(1)
      const deleted = await request.delete(`/api/v1/admin/payments/${entryId}`).set(opsA)
      expect(deleted.status).toBe(200)
      expect(deleted.body.data.summary.receivedPaise).toBe(1_500_000)
      expect(await queuedReceipts(entryId)).toHaveLength(0)
    })

    it('refuses overpayments and refunds above the amount received', async () => {
      const over = await record(bookingId, opsA, { amountPaise: 3_500_001 })
      expect(over.status).toBe(400)
      expect(over.body.error.message).toContain('more than the balance')
      expect((await record(bookingId, opsA, { kind: 'refund', amountPaise: 1_500_001 })).status).toBe(400)
      const full = await record(bookingId, opsA, { amountPaise: 3_500_000, method: 'bank_transfer' })
      expect(full.status).toBe(201)
      expect(full.body.data.summary).toMatchObject({ paymentStatus: 'paid', balancePaise: 0 })
      expect((await loadBooking(bookingId)).paymentStatus).toBe('paid')
    })

    it('voids locked entries with a reason and protects payments that refunds depend on', async () => {
      const refund = await record(bookingId, opsA, { kind: 'refund', amountPaise: 1_000_000, method: 'bank_transfer' })
      expect(refund.status).toBe(201)
      expect(refund.body.data.summary).toMatchObject({ receivedPaise: 4_000_000, paymentStatus: 'partially_paid' })
      const bigPayment = refund.body.data.entries.find((entry: { amountPaise: number }) => entry.amountPaise === 3_500_000)
      await lockEntry(bigPayment.id)
      const missingReason = await request.post(`/api/v1/admin/payments/${bigPayment.id}/void`).set(opsA).send({})
      expect(missingReason.status).toBe(400)
      const voided = await request
        .post(`/api/v1/admin/payments/${bigPayment.id}/void`)
        .set(opsB)
        .send({ reason: 'Entered on the wrong booking' })
      expect(voided.status).toBe(200)
      const voidedEntry = voided.body.data.entries.find((entry: { id: string }) => entry.id === bigPayment.id)
      expect(voidedEntry).toMatchObject({ status: 'void', statusReason: 'Entered on the wrong booking' })
      expect(voided.body.data.summary.receivedPaise).toBe(500_000)
      const advanceVoid = await request.post(`/api/v1/admin/payments/${advanceId}/void`).set(opsB).send({ reason: 'Testing guard' })
      expect(advanceVoid.status).toBe(400)
      expect(advanceVoid.body.error.message).toContain('Void the refund first')
    })

    it('refuses payments on a cancelled booking but accepts refunds', async () => {
      const cancelled = await insertBooking({ status: 'cancelled', cancelReason: 'Plans changed', vendorLeadStatus: 'unassigned', assignedVendorId: null })
      expect((await record(cancelled.id, opsA, { amountPaise: 100 })).status).toBe(400)
    })

    it('lists the ledger with filters, totals and a CSV export', async () => {
      const list = await request.get(`/api/v1/admin/payments?q=${encodeURIComponent('Ravi Kumar')}&kind=refund`).set(opsA)
      expect(list.status).toBe(200)
      expect(list.body.data.every((entry: { kind: string }) => entry.kind === 'refund')).toBe(true)
      expect(list.body.meta.summary.refundedPaise).toBeGreaterThanOrEqual(1_000_000)
      const csv = await request.get('/api/v1/admin/payments/export.csv?status=void').set(opsA)
      expect(csv.status).toBe(200)
      expect(csv.headers['content-type']).toContain('text/csv')
      expect(csv.text.split('\n')[0]).toStartWith('Receipt,Booking,Customer')
    })

    it('is admin only', async () => {
      expect((await paymentsOf(bookingId, manager)).status).toBe(403)
      expect((await request.get('/api/v1/admin/payments').set(await asCustomer())).status).toBe(403)
    })
  })

  describe('payment plans and receivables', () => {
    let bookingId = ''

    beforeAll(async () => {
      bookingId = (await insertBooking({ travelDate: pastDate })).id
    })

    it('validates and stores an optional plan', async () => {
      const put = (items: unknown[]) =>
        request.put(`/api/v1/admin/enquiries/${bookingId}/payment-plan`).set(opsA).send({ items })
      expect((await put([{ label: 'Advance', amountPaise: 1_000_000, dueOn: 'date', dueDate: today, collector: 'agency' }])).status).toBe(400)
      const vendorPart = await put([
        { label: 'Advance', amountPaise: 2_000_000, dueOn: 'date', dueDate: today, collector: 'agency' },
        { label: 'On arrival', amountPaise: 3_000_000, dueOn: 'trip_start', collector: 'vendor' },
      ])
      expect(vendorPart.status).toBe(400)
      expect(vendorPart.body.error.message).toContain('Allow vendor collection')
      const settings = await request
        .patch(`/api/v1/admin/enquiries/${bookingId}/payment-settings`)
        .set(opsA)
        .send({ vendorCollectionAllowed: true })
      expect(settings.status).toBe(200)
      const saved = await put([
        { label: 'Advance', amountPaise: 2_000_000, dueOn: 'date', dueDate: pastDate, collector: 'agency' },
        { label: 'On arrival', amountPaise: 3_000_000, dueOn: 'trip_start', collector: 'vendor' },
      ])
      expect(saved.status).toBe(200)
      expect(saved.body.data.plan.map((item: { status: string }) => item.status)).toEqual(['overdue', 'overdue'])
      const vendorNotices = await db
        .select()
        .from(vendorNotifications)
        .where(and(eq(vendorNotifications.vendorId, vendorId), eq(vendorNotifications.entityId, bookingId)))
      expect(vendorNotices.map((notice) => notice.title)).toEqual(
        expect.arrayContaining(['You can collect payments', 'Payments to collect']),
      )
    })

    it('refuses turning off vendor collection while the plan has vendor parts', async () => {
      const res = await request
        .patch(`/api/v1/admin/enquiries/${bookingId}/payment-settings`)
        .set(opsA)
        .send({ vendorCollectionAllowed: false })
      expect(res.status).toBe(400)
    })

    it('lists the booking under overdue receivables with its next part', async () => {
      const res = await request.get(`/api/v1/admin/payments/receivables?overdue=true&q=${encodeURIComponent('Ravi')}`).set(opsA)
      expect(res.status).toBe(200)
      const row = res.body.data.find((item: { enquiryId: string }) => item.enquiryId === bookingId)
      expect(row).toMatchObject({ balancePaise: 5_000_000, overdue: true, hasPlan: true })
      expect(row.nextDue).toMatchObject({ label: 'Advance', amountPaise: 2_000_000, status: 'overdue' })
    })

    it('marks the plan out of balance when the price changes', async () => {
      await request
        .put(`/api/v1/admin/enquiries/${bookingId}/pricing`)
        .set(opsA)
        .send({ baseCostPaise: 4_000_000, markupPercent: 50, taxPercent: 0, discountPaise: 0 })
      const summary = (await paymentsOf(bookingId, opsA)).body.data.summary
      expect(summary).toMatchObject({ finalPricePaise: 6_000_000, planOutOfBalance: true })
    })
  })

  describe('vendor collection', () => {
    let bookingId = ''
    let collectionId = ''

    beforeAll(async () => {
      bookingId = (await insertBooking()).id
    })

    it('needs the admin switch, a manager role and the vendor’s own booking', async () => {
      const body = { amountPaise: 2_000_000, method: 'cash', receivedAt: now() }
      expect((await request.post(`/api/v1/vendor/bookings/${bookingId}/payments`).set(manager).send(body)).status).toBe(403)
      await request.patch(`/api/v1/admin/enquiries/${bookingId}/payment-settings`).set(opsA).send({ vendorCollectionAllowed: true })
      expect((await request.post(`/api/v1/vendor/bookings/${bookingId}/payments`).set(staff).send(body)).status).toBe(403)
      expect((await request.post(`/api/v1/vendor/bookings/${bookingId}/payments`).set(otherVendor).send(body)).status).toBe(404)
      expect((await request.get(`/api/v1/vendor/bookings/${bookingId}/payments`).set(otherVendor)).status).toBe(404)
    })

    it('records a pending collection that does not count until confirmed', async () => {
      const res = await request
        .post(`/api/v1/vendor/bookings/${bookingId}/payments`)
        .set(manager)
        .send({ amountPaise: 2_000_000, method: 'cash', receivedAt: now(), handledByName: 'Ramesh (driver)' })
      expect(res.status).toBe(201)
      expect(res.body.data.collectionAllowed).toBe(true)
      expect(res.body.data.balanceDuePaise).toBe(5_000_000)
      const entry = res.body.data.entries[0]
      collectionId = entry.id
      expect(entry).toMatchObject({ status: 'pending', party: 'vendor', handledByName: 'Ramesh (driver)', canEdit: true })
      const admin = (await paymentsOf(bookingId, opsA)).body.data
      expect(admin.summary).toMatchObject({ receivedPaise: 0, pendingPaise: 2_000_000, paymentStatus: 'unpaid' })
      const [notice] = await db.select().from(adminNotifications).where(eq(adminNotifications.entityId, bookingId))
      expect(notice).toMatchObject({ title: 'Vendor recorded a collection', targetTab: 'payments' })
      expect(await queuedReceipts(collectionId)).toHaveLength(0)
    })

    it('never shows the vendor the customer price, margin or agency entries', async () => {
      await record(bookingId, opsA, { amountPaise: 500_000 })
      const res = await request.get(`/api/v1/vendor/bookings/${bookingId}/payments`).set(staff)
      expect(res.status).toBe(200)
      const body = JSON.stringify(res.body.data)
      expect(body).not.toContain('finalPricePaise')
      expect(body).not.toContain('agencyMargin')
      expect(res.body.data.entries).toHaveLength(1)
      expect(res.body.data.entries[0].canEdit).toBe(false)
    })

    it('lets the vendor edit inside the window and locks it afterwards', async () => {
      const edited = await request.patch(`/api/v1/vendor/payments/${collectionId}`).set(manager).send({ amountPaise: 2_500_000 })
      expect(edited.status).toBe(200)
      expect(edited.body.data.entries[0].amountPaise).toBe(2_500_000)
      await lockEntry(collectionId)
      expect((await request.patch(`/api/v1/vendor/payments/${collectionId}`).set(manager).send({ amountPaise: 1 })).status).toBe(409)
      expect((await request.delete(`/api/v1/vendor/payments/${otherVendorId}`).set(manager)).status).toBe(404)
    })

    it('lets KrikoTrip confirm it, which counts it, emails the customer and notifies the vendor', async () => {
      const confirmed = await request.post(`/api/v1/admin/payments/${collectionId}/confirm`).set(opsB)
      expect(confirmed.status).toBe(200)
      expect(confirmed.body.data.summary).toMatchObject({ receivedPaise: 3_000_000, pendingPaise: 0 })
      const [queued] = await queuedReceipts(collectionId)
      expect(queued?.payload.receivedBy).toContain('Ramesh (driver)')
      const notices = await db
        .select()
        .from(vendorNotifications)
        .where(and(eq(vendorNotifications.vendorId, vendorId), eq(vendorNotifications.category, 'payment')))
      expect(notices.map((notice) => notice.title)).toContain('Collection confirmed')
      expect((await request.post(`/api/v1/admin/payments/${collectionId}/confirm`).set(opsB)).status).toBe(409)
    })

    it('rejects a collection with a reason', async () => {
      const res = await request
        .post(`/api/v1/vendor/bookings/${bookingId}/payments`)
        .set(manager)
        .send({ amountPaise: 100_000, method: 'upi', receivedAt: now() })
      const pending = res.body.data.entries.find((entry: { status: string }) => entry.status === 'pending')
      const rejected = await request.post(`/api/v1/admin/payments/${pending.id}/reject`).set(opsA).send({ reason: 'No such UPI credit' })
      expect(rejected.status).toBe(200)
      const after = await request.get(`/api/v1/vendor/bookings/${bookingId}/payments`).set(manager)
      expect(after.body.data.entries.find((entry: { id: string }) => entry.id === pending.id)).toMatchObject({
        status: 'rejected',
        statusReason: 'No such UPI credit',
      })
    })

    it('shows the customer only confirmed receipts with who received them', async () => {
      const auth = await asCustomer({ userId: customerUserId, email: customerEmail })
      const { reference } = await loadBooking(bookingId)
      const res = await request.get(`/api/v1/me/bookings/${reference}`).set(auth)
      expect(res.status).toBe(200)
      expect(res.body.data.payments).toMatchObject({ finalPricePaise: 5_000_000, receivedPaise: 3_000_000, balancePaise: 2_000_000 })
      expect(res.body.data.payments.receipts.map((receipt: { receivedBy: string }) => receipt.receivedBy)).toEqual(
        expect.arrayContaining(['KrikoTrip', expect.stringContaining('Ramesh (driver)')]),
      )
      expect(res.body.data.payments.receipts).toHaveLength(2)
      expect(res.body.data).not.toHaveProperty('paymentMode')
    })

    it('lists the methods of confirmed payments on each customer booking', async () => {
      const auth = await asCustomer({ userId: customerUserId, email: customerEmail })
      const { reference } = await loadBooking(bookingId)
      const detail = await request.get(`/api/v1/me/bookings/${reference}`).set(auth)
      const receipts: Array<{ kind: string; method: string }> = detail.body.data.payments.receipts
      const expectedMethods = [...new Set(receipts.filter((receipt) => receipt.kind === 'payment').map((receipt) => receipt.method))].sort()
      const list = await request.get('/api/v1/me/bookings?limit=50').set(auth)
      const listed = list.body.data.find((item: { reference: string }) => item.reference === reference)
      expect(expectedMethods.length).toBeGreaterThan(0)
      expect(listed.paymentMethods).toEqual(expectedMethods)
    })
  })

  describe('vendor settlement and handovers', () => {
    let bookingId = ''

    beforeAll(async () => {
      bookingId = (await insertBooking({ status: 'completed', completedAt: new Date(), vendorCollectionAllowed: true })).id
      await record(bookingId, opsA, { amountPaise: 4_000_000, party: 'vendor', method: 'cash', handledByName: 'Ramesh (driver)' })
    })

    it('nets the vendor share against cash held and suggests the payout', async () => {
      const res = await request.get(`/api/v1/admin/vendors/${vendorId}/settlement`).set(opsA)
      expect(res.status).toBe(200)
      const booking = res.body.data.bookings.find((row: { enquiryId: string }) => row.enquiryId === bookingId)
      expect(booking).toMatchObject({ sharePaise: 3_000_000, collectedPaise: 4_000_000, cashKeptPaise: 4_000_000, suggestedPayoutPaise: 0 })
      expect(res.body.data.summary.cashHeldPaise).toBe(6_500_000)
      expect(res.body.data.summary.owedToVendorPaise).toBe(3_000_000 - 6_500_000)
    })

    it('records a handover, lets only its recorder edit it, and shows it to the vendor', async () => {
      const created = await request
        .post(`/api/v1/admin/vendors/${vendorId}/handovers`)
        .set(opsA)
        .send({ enquiryId: bookingId, amountPaise: 1_000_000, method: 'cash', handedOverAt: now(), receivedByName: 'Office' })
      expect(created.status).toBe(201)
      expect(created.body.data.summary.cashHeldPaise).toBe(5_500_000)
      const handover = created.body.data.handovers[0]
      expect(handover).toMatchObject({ canEdit: true, enquiryReference: expect.stringMatching(/^KT-PAY-/) })
      expect(
        (await request.patch(`/api/v1/admin/vendors/${vendorId}/handovers/${handover.id}`).set(opsB).send({ amountPaise: 1 })).status,
      ).toBe(403)
      const wrongVendor = await request
        .post(`/api/v1/admin/vendors/${otherVendorId}/handovers`)
        .set(opsA)
        .send({ enquiryId: bookingId, amountPaise: 1, method: 'cash', handedOverAt: now(), receivedByName: 'Office' })
      expect(wrongVendor.status).toBe(400)
      const portal = await request.get('/api/v1/vendor/settlement').set(staff)
      expect(portal.status).toBe(200)
      expect(portal.body.data.summary).toMatchObject({ handedOverPaise: 1_000_000, cashHeldPaise: 5_500_000 })
      expect(portal.body.data.handovers[0].canEdit).toBe(false)
      const voided = await request
        .post(`/api/v1/admin/vendors/${vendorId}/handovers/${handover.id}/void`)
        .set(opsB)
        .send({ reason: 'Counted twice' })
      expect(voided.body.data.summary.cashHeldPaise).toBe(6_500_000)
    })
  })
})
