import crypto from 'crypto'
import { and, count, desc, eq, ilike, type SQL } from 'drizzle-orm'
import { db } from '@/db/client'
import {
  newsletterSubscribers,
  type NewsletterSubscriber,
} from '@/db/schema'

export interface SubscribeInput {
  email: string
  source?: string | undefined
  honeypot?: string | undefined
}

export interface UnsubscribeInput {
  token?: string | undefined
  email?: string | undefined
}

export const subscribeNewsletter = async (
  input: SubscribeInput,
): Promise<{ success: boolean; message: string }> => {
  if (input.honeypot && input.honeypot.trim().length > 0) {
    return {
      success: true,
      message: 'Thank you for subscribing to our newsletter!',
    }
  }

  const normalizedEmail = input.email.trim().toLowerCase()

  const [existing] = await db
    .select()
    .from(newsletterSubscribers)
    .where(eq(newsletterSubscribers.email, normalizedEmail))
    .limit(1)

  const now = new Date()

  if (!existing) {
    const unsubscribeToken = crypto.randomBytes(24).toString('hex')
    await db.insert(newsletterSubscribers).values({
      email: normalizedEmail,
      source: input.source?.trim() || null,
      status: 'subscribed',
      unsubscribeToken,
      subscribedAt: now,
    })
  } else if (existing.status === 'unsubscribed') {
    await db
      .update(newsletterSubscribers)
      .set({
        status: 'subscribed',
        subscribedAt: now,
        unsubscribedAt: null,
        updatedAt: now,
      })
      .where(eq(newsletterSubscribers.id, existing.id))
  }

  return {
    success: true,
    message: 'Thank you for subscribing to our newsletter!',
  }
}

export const unsubscribeNewsletter = async (
  input: UnsubscribeInput,
): Promise<{ success: boolean; message: string }> => {
  const conditions: SQL[] = []

  if (input.token && input.token.trim().length > 0) {
    conditions.push(eq(newsletterSubscribers.unsubscribeToken, input.token.trim()))
  } else if (input.email && input.email.trim().length > 0) {
    conditions.push(
      eq(newsletterSubscribers.email, input.email.trim().toLowerCase()),
    )
  }

  if (conditions.length > 0) {
    const [existing] = await db
      .select()
      .from(newsletterSubscribers)
      .where(and(...conditions))
      .limit(1)

    if (existing && existing.status === 'subscribed') {
      const now = new Date()
      await db
        .update(newsletterSubscribers)
        .set({
          status: 'unsubscribed',
          unsubscribedAt: now,
          updatedAt: now,
        })
        .where(eq(newsletterSubscribers.id, existing.id))
    }
  }

  return {
    success: true,
    message: 'You have been unsubscribed from our newsletter.',
  }
}

export interface ListNewsletterSubscribersOptions {
  q?: string | undefined
  status?: string | undefined
  page?: number | undefined
  limit?: number | undefined
}

export const listNewsletterSubscribers = async (
  options: ListNewsletterSubscribersOptions = {},
) => {
  const page = Math.max(1, options.page ?? 1)
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = (page - 1) * limit

  const conditions: SQL[] = []

  if (options.status && options.status !== 'all') {
    conditions.push(
      eq(
        newsletterSubscribers.status,
        options.status as NewsletterSubscriber['status'],
      ),
    )
  }

  if (options.q && options.q.trim().length > 0) {
    conditions.push(
      ilike(newsletterSubscribers.email, `%${options.q.trim().toLowerCase()}%`),
    )
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  const [totalResult] = await db
    .select({ total: count() })
    .from(newsletterSubscribers)
    .where(whereClause)

  const total = Number(totalResult?.total ?? 0)
  const totalPages = Math.ceil(total / limit) || 1

  const items = await db
    .select()
    .from(newsletterSubscribers)
    .where(whereClause)
    .orderBy(desc(newsletterSubscribers.subscribedAt))
    .limit(limit)
    .offset(offset)

  return {
    data: items.map((item) => ({
      ...item,
      subscribedAt: item.subscribedAt.toISOString(),
      unsubscribedAt: item.unsubscribedAt
        ? item.unsubscribedAt.toISOString()
        : null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    })),
    meta: {
      page,
      limit,
      total,
      totalPages,
    },
  }
}

export const exportNewsletterSubscribersCsv = async (status?: string): Promise<string> => {
  const conditions: SQL[] = []

  if (status && status !== 'all') {
    conditions.push(
      eq(
        newsletterSubscribers.status,
        status as NewsletterSubscriber['status'],
      ),
    )
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined

  const items = await db
    .select()
    .from(newsletterSubscribers)
    .where(whereClause)
    .orderBy(desc(newsletterSubscribers.subscribedAt))

  const escapeCsv = (str: string | null | undefined): string => {
    if (!str) return '""'
    const clean = str.replace(/"/g, '""')
    return `"${clean}"`
  }

  const header = ['Email', 'Status', 'Source', 'SubscribedAt', 'UnsubscribedAt'].join(',')
  const rows = items.map((item) => {
    return [
      escapeCsv(item.email),
      escapeCsv(item.status),
      escapeCsv(item.source),
      escapeCsv(item.subscribedAt.toISOString()),
      escapeCsv(item.unsubscribedAt ? item.unsubscribedAt.toISOString() : ''),
    ].join(',')
  })

  return [header, ...rows].join('\n')
}
