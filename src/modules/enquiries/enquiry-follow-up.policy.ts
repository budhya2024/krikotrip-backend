import { z } from 'zod'
import { AppError } from '@/shared/errors'
import {
  assertValidTravellerSplit,
  recalculateEstimateForTravellers,
  type EnquiryDurationPreference,
  type EnquiryItineraryStyle,
  type EnquiryStatus,
  type EnquiryTravelMode,
  type EstimateSnapshot,
} from './enquiry.policy'

export const ENQUIRY_FOLLOW_UP_PURPOSE = 'enquiry_follow_up'

const FOLLOW_UP_OPEN_STATUSES: readonly EnquiryStatus[] = ['new', 'pending', 'in_progress']

const followUpClaimsSchema = z.object({
  enquiryId: z.string().min(1),
  purpose: z.literal(ENQUIRY_FOLLOW_UP_PURPOSE),
})

export interface EnquiryFollowUpChanges {
  customerName?: string | undefined
  customerEmail?: string | null | undefined
  phoneCountryCode?: string | undefined
  phone?: string | undefined
  travelDate?: string | null | undefined
  travellers?: number | undefined
  adults?: number | undefined
  children?: number | undefined
  infants?: number | undefined
  seniors?: number | undefined
  durationPreference?: EnquiryDurationPreference | undefined
  travelMode?: EnquiryTravelMode | undefined
  itineraryStyle?: EnquiryItineraryStyle | undefined
  message?: string | null | undefined
}

export interface FollowUpEnquirySnapshot extends EstimateSnapshot {
  status: EnquiryStatus
  travellers: number
  adults: number | null
  children: number | null
  infants: number | null
  seniors: number | null
}

export interface EnquiryFollowUpUpdates {
  customerName?: string
  customerEmail?: string | null
  phoneCountryCode?: string
  phone?: string
  travelDate?: string | null
  message?: string | null
  travellers?: number
  adults?: number
  children?: number
  infants?: number
  seniors?: number
  durationPreference?: EnquiryDurationPreference
  travelMode?: EnquiryTravelMode
  itineraryStyle?: EnquiryItineraryStyle
  estimatePaise?: number
  finalPricePaise?: number
}

const followUpForbidden = () => new AppError('FORBIDDEN', 'This enquiry can no longer be updated')

export const requireFollowUpEnquiryId = (claims: unknown): string => {
  const parsed = followUpClaimsSchema.safeParse(claims)
  if (!parsed.success) throw followUpForbidden()
  return parsed.data.enquiryId
}

export const assertFollowUpTokenMatches = (tokenEnquiryId: string, enquiryId: string): void => {
  if (tokenEnquiryId !== enquiryId) throw followUpForbidden()
}

export const completesBookingForm = (changes: EnquiryFollowUpChanges): boolean =>
  changes.durationPreference !== undefined && changes.travelMode !== undefined && changes.itineraryStyle !== undefined

export const assertFollowUpOpen = (status: EnquiryStatus): void => {
  if (!FOLLOW_UP_OPEN_STATUSES.includes(status)) {
    throw new AppError('CONFLICT', `This ${status} enquiry can no longer be updated`)
  }
}

const followUpTravellerUpdates = (
  existing: FollowUpEnquirySnapshot,
  travellers: number,
): EnquiryFollowUpUpdates => {
  if (travellers === existing.travellers) return {}
  return existing.status === 'new' ? recalculateEstimateForTravellers(existing, travellers) : { travellers }
}

export const buildFollowUpUpdates = (
  existing: FollowUpEnquirySnapshot,
  changes: EnquiryFollowUpChanges,
): EnquiryFollowUpUpdates => {
  const updates: EnquiryFollowUpUpdates = {
    ...(changes.customerName !== undefined ? { customerName: changes.customerName } : {}),
    ...(changes.customerEmail !== undefined ? { customerEmail: changes.customerEmail || null } : {}),
    ...(changes.phoneCountryCode !== undefined ? { phoneCountryCode: changes.phoneCountryCode } : {}),
    ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
    ...(changes.travelDate !== undefined ? { travelDate: changes.travelDate || null } : {}),
    ...(changes.message !== undefined ? { message: changes.message || null } : {}),
    ...(changes.adults !== undefined ? { adults: changes.adults } : {}),
    ...(changes.children !== undefined ? { children: changes.children } : {}),
    ...(changes.infants !== undefined ? { infants: changes.infants } : {}),
    ...(changes.seniors !== undefined ? { seniors: changes.seniors } : {}),
    ...(changes.durationPreference !== undefined ? { durationPreference: changes.durationPreference } : {}),
    ...(changes.travelMode !== undefined ? { travelMode: changes.travelMode } : {}),
    ...(changes.itineraryStyle !== undefined ? { itineraryStyle: changes.itineraryStyle } : {}),
    ...(changes.travellers !== undefined ? followUpTravellerUpdates(existing, changes.travellers) : {}),
  }
  assertValidTravellerSplit({
    travellers: updates.travellers ?? existing.travellers,
    adults: updates.adults ?? existing.adults,
    children: updates.children ?? existing.children,
    infants: updates.infants ?? existing.infants,
    seniors: updates.seniors ?? existing.seniors,
  })
  return updates
}
