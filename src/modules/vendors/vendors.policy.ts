import { AppError } from '@/shared/errors'
import type {
  VendorCategory,
  VendorMemberStatus,
  VendorPayoutStatus,
  VendorPortalRole,
  VendorStatus,
} from '@/db/schema/vendors'
import type { EnquiryStatus, EnquiryVendorLeadStatus } from '@/db/schema/enquiries'

export type {
  VendorCategory,
  VendorStatus,
  VendorPortalRole,
  VendorMemberStatus,
  VendorPayoutStatus,
}

export const ALLOWED_VENDOR_STATUS_TRANSITIONS: Record<
  VendorStatus,
  readonly VendorStatus[]
> = {
  pending_approval: ['active', 'suspended'],
  active: ['suspended'],
  suspended: ['active'],
} as const

export const canTransitionVendorStatus = (
  from: VendorStatus,
  to: VendorStatus,
): boolean => {
  if (from === to) return false
  return ALLOWED_VENDOR_STATUS_TRANSITIONS[from]?.includes(to) ?? false
}

export const getAllowedVendorTransitions = (
  status: VendorStatus,
): VendorStatus[] => {
  return [...(ALLOWED_VENDOR_STATUS_TRANSITIONS[status] ?? [])]
}

export const assertValidVendorTransition = (
  from: VendorStatus,
  to: VendorStatus,
): void => {
  if (!canTransitionVendorStatus(from, to)) {
    throw new AppError(
      'BAD_REQUEST',
      `Invalid vendor status transition from '${from}' to '${to}'`,
    )
  }
}

export const ALLOWED_PAYOUT_STATUS_TRANSITIONS: Record<
  VendorPayoutStatus,
  readonly VendorPayoutStatus[]
> = {
  pending: ['processing', 'paid', 'cancelled'],
  processing: ['paid', 'failed', 'cancelled'],
  failed: ['pending', 'cancelled'],
  paid: [],
  cancelled: [],
} as const

export const canTransitionPayoutStatus = (
  from: VendorPayoutStatus,
  to: VendorPayoutStatus,
): boolean => {
  if (from === to) return false
  return ALLOWED_PAYOUT_STATUS_TRANSITIONS[from]?.includes(to) ?? false
}

export const assertValidPayoutTransition = (
  from: VendorPayoutStatus,
  to: VendorPayoutStatus,
): void => {
  if (!canTransitionPayoutStatus(from, to)) {
    throw new AppError(
      'BAD_REQUEST',
      `Invalid payout status transition from '${from}' to '${to}'`,
    )
  }
}

export const assertValidCommission = (percent: number): void => {
  if (Number.isNaN(percent) || percent < 0 || percent > 100) {
    throw new AppError(
      'BAD_REQUEST',
      'Commission percent must be a valid number between 0 and 100',
    )
  }
}

export const assertValidTourRating = (rating: number): void => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new AppError(
      'BAD_REQUEST',
      'Tour rating must be an integer between 1 and 5',
    )
  }
}

export interface VendorLeadAssignmentResult {
  vendorLeadStatus: EnquiryVendorLeadStatus
  assignedVendorId: string | null
}

export const resolveVendorLeadAssignment = (
  vendorId: string | null,
): VendorLeadAssignmentResult => {
  if (!vendorId) {
    return {
      vendorLeadStatus: 'unassigned',
      assignedVendorId: null,
    }
  }

  return {
    vendorLeadStatus: 'sent_to_vendor',
    assignedVendorId: vendorId,
  }
}

export interface VendorLeadResponseInput {
  currentEnquiryStatus: EnquiryStatus
  currentVendorLeadStatus: EnquiryVendorLeadStatus
  decision: 'accepted' | 'declined'
  assignedVendorId: string | null
}

export interface VendorLeadResponseResult {
  nextEnquiryStatus: EnquiryStatus
  nextVendorLeadStatus: EnquiryVendorLeadStatus
  statusChanged: boolean
}

export const resolveVendorLeadResponse = (
  input: VendorLeadResponseInput,
): VendorLeadResponseResult => {
  if (!input.assignedVendorId) {
    throw new AppError(
      'BAD_REQUEST',
      'Cannot record vendor response for an unassigned enquiry',
    )
  }

  if (input.currentVendorLeadStatus !== 'sent_to_vendor') {
    throw new AppError(
      'BAD_REQUEST',
      `Cannot respond to lead with current lead status '${input.currentVendorLeadStatus}'`,
    )
  }

  if (input.decision === 'accepted') {
    const shouldMoveToInProgress =
      input.currentEnquiryStatus === 'new' ||
      input.currentEnquiryStatus === 'pending'

    return {
      nextEnquiryStatus: shouldMoveToInProgress
        ? 'in_progress'
        : input.currentEnquiryStatus,
      nextVendorLeadStatus: 'accepted',
      statusChanged: shouldMoveToInProgress,
    }
  }

  return {
    nextEnquiryStatus: input.currentEnquiryStatus,
    nextVendorLeadStatus: 'declined',
    statusChanged: false,
  }
}

export const formatVendorCode = (
  category: VendorCategory,
  sequence: number,
): string => {
  const categoryPrefixMap: Record<VendorCategory, string> = {
    tour_operator: 'TO',
    resort_hotel: 'RH',
    transport_fleet: 'TF',
    adventure_guide: 'AG',
  }
  const prefix = categoryPrefixMap[category] || 'VN'
  const padded = String(Math.max(1, sequence)).padStart(4, '0')
  return `VND-${prefix}-${padded}`
}

export const formatRegistrationId = (year: number, sequence: number): string => {
  const padded = String(Math.max(1, sequence)).padStart(4, '0')
  return `VR-${year}-${padded}`
}

export const calculateVendorRatingAverage = (
  ratings: number[],
): { count: number; average: number } => {
  if (!ratings.length) {
    return { count: 0, average: 0 }
  }
  const validRatings = ratings.filter((r) => r >= 1 && r <= 5)
  if (!validRatings.length) {
    return { count: 0, average: 0 }
  }
  const sum = validRatings.reduce((acc, r) => acc + r, 0)
  const average = Math.round((sum / validRatings.length) * 100) / 100
  return { count: validRatings.length, average }
}

export const isSettledPayoutStatus = (status: VendorPayoutStatus): boolean =>
  status === 'paid' || status === 'cancelled'

export const isActivePayoutStatus = (status: VendorPayoutStatus): boolean =>
  status === 'pending' || status === 'processing' || status === 'paid'

export interface PayoutChange {
  amountPaise?: number | undefined
  status?: VendorPayoutStatus | undefined
  paidAt?: string | null | undefined
}

export const assertPayoutEditable = (currentStatus: VendorPayoutStatus, change: PayoutChange): void => {
  const changesMoney = change.amountPaise !== undefined || change.paidAt !== undefined
  const changesStatus = change.status !== undefined && change.status !== currentStatus
  if (isSettledPayoutStatus(currentStatus) && (changesMoney || changesStatus)) {
    throw new AppError('BAD_REQUEST', `A ${currentStatus} payout can only have its reference or notes changed`)
  }
  if (changesStatus && change.status) {
    assertValidPayoutTransition(currentStatus, change.status)
  }
}

export const resolvePayoutPaidAt = (
  status: VendorPayoutStatus,
  requestedPaidAt: string | null | undefined,
  currentPaidAt: Date | null,
  now: Date,
): Date | null => {
  if (status !== 'paid') {
    if (requestedPaidAt) {
      throw new AppError('BAD_REQUEST', 'A payment date can only be set on a paid payout')
    }
    return null
  }
  if (requestedPaidAt) return new Date(requestedPaidAt)
  return currentPaidAt ?? now
}
