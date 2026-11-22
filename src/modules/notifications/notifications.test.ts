import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { adminNotifications, emailOutbox } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'
import { notify } from './notifications.service'
import { enqueueEmail, processEmailOutbox } from './email-outbox.service'

describe('Notifications & Email Outbox module (M9)', () => {
  const { request } = createTestApp()
  const createdNotificationIds: string[] = []
  const createdEmailOutboxIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    if (createdNotificationIds.length > 0) {
      await db
        .delete(adminNotifications)
        .where(inArray(adminNotifications.id, createdNotificationIds))
    }
    if (createdEmailOutboxIds.length > 0) {
      await db
        .delete(emailOutbox)
        .where(inArray(emailOutbox.id, createdEmailOutboxIds))
    }
    restoreDefaultJwks()
  })

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request
      .get('/api/v1/admin/notifications')
      .set(asGuest())

    expect(res.status).toBe(401)
  })

  it('rejects customer requests with 403', async () => {
    const res = await request
      .get('/api/v1/admin/notifications')
      .set(await asCustomer())

    expect(res.status).toBe(403)
  })

  it('allows superadmin to retrieve notifications and unread count', async () => {
    const note1 = await notify(db, {
      type: 'booking',
      title: 'New Booking Enquiry (KRI-TEST-001)',
      body: 'Customer Amit Shah submitted a luxury Sundarban safari enquiry.',
      entityType: 'enquiry',
      entityId: 'enq-test-001',
      targetTab: 'booking-enquiries',
    })
    createdNotificationIds.push(note1.id)

    const note2 = await notify(db, {
      type: 'contact',
      title: 'New Contact Message',
      body: 'Corporate group travel enquiry for 50 people.',
      entityType: 'contact',
      entityId: 'cnt-test-002',
      targetTab: 'contact',
    })
    createdNotificationIds.push(note2.id)

    const countRes = await request
      .get('/api/v1/admin/notifications/unread-count')
      .set(await asAdmin())

    expect(countRes.status).toBe(200)
    expect(countRes.body.data.unreadCount).toBeGreaterThanOrEqual(2)

    const listRes = await request
      .get('/api/v1/admin/notifications?limit=10')
      .set(await asAdmin())

    expect(listRes.status).toBe(200)
    expect(Array.isArray(listRes.body.data)).toBe(true)
    const ids = listRes.body.data.map((n: { id: string }) => n.id)
    expect(ids).toContain(note1.id)
    expect(ids).toContain(note2.id)
  })

  it('marks a single notification as read', async () => {
    const note = await notify(db, {
      type: 'review',
      title: 'New Review Submitted',
      body: '5-star review submitted for Kashmir Paradise tour.',
      targetTab: 'reviews',
    })
    createdNotificationIds.push(note.id)

    const patchRes = await request
      .patch(`/api/v1/admin/notifications/${note.id}/read`)
      .set(await asAdmin())

    expect(patchRes.status).toBe(200)
    expect(patchRes.body.data.id).toBe(note.id)
    expect(patchRes.body.data.readAt).toBeDefined()

    const [updated] = await db
      .select()
      .from(adminNotifications)
      .where(eq(adminNotifications.id, note.id))
      .limit(1)

    expect(updated?.readAt).not.toBeNull()
  })

  it('marks all notifications as read', async () => {
    const readAllRes = await request
      .post('/api/v1/admin/notifications/read-all')
      .set(await asAdmin())

    expect(readAllRes.status).toBe(200)
    expect(readAllRes.body.data.updatedCount).toBeGreaterThanOrEqual(0)

    const countRes = await request
      .get('/api/v1/admin/notifications/unread-count')
      .set(await asAdmin())

    expect(countRes.status).toBe(200)
    expect(countRes.body.data.unreadCount).toBe(0)
  })

  it('enqueues and processes emails through email outbox', async () => {
    const enqueued = await enqueueEmail(db, {
      template: 'enquiry_received_customer',
      toEmail: 'traveler@example.com',
      payload: {
        enquiryReference: 'KRI-EMAIL-TEST',
        customerName: 'Pooja Verma',
        destinationName: 'Kerala Backwaters',
        travellers: 2,
      },
    })
    createdEmailOutboxIds.push(enqueued.id)

    expect(enqueued.status).toBe('pending')
    expect(enqueued.attempts).toBe(0)

    const processedCount = await processEmailOutbox()
    expect(processedCount).toBeGreaterThanOrEqual(1)

    const [updated] = await db
      .select()
      .from(emailOutbox)
      .where(eq(emailOutbox.id, enqueued.id))
      .limit(1)

    expect(updated?.status).toBe('sent')
    expect(updated?.attempts).toBe(1)
    expect(updated?.sentAt).not.toBeNull()
    expect(updated?.providerMessageId).toBeDefined()
  })
})
