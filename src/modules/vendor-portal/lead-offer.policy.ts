import type { EnquiryStatus, EnquiryVendorLeadStatus, EnquiryVendorOfferStatus } from '@/db/schema/enquiries'
import { isClosedEnquiryStatus, type EnquiryDurationPreference } from '@/modules/enquiries/enquiry.policy'
import { AppError } from '@/shared/errors'
import { addDaysToIsoDate, isConvertedEnquiry } from './vendor-portal.policy'

export type PortalLeadStatus =
  | 'new'
  | 'accepted'
  | 'converted'
  | 'rejected'
  | 'taken'
  | 'closed'
  | 'cancelled'
  | 'reassigned'

export const LEAD_CANCEL_REASON_MIN_LENGTH = 5
export const LEAD_CANCEL_REASON_MAX_LENGTH = 500
export const LEAD_TAKEN_MESSAGE = 'Another partner has already accepted this lead'
export const LEAD_NO_LONGER_OPEN_MESSAGE = 'This lead is no longer open to you'
export const VENDOR_PAYMENTS_RECORDED_MESSAGE =
  'You have recorded customer payments for this trip. Call KrikoTrip to cancel it.'

export interface LeadOwnership {
  vendorLeadStatus: EnquiryVendorLeadStatus
  assignedVendorId: string | null
}

export const leadOwnerId = (lead: LeadOwnership): string | null =>
  lead.vendorLeadStatus === 'accepted' ? lead.assignedVendorId : null

export interface PortalLeadStatusInput extends LeadOwnership {
  vendorId: string
  offerStatus: EnquiryVendorOfferStatus
  enquiryStatus: EnquiryStatus
  confirmedAt: Date | null
}

export const resolvePortalLeadStatus = (input: PortalLeadStatusInput): PortalLeadStatus => {
  switch (input.offerStatus) {
    case 'open':
      return isClosedEnquiryStatus(input.enquiryStatus) ? 'closed' : 'new'
    case 'accepted':
      if (input.enquiryStatus === 'cancelled') return 'closed'
      return isConvertedEnquiry(input.enquiryStatus, input.confirmedAt) ? 'converted' : 'accepted'
    case 'declined':
      return 'rejected'
    case 'closed': {
      const ownerId = leadOwnerId(input)
      return ownerId !== null && ownerId !== input.vendorId ? 'taken' : 'closed'
    }
    case 'cancelled':
      return 'cancelled'
    case 'removed':
      return 'reassigned'
  }
}

export const isOwnedPortalStatus = (status: PortalLeadStatus): boolean =>
  status === 'accepted' || status === 'converted'

export interface LeadContact {
  name: string | null
  email: string | null
  phone: string | null
  phoneCountryCode: string | null
  message: string | null
}

export const redactLeadContact = (contact: LeadContact, status: PortalLeadStatus): LeadContact => {
  if (isOwnedPortalStatus(status)) return contact
  return { name: null, email: null, phone: null, phoneCountryCode: null, message: null }
}

export const lastVendorCancelDate = (travelDate: string, cutoffDays: number): string | null =>
  addDaysToIsoDate(travelDate, -(cutoffDays + 1))

export const formatBusinessDate = (isoDate: string): string =>
  new Date(`${isoDate}T00:00:00.000Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

export interface VendorCancelInput {
  enquiryStatus: EnquiryStatus
  tripStartedAt: Date | null
  hasVendorPayments: boolean
  travelDate: string | null
  cutoffDays: number
  today: string
}

export const vendorCancelBlock = (input: VendorCancelInput): string | null => {
  if (isClosedEnquiryStatus(input.enquiryStatus)) {
    return `This ${input.enquiryStatus} trip can no longer be cancelled`
  }
  if (input.tripStartedAt) {
    return 'This trip has already started. Call KrikoTrip to cancel it.'
  }
  if (input.hasVendorPayments) {
    return VENDOR_PAYMENTS_RECORDED_MESSAGE
  }
  const lastDate = input.travelDate ? lastVendorCancelDate(input.travelDate, input.cutoffDays) : null
  if (lastDate && input.today > lastDate) {
    return `The cancellation window closed on ${formatBusinessDate(lastDate)}. Call KrikoTrip to cancel this trip.`
  }
  return null
}

export const assertVendorCanCancel = (input: VendorCancelInput): void => {
  const block = vendorCancelBlock(input)
  if (block) {
    throw new AppError('CONFLICT', block)
  }
}

export interface OfferResponseState extends LeadOwnership {
  vendorId: string
  offerStatus: EnquiryVendorOfferStatus
  enquiryStatus: EnquiryStatus
}

export const assertOfferOpenForResponse = (state: OfferResponseState): void => {
  const ownerId = leadOwnerId(state)
  if (ownerId !== null && ownerId !== state.vendorId) {
    throw new AppError('CONFLICT', LEAD_TAKEN_MESSAGE)
  }
  if (state.offerStatus === 'accepted') {
    throw new AppError('CONFLICT', 'You have already accepted this lead')
  }
  if (
    isClosedEnquiryStatus(state.enquiryStatus) ||
    state.offerStatus !== 'open' ||
    state.vendorLeadStatus !== 'sent_to_vendor'
  ) {
    throw new AppError('CONFLICT', LEAD_NO_LONGER_OPEN_MESSAGE)
  }
}

export const assertLeadOpenForVendorChanges = (status: EnquiryStatus): void => {
  if (isClosedEnquiryStatus(status)) {
    throw new AppError('BAD_REQUEST', `Vendor changes are not allowed on a ${status} enquiry`)
  }
}

export const closesOpenLeadOffers = (status: EnquiryStatus): boolean =>
  status === 'confirmed' || isClosedEnquiryStatus(status)

export const leadStatusForOpenOffers = (openOfferCount: number): EnquiryVendorLeadStatus =>
  openOfferCount > 0 ? 'sent_to_vendor' : 'unassigned'

export interface BroadcastableLead extends LeadOwnership {
  status: EnquiryStatus
  destinationId: string | null
}

export const assertLeadBroadcastable = (lead: BroadcastableLead): void => {
  if (isClosedEnquiryStatus(lead.status)) {
    throw new AppError('CONFLICT', `A ${lead.status} lead cannot be sent to vendors`)
  }
  if (leadOwnerId(lead) !== null) {
    throw new AppError('CONFLICT', 'This lead already has a partner. Remove the partner before sending it to destination vendors.')
  }
  if (!lead.destinationId) {
    throw new AppError('BAD_REQUEST', 'Add a destination to this lead before sending it to vendors')
  }
}

export const canAutoOfferLead = (lead: BroadcastableLead, hasOffers: boolean): boolean =>
  lead.destinationId !== null &&
  !isClosedEnquiryStatus(lead.status) &&
  lead.vendorLeadStatus === 'unassigned' &&
  !hasOffers

export const statusOnLeadOwnership = (status: EnquiryStatus): EnquiryStatus =>
  status === 'new' || status === 'pending' ? 'in_progress' : status

export const statusAfterVendorCancel = (status: EnquiryStatus): EnquiryStatus =>
  status === 'confirmed' || status === 'in_progress' ? 'pending' : status

export const uniqueRecipientEmails = (emails: ReadonlyArray<string | null>): string[] => [
  ...new Set(
    emails.flatMap((email) => {
      const normalized = email?.trim().toLowerCase()
      return normalized ? [normalized] : []
    }),
  ),
]

const durationPreferenceLabels: Record<EnquiryDurationPreference, string> = {
  '3_4_days': '3-4 days',
  '5_6_days': '5-6 days',
  '7_8_days': '7-8 days',
  '8_10_days': '8-10 days',
}

export const durationPreferenceLabel = (preference: EnquiryDurationPreference | null): string | null =>
  preference ? durationPreferenceLabels[preference] : null
