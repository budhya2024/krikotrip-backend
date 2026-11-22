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

const toAppError = (error: unknown) => {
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
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code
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
