import crypto from 'crypto'
import type { NextFunction, Request, Response } from 'express'
import { and, eq, gt } from 'drizzle-orm'
import { db } from '@/db/client'
import { idempotencyKeys } from '@/db/schema'
import { AppError } from '@/shared/errors'
import { logger } from '@/shared/logger'

export const idempotent = (scope: string) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    const rawKey = req.headers['idempotency-key']
    if (!rawKey) {
      next()
      return
    }

    if (Array.isArray(rawKey) || rawKey.trim().length === 0 || rawKey.length > 255) {
      throw new AppError('BAD_REQUEST', 'Invalid Idempotency-Key header')
    }

    const key = rawKey.trim()
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex')

    const now = new Date()

    try {
      const [existing] = await db
        .select()
        .from(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.scope, scope),
            eq(idempotencyKeys.key, key),
            gt(idempotencyKeys.expiresAt, now),
          ),
        )
        .limit(1)

      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError(
            'CONFLICT',
            'Idempotency key was previously used with a different request payload',
          )
        }

        res.setHeader('Idempotent-Replayed', 'true')
        res.status(existing.responseStatus).json(existing.responseBody)
        return
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error
      }
      logger.warn({ err: error, scope, key }, 'Failed to check idempotency key')
    }

    const originalJson = res.json.bind(res)
    res.json = (async (body: unknown) => {
      if (res.statusCode < 500) {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
        try {
          await db.insert(idempotencyKeys).values({
            key,
            scope,
            userId: req.principal?.userId ?? null,
            requestHash,
            responseStatus: res.statusCode,
            responseBody: body,
            expiresAt,
          })
        } catch (error) {
          logger.warn({ err: error, scope, key }, 'Failed to persist idempotency key')
        }
      }
      return originalJson(body)
    }) as unknown as typeof res.json

    next()
  }
}
