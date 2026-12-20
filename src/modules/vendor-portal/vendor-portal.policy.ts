import { createHash, randomBytes } from 'node:crypto'
import type { EnquirySource, EnquiryStatus, EnquiryVendorLeadStatus } from '@/db/schema/enquiries'
import type {
  VendorAvailabilitySetting,
  VendorMemberStatus,
  VendorPortalRole,
  VendorStatus,
} from '@/db/schema/vendors'
import { datePartsInZone } from '@/shared/clock'
import { AppError } from '@/shared/errors'

export type PortalLeadStatus = 'new' | 'accepted' | 'rejected' | 'converted'
export type PortalTourStatus = 'upcoming' | 'ongoing' | 'completed' | 'cancelled'
export type PortalAvailability = 'available' | 'near_capacity' | 'unavailable'
export type PortalLeadSource = 'website' | 'callback' | 'phone' | 'other'
export type PortalPayoutProgress = 'paid' | 'partial' | 'pending'
export type DashboardPeriod = 'today' | 'week' | 'month' | 'year' | 'all'
export type InvitationState = 'valid' | 'expired' | 'invalid'
export type TourStatusTarget = 'ongoing' | 'completed'
export type LeadDecision = 'accepted' | 'declined'

export const INVITE_TTL_MS = 72 * 60 * 60 * 1000
export const NEAR_CAPACITY_RATIO = 0.8
export const RESPONSE_TIME_WINDOW_DAYS = 90
export const DECLINE_NOTE_MIN_LENGTH = 5

const millisecondsPerMinute = 60 * 1000
const millisecondsPerHour = 60 * millisecondsPerMinute
const millisecondsPerDay = 24 * millisecondsPerHour
const businessUtcOffset = '+05:30'

const convertedEnquiryStatuses: ReadonlySet<EnquiryStatus> = new Set(['confirmed', 'completed'])

export const isConvertedEnquiry = (status: EnquiryStatus, confirmedAt: Date | null): boolean =>
  convertedEnquiryStatuses.has(status) || confirmedAt !== null

export const resolvePortalLeadStatus = (input: {
  vendorLeadStatus: EnquiryVendorLeadStatus
  enquiryStatus: EnquiryStatus
  confirmedAt: Date | null
}): PortalLeadStatus | null => {
  switch (input.vendorLeadStatus) {
    case 'sent_to_vendor':
      return 'new'
    case 'declined':
      return 'rejected'
    case 'accepted':
      return isConvertedEnquiry(input.enquiryStatus, input.confirmedAt) ? 'converted' : 'accepted'
    case 'unassigned':
      return null
  }
}

export const canSeeCustomerContact = (status: PortalLeadStatus): boolean =>
  status === 'accepted' || status === 'converted'

export const firstNameOf = (fullName: string): string => fullName.trim().split(/\s+/)[0] ?? ''

export interface LeadContact {
  name: string
  email: string | null
  phone: string | null
  phoneCountryCode: string | null
  message: string | null
}

export const redactLeadContact = (contact: LeadContact, status: PortalLeadStatus): LeadContact => {
  if (canSeeCustomerContact(status)) return contact
  return { name: firstNameOf(contact.name), email: null, phone: null, phoneCountryCode: null, message: null }
}

export const resolveResponseDeadline = (assignedAt: Date | null, responseHours: number): Date | null =>
  assignedAt ? new Date(assignedAt.getTime() + responseHours * millisecondsPerHour) : null

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/

export const addDaysToIsoDate = (isoDate: string, days: number): string | null => {
  if (!isoDatePattern.test(isoDate)) return null
  const start = new Date(`${isoDate}T00:00:00.000Z`)
  if (Number.isNaN(start.getTime())) return null
  return new Date(start.getTime() + days * millisecondsPerDay).toISOString().slice(0, 10)
}

export const resolveReturnDate = (input: {
  returnDate: string | null
  travelDate: string | null
  packageNights: number | null
}): string | null => {
  if (input.returnDate) return input.returnDate
  if (!input.travelDate || input.packageNights === null) return null
  return addDaysToIsoDate(input.travelDate, input.packageNights)
}

export const resolveTourStatus = (status: EnquiryStatus, tripStartedAt: Date | null): PortalTourStatus => {
  if (status === 'cancelled') return 'cancelled'
  if (status === 'completed') return 'completed'
  return tripStartedAt ? 'ongoing' : 'upcoming'
}

export const resolveVendorAvailability = (input: {
  setting: VendorAvailabilitySetting
  activeBookings: number
  maxActiveBookings: number | null
}): PortalAvailability => {
  if (input.setting === 'unavailable') return 'unavailable'
  if (input.maxActiveBookings !== null && input.activeBookings >= input.maxActiveBookings * NEAR_CAPACITY_RATIO) {
    return 'near_capacity'
  }
  return 'available'
}

export const averageResponseMinutes = (
  responses: ReadonlyArray<{ assignedAt: Date; respondedAt: Date }>,
): number | null => {
  const durations = responses
    .map((response) => response.respondedAt.getTime() - response.assignedAt.getTime())
    .filter((duration) => duration >= 0)
  if (durations.length === 0) return null
  const total = durations.reduce((sum, duration) => sum + duration, 0)
  return Math.round(total / durations.length / millisecondsPerMinute)
}

const leadSourceByEnquirySource: Record<EnquirySource, PortalLeadSource> = {
  package_booking: 'website',
  hero_search: 'website',
  callback_request: 'callback',
  admin: 'phone',
  chatbot: 'other',
}

export const resolveLeadSource = (source: EnquirySource): PortalLeadSource => leadSourceByEnquirySource[source]

export const resolvePayoutProgress = (bookingValuePaise: number | null, paidPaise: number): PortalPayoutProgress => {
  if (paidPaise <= 0) return 'pending'
  if (bookingValuePaise === null || paidPaise >= bookingValuePaise) return 'paid'
  return 'partial'
}

export const leadResponseNoteIssue = (decision: LeadDecision, note: string | null | undefined): string | null => {
  if (decision !== 'declined') return null
  const trimmed = note?.trim() ?? ''
  return trimmed.length >= DECLINE_NOTE_MIN_LENGTH
    ? null
    : `Give a reason of at least ${DECLINE_NOTE_MIN_LENGTH} characters to decline a lead`
}

export const assertLeadConvertible = (status: PortalLeadStatus): void => {
  if (status === 'converted') {
    throw new AppError('CONFLICT', 'This lead is already a booking')
  }
  if (status !== 'accepted') {
    throw new AppError('CONFLICT', 'Only accepted leads can be converted to a booking')
  }
}

export const businessDateOf = (instant: Date): string => {
  const { year, month, day } = datePartsInZone(instant)
  return `${year}-${month}-${day}`
}

export const startOfBusinessDate = (isoDate: string): Date => new Date(`${isoDate}T00:00:00${businessUtcOffset}`)

export interface TourStatusChange {
  startsTrip: boolean
  completes: boolean
}

export const resolveTourStatusChange = (input: {
  current: PortalTourStatus
  target: TourStatusTarget
  travelDate: string | null
  today: string
}): TourStatusChange => {
  if (input.current === 'completed' || input.current === 'cancelled') {
    throw new AppError('CONFLICT', `This tour is already ${input.current}`)
  }
  if (input.target === 'ongoing' && input.current === 'ongoing') {
    throw new AppError('CONFLICT', 'This tour is already ongoing')
  }
  if (!input.travelDate) {
    throw new AppError('CONFLICT', 'This booking has no travel date yet')
  }
  if (input.today < input.travelDate) {
    throw new AppError('CONFLICT', 'Tour status can be changed from the travel date onwards')
  }
  return {
    startsTrip: input.target === 'ongoing',
    completes: input.target === 'completed',
  }
}

export interface DashboardRange {
  fromDate: string | null
  toDate: string | null
  start: Date | null
  endExclusive: Date | null
}

const periodStartDate = (period: Exclude<DashboardPeriod, 'all'>, today: string): string => {
  switch (period) {
    case 'today':
      return today
    case 'week':
      return addDaysToIsoDate(today, -6) ?? today
    case 'month':
      return `${today.slice(0, 7)}-01`
    case 'year':
      return `${today.slice(0, 4)}-01-01`
  }
}

export const resolveDashboardRange = (
  input: { period: DashboardPeriod; from?: string | undefined; to?: string | undefined },
  now: Date,
): DashboardRange => {
  const today = businessDateOf(now)
  const explicitRange = input.from !== undefined || input.to !== undefined
  const fromDate = explicitRange
    ? input.from ?? null
    : input.period === 'all' ? null : periodStartDate(input.period, today)
  const toDate = explicitRange ? input.to ?? null : input.period === 'all' ? null : today
  if (fromDate && toDate && fromDate > toDate) {
    throw new AppError('BAD_REQUEST', 'The start date must be on or before the end date')
  }
  const dayAfterTo = toDate ? addDaysToIsoDate(toDate, 1) : null
  return {
    fromDate,
    toDate,
    start: fromDate ? startOfBusinessDate(fromDate) : null,
    endExclusive: dayAfterTo ? startOfBusinessDate(dayAfterTo) : null,
  }
}

export const generateInviteToken = (): string => randomBytes(32).toString('base64url')

export const hashInviteToken = (token: string): string => createHash('sha256').update(token).digest('hex')

export const inviteExpiryFrom = (now: Date): Date => new Date(now.getTime() + INVITE_TTL_MS)

export const buildInviteUrl = (portalUrl: string, token: string): string =>
  `${portalUrl.replace(/\/+$/, '')}/accept-invite?token=${encodeURIComponent(token)}`

export interface InvitableMember {
  status: VendorMemberStatus
  inviteTokenHash: string | null
  inviteExpiresAt: Date | null
}

export const resolveInvitationState = (member: InvitableMember, now: Date): InvitationState => {
  if (member.status !== 'invited' || !member.inviteTokenHash || !member.inviteExpiresAt) return 'invalid'
  return member.inviteExpiresAt.getTime() <= now.getTime() ? 'expired' : 'valid'
}

export const isInvitePending = (member: InvitableMember, now: Date): boolean =>
  resolveInvitationState(member, now) === 'valid'

export const PORTAL_NOT_READY_MESSAGE = 'Give this vendor portal login before inviting people'

export const assertVendorReadyForInvites = (vendor: { status: VendorStatus; portalAccess: boolean }): void => {
  if (vendor.status !== 'active' || !vendor.portalAccess) {
    throw new AppError('CONFLICT', PORTAL_NOT_READY_MESSAGE, { reason: 'portal_not_ready' })
  }
}

export const assertMemberInvitable = (status: VendorMemberStatus): void => {
  if (status !== 'invited') {
    throw new AppError('CONFLICT', 'Only members who have not joined yet can be sent an invite')
  }
}

export interface MemberRoleState {
  id: string
  role: VendorPortalRole
  status: VendorMemberStatus
}

export interface MemberChange {
  memberId: string
  role?: VendorPortalRole | undefined
  status?: VendorMemberStatus | undefined
  removed?: boolean | undefined
}

const isActiveAdmin = (member: { role: VendorPortalRole; status: VendorMemberStatus }): boolean =>
  member.role === 'vendor_admin' && member.status === 'active'

const applyMemberChange = (member: MemberRoleState, change: MemberChange): MemberRoleState | null => {
  if (member.id !== change.memberId) return member
  if (change.removed) return null
  return { id: member.id, role: change.role ?? member.role, status: change.status ?? member.status }
}

export const removesLastActiveAdmin = (members: readonly MemberRoleState[], change: MemberChange): boolean => {
  const adminsBefore = members.filter(isActiveAdmin).length
  const adminsAfter = members
    .map((member) => applyMemberChange(member, change))
    .filter((member): member is MemberRoleState => member !== null && isActiveAdmin(member)).length
  return adminsBefore > 0 && adminsAfter === 0
}

export const assertKeepsActiveAdmin = (members: readonly MemberRoleState[], change: MemberChange): void => {
  if (removesLastActiveAdmin(members, change)) {
    throw new AppError('CONFLICT', 'A vendor must keep at least one active vendor admin')
  }
}

export const assertNotSelfRemoval = (actorMemberId: string | null, change: MemberChange): void => {
  if (actorMemberId !== change.memberId) return
  if (change.removed) {
    throw new AppError('CONFLICT', 'You cannot remove yourself')
  }
  if (change.status === 'disabled') {
    throw new AppError('CONFLICT', 'You cannot disable yourself')
  }
}
