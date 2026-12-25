import type { Vendor } from '@/db/schema'
import { AppError } from '@/shared/errors'
import type { BookingRow, LeadRow } from './vendor-portal.repository'
import {
  redactLeadContact,
  resolveLeadSource,
  resolvePayoutProgress,
  resolvePortalLeadStatus,
  resolveResponseDeadline,
  resolveReturnDate,
  resolveTourStatus,
  type PortalLeadStatus,
} from './vendor-portal.policy'

const isoOrNull = (value: Date | null): string | null => (value ? value.toISOString() : null)

const portalStatusOf = (row: LeadRow): PortalLeadStatus => {
  const status = resolvePortalLeadStatus({
    vendorLeadStatus: row.enquiry.vendorLeadStatus,
    enquiryStatus: row.enquiry.status,
    confirmedAt: row.enquiry.confirmedAt,
  })
  if (!status) {
    throw new AppError('NOT_FOUND', 'Lead not found')
  }
  return status
}

const returnDateOf = (row: LeadRow): string | null =>
  resolveReturnDate({
    returnDate: row.enquiry.returnDate,
    travelDate: row.enquiry.travelDate,
    packageNights: row.packageNights,
  })

const packageTitleOf = (row: LeadRow): string | null => row.enquiry.packageTitleSnapshot ?? row.packageTitle

export const toVendorLead = (row: LeadRow, responseHours: number) => {
  const enquiry = row.enquiry
  const status = portalStatusOf(row)
  const contact = redactLeadContact(
    {
      name: enquiry.customerName,
      email: enquiry.customerEmail,
      phone: enquiry.phone,
      phoneCountryCode: enquiry.phoneCountryCode,
      message: enquiry.message,
    },
    status,
  )
  return {
    id: enquiry.id,
    reference: enquiry.reference,
    status,
    customerName: contact.name,
    customerEmail: contact.email,
    customerPhone: contact.phone,
    phoneCountryCode: contact.phoneCountryCode,
    originCity: enquiry.originCity,
    destination: row.destinationName,
    packageTitle: packageTitleOf(row),
    packageCategory: row.packageCategory,
    travelDate: enquiry.travelDate,
    returnDate: returnDateOf(row),
    travellers: enquiry.travellers,
    adults: enquiry.adults,
    children: enquiry.children,
    infants: enquiry.infants,
    seniors: enquiry.seniors,
    durationPreference: enquiry.durationPreference,
    travelMode: enquiry.travelMode,
    itineraryStyle: enquiry.itineraryStyle,
    budgetPaise: enquiry.budgetPaise,
    vendorPayoutPaise: enquiry.vendorPayoutPaise,
    message: contact.message,
    hotelCategory: enquiry.hotelCategory,
    mealPlan: enquiry.mealPlan,
    pickupPoint: enquiry.pickupPoint,
    source: resolveLeadSource(enquiry.source),
    assignedAt: isoOrNull(enquiry.vendorAssignedAt),
    responseDeadline: isoOrNull(resolveResponseDeadline(enquiry.vendorAssignedAt, responseHours)),
    respondedAt: isoOrNull(enquiry.vendorRespondedAt),
    rejectionReason: status === 'rejected' ? enquiry.vendorResponseNote : null,
    createdAt: enquiry.createdAt.toISOString(),
  }
}

export type VendorLeadView = ReturnType<typeof toVendorLead>

export interface BookingContext {
  vendor: Pick<Vendor, 'contactPerson' | 'phone'>
  itineraryTitles: ReadonlyMap<string, string[]>
}

export const toVendorBooking = (row: BookingRow, context: BookingContext) => {
  const enquiry = row.enquiry
  return {
    id: enquiry.id,
    reference: enquiry.reference,
    leadId: enquiry.id,
    customerName: enquiry.customerName,
    customerEmail: enquiry.customerEmail,
    customerPhone: enquiry.phone,
    phoneCountryCode: enquiry.phoneCountryCode,
    destination: row.destinationName,
    packageTitle: packageTitleOf(row),
    tourStartDate: enquiry.travelDate,
    tourEndDate: returnDateOf(row),
    travellers: enquiry.travellers,
    adults: enquiry.adults,
    children: enquiry.children,
    infants: enquiry.infants,
    seniors: enquiry.seniors,
    bookingValuePaise: enquiry.vendorPayoutPaise,
    payoutPaidPaise: row.payoutPaidPaise,
    payoutStatus: resolvePayoutProgress(enquiry.vendorPayoutPaise, row.payoutPaidPaise),
    customerPaymentStatus: enquiry.paymentStatus,
    tourStatus: resolveTourStatus(enquiry.status, enquiry.tripStartedAt),
    confirmedAt: isoOrNull(enquiry.confirmedAt),
    startedAt: isoOrNull(enquiry.tripStartedAt),
    completedAt: isoOrNull(enquiry.completedAt),
    hotelCategory: enquiry.hotelCategory,
    mealPlan: enquiry.mealPlan,
    transportMode: row.transportMode,
    coordinatorName: enquiry.vendorCoordinatorName ?? context.vendor.contactPerson,
    coordinatorPhone: enquiry.vendorCoordinatorPhone ?? context.vendor.phone,
    itinerarySummary: enquiry.packageId ? context.itineraryTitles.get(enquiry.packageId) ?? [] : [],
  }
}

export type VendorBookingView = ReturnType<typeof toVendorBooking>
