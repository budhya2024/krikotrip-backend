import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { inArray } from 'drizzle-orm'
import { PDFDocument } from 'pdf-lib'
import { uuidv7 } from 'uuidv7'
import { db } from '@/db/client'
import { enquiries, type InsertEnquiry } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import { createPackageFixture, type PackageFixture } from '@/testing/fixtures'
import { asCustomer, installTestJwks, restoreDefaultJwks } from '@/testing/tokens'

const { request } = createTestApp()
const runId = uuidv7().slice(-8)
const customerUserId = uuidv7()
const customerEmail = `voucher.customer.${runId}@example.com`
const otherUserId = uuidv7()
const otherEmail = `voucher.other.${runId}@example.com`

const voucherPath = (reference: string) => `/api/v1/me/bookings/${reference}/voucher`

describe('customer booking voucher API', () => {
  const enquiryIds: string[] = []
  let pkg: PackageFixture

  const insertBooking = async (values: Partial<InsertEnquiry> = {}) => {
    const [created] = await db
      .insert(enquiries)
      .values({
        reference: `KT-VCH-${uuidv7().slice(-10)}`,
        source: 'package_booking',
        packageId: pkg.packageId,
        packageTitleSnapshot: 'Fixture Kashmir Escape',
        destinationId: pkg.destinationId,
        customerName: 'Ananya Sen',
        customerEmail,
        customerUserId,
        phone: '9876500000',
        travelDate: '2027-01-15',
        travellers: 3,
        adults: 2,
        children: 1,
        status: 'confirmed',
        confirmedAt: new Date(),
        finalPricePaise: 3_700_000,
        hotelCategory: '4 Star Deluxe',
        mealPlan: 'MAP (Breakfast + Dinner)',
        pickupPoint: 'Srinagar Airport',
        ...values,
      })
      .returning({ id: enquiries.id, reference: enquiries.reference })
    if (!created) throw new Error('Failed to insert booking')
    enquiryIds.push(created.id)
    return created
  }

  const customerAuth = () => asCustomer({ userId: customerUserId, email: customerEmail })

  const downloadVoucher = async (reference: string) =>
    request
      .get(voucherPath(reference))
      .set(await customerAuth())
      .responseType('blob')

  beforeAll(async () => {
    await installTestJwks()
    pkg = await createPackageFixture()
  }, 30000)

  afterAll(async () => {
    if (enquiryIds.length > 0) {
      await db.delete(enquiries).where(inArray(enquiries.id, enquiryIds))
    }
    await pkg.cleanup()
    restoreDefaultJwks()
  }, 30000)

  it('downloads a PDF voucher for a confirmed booking', async () => {
    const { reference } = await insertBooking()

    const res = await downloadVoucher(reference)

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.headers['content-disposition']).toBe(`attachment; filename="krikotrip-voucher-${reference}.pdf"`)
    expect(res.headers['cache-control']).toBe('private, no-store')
    const body: unknown = res.body
    expect(Buffer.isBuffer(body)).toBe(true)
    const content = Buffer.isBuffer(body) ? body : Buffer.alloc(0)
    expect(content.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const pdf = await PDFDocument.load(content)
    expect(pdf.getPageCount()).toBe(1)
    expect(pdf.getTitle()).toBe(`KrikoTrips Booking Voucher ${reference}`)
  }, 30000)

  it('downloads a voucher for a completed booking', async () => {
    const { reference } = await insertBooking({ status: 'completed', completedAt: new Date() })

    const res = await downloadVoucher(reference)

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
  }, 30000)

  it('refuses a voucher until the booking is confirmed', async () => {
    const { reference: newReference } = await insertBooking({ status: 'new', confirmedAt: null })
    const { reference: pendingReference } = await insertBooking({ status: 'pending', confirmedAt: null })
    const { reference: cancelledReference } = await insertBooking({
      status: 'cancelled',
      cancelReason: 'Customer changed plans',
      cancelledAt: new Date(),
    })

    for (const reference of [newReference, pendingReference, cancelledReference]) {
      const res = await request.get(voucherPath(reference)).set(await customerAuth())
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('CONFLICT')
      expect(res.body.error.message).toBe('A voucher is available once your booking is confirmed')
    }
  }, 30000)

  it("returns not found for someone else's booking and unknown references", async () => {
    const { reference: otherReference } = await insertBooking({
      customerUserId: otherUserId,
      customerEmail: otherEmail,
    })

    const othersRes = await request.get(voucherPath(otherReference)).set(await customerAuth())
    expect(othersRes.status).toBe(404)
    expect(othersRes.body.error.code).toBe('NOT_FOUND')
    expect(othersRes.body.error.message).toBe('Booking not found')

    const detailRes = await request.get(`/api/v1/me/bookings/${otherReference}`).set(await customerAuth())
    expect(detailRes.status).toBe(404)
    expect(detailRes.body.error.message).toBe(othersRes.body.error.message)

    const unknownRes = await request.get(voucherPath(`KT-VCH-missing-${runId}`)).set(await customerAuth())
    expect(unknownRes.status).toBe(404)
  }, 30000)

  it('returns not found for a deleted booking', async () => {
    const { reference } = await insertBooking({ deletedAt: new Date() })

    const res = await request.get(voucherPath(reference)).set(await customerAuth())

    expect(res.status).toBe(404)
  }, 30000)

  it('requires a signed-in customer', async () => {
    const { reference } = await insertBooking()

    const res = await request.get(voucherPath(reference))

    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('UNAUTHENTICATED')
  }, 30000)
})
