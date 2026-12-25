import type { Vendor } from '@/db/schema'
import type { LeadSettings } from '@/modules/enquiries/lead-offers.repository'
import {
  vendorCancelBlock,
  isOwnedPortalStatus,
  lastVendorCancelDate,
  redactLeadContact,
  resolvePortalLeadStatus,
  type PortalLeadStatus,
} from './lead-offer.policy'
import type { BookingRow, LeadRow } from './vendor-portal.repository'
import {
  resolveLeadSource,
  resolvePayoutProgress,
  resolveResponseDeadline,
  resolveReturnDate,
  resolveTourStatus,
} from './vendor-portal.policy'

type TripRow = Pick<LeadRow, 'enquiry' | 'packageNights' | 'packageTitle'>

const isoOrNull = (value: Date | null): string | null => (value ? value.toISOString() : null)

export interface LeadViewContext {
  settings: LeadSettings
  today: string
}

export const portalStatusOf = (lead: Pick<LeadRow, 'enquiry' | 'offer'>): PortalLeadStatus =>
  resolvePortalLeadStatus({
    vendorId: lead.offer.vendorId,
    offerStatus: lead.offer.status,
    enquiryStatus: lead.enquiry.status,
    confirmedAt: lead.enquiry.confirmedAt,
    vendorLeadStatus: lead.enquiry.vendorLeadStatus,
    assignedVendorId: lead.enquiry.assignedVendorId,
  })

const cancellationOf = (row: LeadRow, status: PortalLeadStatus, context: LeadViewContext) => {
  if (!isOwnedPortalStatus(status)) return { canCancel: false, cancelUntil: null, cancelBlockedReason: null }
  const travelDate = row.enquiry.travelDate
  const cancelBlockedReason = vendorCancelBlock({
    enquiryStatus: row.enquiry.status,
    tripStartedAt: row.enquiry.tripStartedAt,
    hasVendorPayments: row.vendorPaymentsRecorded,
    travelDate,
    cutoffDays: context.settings.vendorCancelCutoffDays,
    today: context.today,
  })
  return {
    canCancel: cancelBlockedReason === null,
    cancelUntil: travelDate ? lastVendorCancelDate(travelDate, context.settings.vendorCancelCutoffDays) : null,
    cancelBlockedReason,
  }
}

const returnDateOf = (row: TripRow): string | null =>
  resolveReturnDate({
    returnDate: row.enquiry.returnDate,
    travelDate: row.enquiry.travelDate,
    packageNights: row.packageNights,
  })

const packageTitleOf = (row: TripRow): string | null => row.enquiry.packageTitleSnapshot ?? row.packageTitle

export const toVendorLead = (row: LeadRow, context: LeadViewContext) => {
  const { enquiry, offer } = row
  const status = portalStatusOf(row)
  const cancellation = cancellationOf(row, status, context)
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
    assignedAt: offer.sentAt.toISOString(),
    responseDeadline:
      status === 'new' ? isoOrNull(resolveResponseDeadline(offer.sentAt, context.settings.vendorResponseHours)) : null,
    respondedAt: isoOrNull(offer.respondedAt),
    rejectionReason: status === 'rejected' ? offer.note : null,
    cancelReason: status === 'cancelled' ? offer.note : null,
    canCancel: cancellation.canCancel,
    cancelUntil: cancellation.cancelUntil,
    cancelBlockedReason: cancellation.cancelBlockedReason,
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
