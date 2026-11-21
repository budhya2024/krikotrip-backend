import { z } from 'zod'
import { AppError } from '@/shared/errors'

export const parseInput = <Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> => {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new AppError('VALIDATION_FAILED', 'Request validation failed', z.flattenError(result.error))
  }
  return result.data
}
