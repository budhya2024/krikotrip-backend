import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq, inArray } from 'drizzle-orm'
import { db } from '@/db/client'
import { newsletterSubscribers } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'

describe('Newsletter module (M10-B2)', () => {
  const { request } = createTestApp()
  const testEmails = [
    'newsletter1@example.com',
    'newsletter2@example.com',
    '+formula@example.com',
    'newsletter-honeypot@example.com',
  ]

  beforeAll(async () => {
    await installTestJwks()
  })

  afterAll(async () => {
    await db
      .delete(newsletterSubscribers)
      .where(inArray(newsletterSubscribers.email, testEmails))
    restoreDefaultJwks()
  })

  it('rejects unauthenticated requests to admin newsletter endpoints', async () => {
    const res = await request
      .get('/api/v1/admin/newsletter-subscribers')
      .set(asGuest())
    expect(res.status).toBe(401)
  })

  it('rejects customer requests with 403', async () => {
    const res = await request
      .get('/api/v1/admin/newsletter-subscribers')
      .set(await asCustomer())
    expect(res.status).toBe(403)
  })

  it('silently ignores honeypot submissions', async () => {
    const res = await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({
        email: 'newsletter-honeypot@example.com',
        honeypot: 'bot_value',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.success).toBe(true)

    const [found] = await db
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, 'newsletter-honeypot@example.com'))
      .limit(1)

    expect(found).toBeUndefined()
  }, 30000)

  it('subscribes a new email to the newsletter', async () => {
    const res = await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({
        email: 'newsletter1@example.com',
        source: 'blog_sidebar',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.success).toBe(true)

    const [subscriber] = await db
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, 'newsletter1@example.com'))
      .limit(1)

    expect(subscriber).toBeDefined()
    expect(subscriber?.status).toBe('subscribed')
    expect(subscriber?.source).toBe('blog_sidebar')
    expect(subscriber?.unsubscribeToken).toBeDefined()
  }, 30000)

  it('handles re-subscription gracefully and idempotently', async () => {
    const res = await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({
        email: 'newsletter1@example.com',
        source: 'footer',
      })

    expect(res.status).toBe(200)
    expect(res.body.data.success).toBe(true)
  }, 30000)

  it('unsubscribes a subscriber via their private token only', async () => {
    const [subscriber] = await db
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, 'newsletter1@example.com'))
      .limit(1)
    expect(subscriber).toBeDefined()
    if (!subscriber) return

    const res = await request
      .post('/api/v1/newsletter/unsubscribe')
      .set(asGuest())
      .send({
        token: subscriber.unsubscribeToken,
      })

    expect(res.status).toBe(200)
    expect(res.body.data.success).toBe(true)

    const [updated] = await db
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, subscriber.id))
      .limit(1)

    expect(updated?.status).toBe('unsubscribed')
    expect(updated?.unsubscribedAt).toBeDefined()

    const byEmailRes = await request
      .post('/api/v1/newsletter/unsubscribe')
      .set(asGuest())
      .send({ email: 'newsletter1@example.com' })
    expect(byEmailRes.status).toBe(400)

    const forgedTokenRes = await request
      .post('/api/v1/newsletter/unsubscribe')
      .set(asGuest())
      .send({ token: 'not-a-real-token' })
    expect(forgedTokenRes.status).toBe(400)
  }, 30000)

  it('rejects unsafe sources and never exposes unsubscribe tokens to the admin list', async () => {
    const unsafeSourceRes = await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({ email: 'newsletter3@example.com', source: '=HYPERLINK("https://evil.example")' })
    expect(unsafeSourceRes.status).toBe(400)

    const listRes = await request
      .get('/api/v1/admin/newsletter-subscribers?q=newsletter1')
      .set(await asAdmin())
    expect(listRes.status).toBe(200)
    expect(listRes.body.data.length).toBeGreaterThanOrEqual(1)
    expect(listRes.body.data[0].unsubscribeToken).toBeUndefined()
  }, 30000)

  it('lists newsletter subscribers for admin with pagination', async () => {
    await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({
        email: 'newsletter2@example.com',
        source: 'site_popup',
      })

    const res = await request
      .get('/api/v1/admin/newsletter-subscribers?q=newsletter2')
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.body.data).toBeInstanceOf(Array)
    expect(res.body.meta.total).toBeGreaterThanOrEqual(1)
  }, 30000)

  it('exports newsletter subscribers as CSV', async () => {
    const res = await request
      .get('/api/v1/admin/newsletter-subscribers/export.csv')
      .set(await asAdmin())

    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('text/csv')
    expect(res.headers['content-disposition']).toContain('attachment')
    expect(res.text).toContain('Email,Status,Source,SubscribedAt,UnsubscribedAt')
    expect(res.text).toContain('newsletter2@example.com')
  }, 30000)

  it('neutralises spreadsheet formulas in the CSV export', async () => {
    const subscribeRes = await request
      .post('/api/v1/newsletter/subscriptions')
      .set(asGuest())
      .send({ email: '+formula@example.com' })
    expect(subscribeRes.status).toBe(200)

    const res = await request
      .get('/api/v1/admin/newsletter-subscribers/export.csv')
      .set(await asAdmin())
    expect(res.text).toContain(`"'+formula@example.com"`)
    expect(res.text).not.toContain(`"+formula@example.com"`)
  }, 30000)
})
