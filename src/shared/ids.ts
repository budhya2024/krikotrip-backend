import { uuidv7 } from 'uuidv7'
import { datePartsInZone } from '@/shared/clock'

export const newId = () => uuidv7()

const padNumber = (value: number, length: number) => {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError('Sequence values must be positive integers')
  }
  return value.toString().padStart(length, '0')
}

export const formatEnquiryReference = (createdAt: Date, sequence: number) => {
  const { year, month } = datePartsInZone(createdAt)
  return `KT-${year.slice(-2)}${month}-${padNumber(sequence, 6)}`
}

export const destinationCode = (slug: string) => {
  const letters = slug.replace(/[^a-z]/gi, '').toUpperCase()
  if (letters.length < 3) {
    throw new RangeError('Destination slug needs at least three letters')
  }
  return letters.slice(0, 3)
}

export const formatVendorCode = (destinationSlug: string, sequence: number) =>
  `VND-${destinationCode(destinationSlug)}-${padNumber(sequence, 2)}`

export const formatVendorRegistrationId = (registeredAt: Date, sequence: number) =>
  `VR-${datePartsInZone(registeredAt).year}-${padNumber(sequence, 4)}`

export const formatReceiptNumber = (createdAt: Date, sequence: number) => {
  const { year, month } = datePartsInZone(createdAt)
  return `RCP-${year.slice(-2)}${month}-${padNumber(sequence, 6)}`
}
