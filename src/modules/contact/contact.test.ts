import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  adminNotifications,
  contactMessages,
  contactReplies,
  emailOutbox,
} from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Contact module (M10-B1 & M10-B3)', () => {
  const { request } = createTestApp()
  const createdMessageIds: string[] = []
  const createdNotificationIds: string[] = []

  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    if (createdMessageIds.length > 0) {
      await db
        .delete(contactReplies)
        .where(inArray(contactReplies.contactMessageId, createdMessageIds))
      await db
        .delete(contactMessages)
        .where(inArray(contactMessages.id, createdMessageIds))
    }
    if (createdNotificationIds.length > 0) {
      await db
        .delete(adminNotifications)
        .where(inArray(adminNotifications.id, createdNotificationIds))
    }
    await db.delete(emailOutbox).where(eq(emailOutbox.template, 'contact_reply'))
    restoreDefaultJwks()
  })

  it('rejects unauthenticated requests to admin contact endpoints', async () => {
    const res = await request.get('/api/v1/admin/contact-messages').set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects customer requests with 403', async () => {
    const res = await request
      .get('/api/v1/admin/contact-messages')
      .set(await asCustomer())
    expect(res.status).toBe(403)
  })

  it('validates contact submission payload', async () => {
    const res = await request
      .post('/api/v1/contact-messages')
      .set(asGuest())
      .send({
        name: 'A',
        email: 'invalid-email',
        phone: '123',
        subject: '',
        message: 'hi',
        consent: false,
      })

    expect(res.status).toBe(400)
    expect(res.body.error).toBeDefined()
  })

  it('silently accepts honeypot submissions without saving to DB', async () => {
    const res = await request
      .post('/api/v1/contact-messages')
      .set(asGuest())
      .send({
        name: 'Bot Spammer',
        email: 'bot@spam.com',
        phone: '9999999999',
        subject: 'Spam Subject',
        message: 'This is a spam message from bot',
        consent: true,
        honeypot: 'filled_honeypot_value',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.id).toBeDefined()

    const [found] = await db
      .select()
      .from(contactMessages)
      .where(eq(contactMessages.email, 'bot@spam.com'))
      .limit(1)

    expect(found).toBeUndefined()
  })

  it('validates phone numbers per country and stores them normalised', async () => {
    const base = {
      name: 'Meera Nair',
      email: 'meera.nair@example.com',
      subject: 'Kerala backwaters trip',
      message: 'Please share houseboat options for December.',
      consent: true,
    }
    const send = (phoneCountryCode: string, phone: string) =>
      request
        .post('/api/v1/contact-messages')
        .set(asGuest())
        .set('Idempotency-Key', `idem-phone-${phoneCountryCode}-${phone}-${Date.now()}`)
        .send({ ...base, phoneCountryCode, phone })

    const invalidIndianRes = await send('+91', '12345 67890')
    expect(invalidIndianRes.status).toBe(400)

    const internationalRes = await send('+44', '7700 900123')
    expect(internationalRes.status).toBe(201)
    createdMessageIds.push(internationalRes.body.data.id)

    const indianRes = await send('+91', '98765-43210')
    expect(indianRes.status).toBe(201)
    createdMessageIds.push(indianRes.body.data.id)
    const [stored] = await db
      .select({ phone: contactMessages.phone })
      .from(contactMessages)
      .where(eq(contactMessages.id, indianRes.body.data.id))
    expect(stored?.phone).toBe('9876543210')
  })

  it('creates contact message, stores hash, and triggers admin notification', async () => {
    const res = await request
      .post('/api/v1/contact-messages')
      .set(asGuest())
      .set('Idempotency-Key', `idem-${Date.now()}`)
      .send({
        name: 'Aarav Sharma',
        email: 'aarav.sharma@example.com',
        phoneCountryCode: '+91',
        phone: '9876543210',
        subject: 'Inquiry regarding Ladakh Tour package',
        message: 'Hello, I want to book a family tour to Ladakh for next June.',
        consent: true,
      })

    expect(res.status).toBe(201)
    expect(res.body.data.id).toBeDefined()
    const messageId = res.body.data.id
    createdMessageIds.push(messageId)

    const [message] = await db
      .select()
      .from(contactMessages)
      .where(eq(contactMessages.id, messageId))
      .limit(1)

    expect(message).toBeDefined()
    expect(message?.name).toBe('Aarav Sharma')
    expect(message?.status).toBe('unread')
    expect(message?.ipHash).toBeDefined()

    const notifications = await db
      .select()
      .from(adminNotifications)
      .where(eq(adminNotifications.entityId, messageId))

    expect(notifications.length).toBeGreaterThan(0)
    for (const notif of notifications) {
      createdNotificationIds.push(notif.id)
    }
    expect(notifications[0]?.type).toBe('contact')
    expect(notifications[0]?.targetTab).toBe('contact')
  }, 30000)

  it('lists contact messages for superadmin with unread count and filters', async () => {
    const res = await request
      .get('/api/v1/admin/contact-messages?status=unread')
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    expect(res.body.meta.unreadCount).toBeGreaterThanOrEqual(1)
  }, 30000)

  it('retrieves contact message detail and automatically marks unread as read', async () => {
    const targetId = createdMessageIds[0]
    const res = await request
      .get(`/api/v1/admin/contact-messages/${targetId}`)
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data.id).toBe(targetId)
    expect(res.body.data.status).toBe('read')
    expect(res.body.data.readAt).toBeDefined()
    expect(res.body.data.replies).toBeInstanceOf(Array)
  }, 30000)

  it('sends an admin reply, stores reply thread, and enqueues contact_reply email', async () => {
    const targetId = createdMessageIds[0]
    const replyRes = await request
      .post(`/api/v1/admin/contact-messages/${targetId}/replies`)
      .set(await asAdmin())
      .send({
        body: 'Thank you Aarav, our Ladakh specialist will call you with custom pricing.',
      })

    expect(replyRes.status).toBe(201)
    expect(replyRes.body.data.body).toContain('specialist will call you')
    expect(replyRes.body.data.emailOutboxId).toBeDefined()

    const detailRes = await request
      .get(`/api/v1/admin/contact-messages/${targetId}`)
      .set(await asAdmin())

    expect(detailRes.body.data.status).toBe('replied')
    expect(detailRes.body.data.lastRepliedAt).toBeDefined()
    expect(detailRes.body.data.replies.length).toBe(1)
    expect(detailRes.body.data.replies[0].body).toContain('specialist will call you')
  }, 30000)

  it('updates contact message status to archived', async () => {
    const targetId = createdMessageIds[0]
    const res = await request
      .patch(`/api/v1/admin/contact-messages/${targetId}/status`)
      .set(await asAdmin())
      .send({
        status: 'archived',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('archived')
  }, 30000)

  it('soft-deletes a contact message', async () => {
    const targetId = createdMessageIds[0]
    const deleteRes = await request
      .delete(`/api/v1/admin/contact-messages/${targetId}`)
      .set(await asAdmin())

    expect(deleteRes.status).toBe(200)
    expect(deleteRes.body.data.success).toBe(true)

    const getRes = await request
      .get(`/api/v1/admin/contact-messages/${targetId}`)
      .set(await asAdmin())

    expect(getRes.status).toBe(404)
  }, 30000)
})
