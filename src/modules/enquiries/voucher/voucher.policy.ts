import type { EnquiryStatus } from '@/db/schema'
import { businessTimeZone } from '@/shared/clock'
import { AppError } from '@/shared/errors'
import { formatInrCode } from '@/shared/money'
import { BOOKED_ENQUIRY_STATUSES, isValidIsoDate } from '../enquiry.policy'
import type {
  VoucherAgencyContact,
  VoucherBooking,
  VoucherDocument,
  VoucherField,
  VoucherPayments,
  VoucherSection,
  VoucherSource,
} from './voucher.types'

type VoucherStatus = (typeof BOOKED_ENQUIRY_STATUSES)[number]

const voucherStatusLabels: Record<VoucherStatus, string> = {
  confirmed: 'Confirmed',
  completed: 'Completed',
}

export const voucherBrandName = 'KrikoTrips'

export const voucherFooterNote = 'Please carry this voucher (printed or on your phone) during your trip.'

const calendarDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

const issueDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: businessTimeZone,
})

export const isVoucherStatus = (status: EnquiryStatus): status is VoucherStatus =>
  BOOKED_ENQUIRY_STATUSES.some((bookedStatus) => bookedStatus === status)

export const assertVoucherAvailable = (status: EnquiryStatus): VoucherStatus => {
  if (!isVoucherStatus(status)) {
    throw new AppError('CONFLICT', 'A voucher is available once your booking is confirmed')
  }
  return status
}

export const voucherFileName = (reference: string) =>
  `krikotrip-voucher-${reference.replace(/[^A-Za-z0-9-]/g, '')}.pdf`

export const formatTravelDate = (value: string) =>
  isValidIsoDate(value) ? calendarDateFormatter.format(new Date(`${value}T00:00:00.000Z`)) : value

export const formatIssueDate = (instant: Date) => issueDateFormatter.format(instant)

const countOf = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`

const presentOnly = <T>(items: ReadonlyArray<T | null>): T[] => items.filter((item): item is T => item !== null)

export const describeTravellers = (
  booking: Pick<VoucherBooking, 'travellers' | 'adults' | 'children'> &
    Partial<Pick<VoucherBooking, 'infants' | 'seniors'>>,
): string => {
  const guests = countOf(booking.travellers, 'Guest', 'Guests')
  if (booking.adults === null || booking.children === null) return guests
  const split = presentOnly([
    booking.adults > 0 ? countOf(booking.adults, 'Adult', 'Adults') : null,
    booking.children > 0 ? countOf(booking.children, 'Child', 'Children') : null,
    booking.infants ? countOf(booking.infants, 'Infant', 'Infants') : null,
    booking.seniors ? countOf(booking.seniors, 'Senior', 'Seniors') : null,
  ])
  return split.length > 0 ? split.join(', ') : guests
}

export const describeDuration = (days: number | null, nights: number | null): string | null => {
  const parts = presentOnly([
    days ? countOf(days, 'Day', 'Days') : null,
    nights ? countOf(nights, 'Night', 'Nights') : null,
  ])
  return parts.length > 0 ? parts.join(' / ') : null
}

const fieldOf = (label: string, value: string | null): VoucherField | null => {
  const text = value?.trim()
  return text ? { label, value: text } : null
}

const sectionOf = (title: string, fields: ReadonlyArray<VoucherField | null>): VoucherSection | null => {
  const present = presentOnly(fields)
  return present.length > 0 ? { title, fields: present } : null
}

const phoneOf = (booking: VoucherBooking) =>
  booking.phone.trim() ? `${booking.phoneCountryCode} ${booking.phone}`.trim() : null

const travellerSection = (booking: VoucherBooking) =>
  sectionOf('Traveller', [
    fieldOf('Name', booking.customerName),
    fieldOf('Email', booking.customerEmail),
    fieldOf('Phone', phoneOf(booking)),
  ])

const tripSection = (booking: VoucherBooking) =>
  sectionOf('Trip', [
    fieldOf('Package', booking.packageTitle),
    fieldOf('Destination', booking.destinationName),
    fieldOf('Travel Date', booking.travelDate ? formatTravelDate(booking.travelDate) : null),
    fieldOf('Duration', describeDuration(booking.packageDays, booking.packageNights)),
    fieldOf('Travellers', describeTravellers(booking)),
  ])

const staySection = (booking: VoucherBooking) =>
  sectionOf('Stay & Logistics', [
    fieldOf('Hotel', booking.hotelCategory),
    fieldOf('Meal Plan', booking.mealPlan),
    fieldOf('Pickup Point', booking.pickupPoint),
  ])

const paymentSection = (payments: VoucherPayments) =>
  sectionOf('Payment Summary', [
    payments.finalPricePaise === null ? null : fieldOf('Total Price', formatInrCode(payments.finalPricePaise)),
    fieldOf('Amount Paid', formatInrCode(payments.receivedPaise)),
    payments.balancePaise === null ? null : fieldOf('Balance Due', formatInrCode(Math.max(0, payments.balancePaise))),
  ])

const contactSection = (agency: VoucherAgencyContact) =>
  sectionOf('Contact Us', [
    fieldOf('Agency', agency.agencyName),
    fieldOf('Phone', agency.supportPhone),
    fieldOf('WhatsApp', agency.whatsappNumber),
    fieldOf('Email', agency.contactEmail),
    fieldOf('Address', agency.address),
  ])

export const buildVoucherDocument = ({ booking, payments, agency, issuedAt }: VoucherSource): VoucherDocument => ({
  brandName: voucherBrandName,
  title: 'Booking Voucher',
  reference: booking.reference,
  issuedOn: formatIssueDate(issuedAt),
  statusLabel: voucherStatusLabels[assertVoucherAvailable(booking.status)],
  sections: presentOnly([
    travellerSection(booking),
    tripSection(booking),
    staySection(booking),
    paymentSection(payments),
    agency ? contactSection(agency) : null,
  ]),
  footerNote: voucherFooterNote,
})
