import { z } from 'zod'
import { AppError } from '@/shared/errors'

export const parseInput = <Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> => {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new AppError('VALIDATION_FAILED', 'Request validation failed', z.flattenError(result.error))
  }
  return result.data
}

const INDIA_COUNTRY_CODE = '+91'
const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/

export const phoneCountryCodeSchema = z.string().trim().regex(/^\+\d{1,4}$/, 'Invalid country code')

export const phoneNumberSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\d{6,15}$/, 'Phone number must be 6 to 15 digits'))

export const personNameSchema = z.string().trim().min(2, 'Name is too short').max(100, 'Name is too long')

export const isValidPhoneForCountry = (countryCode: string | null | undefined, phone: string | null | undefined) =>
  !countryCode || !phone || countryCode !== INDIA_COUNTRY_CODE || INDIAN_MOBILE_PATTERN.test(phone)

export const indianMobileIssue = {
  message: 'Indian mobile numbers must be 10 digits starting with 6, 7, 8 or 9',
  path: ['phone'],
}
