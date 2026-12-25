import { z } from 'zod'
import { AppError } from '@/shared/errors'
import { recalculateEstimateForTravellers, type EnquiryStatus, type EstimateSnapshot } from './enquiry.policy'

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
  message?: string | null | undefined
}

export interface FollowUpEnquirySnapshot extends EstimateSnapshot {
  status: EnquiryStatus
  travellers: number
}

export interface EnquiryFollowUpUpdates {
  customerName?: string
  customerEmail?: string | null
  phoneCountryCode?: string
  phone?: string
  travelDate?: string | null
  message?: string | null
  travellers?: number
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
): EnquiryFollowUpUpdates => ({
  ...(changes.customerName !== undefined ? { customerName: changes.customerName } : {}),
  ...(changes.customerEmail !== undefined ? { customerEmail: changes.customerEmail || null } : {}),
  ...(changes.phoneCountryCode !== undefined ? { phoneCountryCode: changes.phoneCountryCode } : {}),
  ...(changes.phone !== undefined ? { phone: changes.phone } : {}),
  ...(changes.travelDate !== undefined ? { travelDate: changes.travelDate || null } : {}),
  ...(changes.message !== undefined ? { message: changes.message || null } : {}),
  ...(changes.travellers !== undefined ? followUpTravellerUpdates(existing, changes.travellers) : {}),
})
