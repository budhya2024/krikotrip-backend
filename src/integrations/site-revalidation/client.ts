import { createHmac } from 'node:crypto'
import { env } from '@/config/env'
import { logger } from '@/shared/logger'

export const sendRevalidationRequest = async (tags: string[]): Promise<boolean> => {
  if (tags.length === 0) {
    return true
  }

  const payload = JSON.stringify({ tags })
  const signature = createHmac('sha256', env.REVALIDATE_SECRET)
    .update(payload)
    .digest('hex')

  const targetUrl = new URL('/api/revalidate', env.SITE_URL).toString()
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 6000)

  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': signature,
      },
      body: payload,
      signal: controller.signal,
    })

    if (!response.ok) {
      const responseBody = await response.text().catch(() => '')
      logger.warn(
        { status: response.status, responseBody, tags },
        'Site revalidation request failed with non-2xx response',
      )
      return false
    }

    return true
  } catch (error) {
    logger.warn({ err: error, tags }, 'Site revalidation request threw an exception')
    return false
  } finally {
    clearTimeout(timeoutId)
  }
}
