import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { isProduction } from '@/config/env'
import { AppError } from '@/shared/errors'
import { logger } from '@/shared/logger'

interface BodyParserError {
  type: string
  status: number
}

const isBodyParserError = (error: unknown): error is BodyParserError =>
  typeof error === 'object' && error !== null && 'type' in error && 'status' in error

const postgresCodePattern = /^[0-9A-Z]{5}$/

const findPostgresCode = (error: unknown, depth = 0): string | null => {
  if (typeof error !== 'object' || error === null || depth > 3) return null
  if ('code' in error && typeof error.code === 'string' && postgresCodePattern.test(error.code)) {
    return error.code
  }
  return 'cause' in error ? findPostgresCode(error.cause, depth + 1) : null
}

const postgresErrors: Record<string, () => AppError> = {
  '23505': () => new AppError('CONFLICT', 'A record with these details already exists'),
  '23503': () => new AppError('BAD_REQUEST', 'A referenced record does not exist'),
  '22P02': () => new AppError('BAD_REQUEST', 'A value has an invalid format'),
  '22003': () => new AppError('BAD_REQUEST', 'A number is out of the allowed range'),
  '23514': () => new AppError('BAD_REQUEST', 'A value breaks a data rule'),
}

const isEmptyUpdateError = (error: unknown) => error instanceof Error && error.message === 'No values to set'

export const toAppError = (error: unknown) => {
  if (error instanceof AppError) {
    return error
  }
  if (error instanceof ZodError) {
    return new AppError('BAD_REQUEST', 'Validation failed', error.flatten())
  }
  if (isBodyParserError(error)) {
    if (error.type === 'entity.too.large') {
      return new AppError('PAYLOAD_TOO_LARGE', 'Request body is too large')
    }
    if (error.type === 'entity.parse.failed') {
      return new AppError('BAD_REQUEST', 'Request body is not valid JSON')
    }
  }
  if (isEmptyUpdateError(error)) {
    return new AppError('BAD_REQUEST', 'Nothing to update')
  }
  const postgresCode = findPostgresCode(error)
  const mapPostgresError = postgresCode ? postgresErrors[postgresCode] : undefined
  if (mapPostgresError) {
    logger.warn({ err: error, postgresCode }, 'Database constraint rejected a request')
    return mapPostgresError()
  }
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code
    if (code === 'LIMIT_FILE_SIZE') {
      return new AppError('PAYLOAD_TOO_LARGE', 'Uploaded file exceeds the maximum allowed size')
    }
  }
  return new AppError('INTERNAL', 'An unexpected error occurred')
}

export const notFoundHandler = (req: Request) => {
  throw new AppError('NOT_FOUND', `Route ${req.method} ${req.path} not found`)
}

export const errorHandler = (error: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(error)
    return
  }
  const appError = toAppError(error)
  if (appError.status >= 500) {
    logger.error({ err: error, requestId: req.id }, 'Unhandled request error')
  }
  const exposeDetails = appError.status < 500 || !isProduction
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(exposeDetails && appError.details !== undefined ? { details: appError.details } : {}),
      requestId: req.id,
    },
  })
}
