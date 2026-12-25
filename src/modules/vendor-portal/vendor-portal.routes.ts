import { Router, type Request } from 'express'
import { setAuthCookies } from '@/integrations/auth/auth-cookies'
import { getPrincipal, getVendorMember, requireVendorMember } from '@/middleware/authenticate'
import { createRateLimiter } from '@/middleware/rate-limit'
import type { RequestContext } from '@/modules/auth/auth.service'
import {
  listVendorNotifications,
  markAllVendorNotificationsRead,
  markVendorNotificationRead,
} from '@/modules/notifications/vendor-notifications.service'
import { sendData } from '@/shared/http'
import { toEntryChanges } from '@/modules/payments/payments.routes'
import { updatePaymentBodySchema, vendorCollectionBodySchema } from '@/modules/payments/payments.schemas'
import { getVendorSettlement } from '@/modules/payments/settlement.service'
import {
  deleteVendorCollection,
  getVendorBookingPayments,
  recordVendorCollection,
  updateVendorCollection,
} from '@/modules/payments/vendor-collections.service'
import {
  acceptInvitationBodySchema,
  inviteMemberBodySchema,
  invitationParamsSchema,
  memberParamsSchema,
  updateMemberBodySchema,
} from './vendor-members.schemas'
import {
  acceptInvitation,
  getInvitationPreview,
  inviteMember,
  listMembers,
  reinviteMember,
  removeMember,
  updateMember,
  type MemberActor,
} from './vendor-members.service'
import {
  listVendorBookings,
  getVendorBooking,
  updateVendorBookingCoordinator,
  updateVendorTourStatus,
} from './vendor-bookings.service'
import { getVendorDashboard } from './vendor-dashboard.service'
import {
  addVendorLeadNote,
  cancelVendorLead,
  convertVendorLead,
  getVendorLead,
  listVendorLeads,
  respondToVendorLead,
} from './vendor-leads.service'
import { listVendorPortalPayouts } from './vendor-payouts.service'
import {
  addLeadNoteBodySchema,
  cancelLeadBodySchema,
  convertLeadBodySchema,
  coordinatorBodySchema,
  idParamsSchema,
  leadResponseBodySchema,
  listVendorBookingsQuerySchema,
  listVendorLeadsQuerySchema,
  listVendorNotificationsQuerySchema,
  listVendorPayoutsQuerySchema,
  tourStatusBodySchema,
  updateVendorProfileBodySchema,
  vendorDashboardQuerySchema,
} from './vendor-portal.schemas'
import type { PortalActor, PortalAuditContext } from './vendor-portal.types'
import { getVendorSession, updateVendorProfile } from './vendor-profile.service'
import './vendor-members.schemas'
import './vendor-portal.schemas'

const invitationPreviewRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 30 })
const invitationAcceptRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 10 })

const requestContext = (req: Request): RequestContext => ({
  ip: req.ip ?? null,
  userAgent: req.get('user-agent') ?? null,
})

const auditContext = (req: Request): PortalAuditContext => ({
  ip: req.ip || undefined,
  userAgent: req.get('user-agent') || undefined,
  requestId: req.id ? String(req.id) : undefined,
})

const portalActor = (req: Request): PortalActor => ({ ...getVendorMember(req), userId: getPrincipal(req).userId })

const memberActor = (req: Request): MemberActor => {
  const actor = portalActor(req)
  return { type: 'vendor_member', userId: actor.userId, memberId: actor.memberId }
}

const parseId = (req: Request): string => idParamsSchema.parse(req.params).id

const requireLeadManager = requireVendorMember(['vendor_admin', 'vendor_manager'])
const requireVendorAdmin = requireVendorMember(['vendor_admin'])

export const publicVendorInvitationsRouter = Router()

publicVendorInvitationsRouter.post('/accept', invitationAcceptRateLimiter, async (req, res) => {
  const input = acceptInvitationBodySchema.parse(req.body)
  const session = await acceptInvitation(input, requestContext(req))
  setAuthCookies(res, 'vendor', session)
  sendData(res, { user: session.user })
})

publicVendorInvitationsRouter.get('/:token', invitationPreviewRateLimiter, async (req, res) => {
  const { token } = invitationParamsSchema.parse(req.params)
  sendData(res, await getInvitationPreview(token))
})

export const vendorRouter = Router()
vendorRouter.use(requireVendorMember())

vendorRouter.get('/me', async (req, res) => {
  sendData(res, await getVendorSession(portalActor(req)))
})

vendorRouter.patch('/profile', requireVendorAdmin, async (req, res) => {
  const input = updateVendorProfileBodySchema.parse(req.body)
  sendData(res, await updateVendorProfile(portalActor(req), input, auditContext(req)))
})

vendorRouter.get('/dashboard', async (req, res) => {
  const query = vendorDashboardQuerySchema.parse(req.query)
  sendData(res, await getVendorDashboard(getVendorMember(req).vendorId, query))
})

vendorRouter.get('/leads', async (req, res) => {
  const query = listVendorLeadsQuerySchema.parse(req.query)
  res.json(await listVendorLeads(getVendorMember(req).vendorId, query))
})

vendorRouter.get('/leads/:id', async (req, res) => {
  sendData(res, await getVendorLead(getVendorMember(req).vendorId, parseId(req)))
})

vendorRouter.post('/leads/:id/notes', async (req, res) => {
  const input = addLeadNoteBodySchema.parse(req.body)
  sendData(res, await addVendorLeadNote(portalActor(req), parseId(req), input.body), 201)
})

vendorRouter.put('/leads/:id/response', requireLeadManager, async (req, res) => {
  const input = leadResponseBodySchema.parse(req.body)
  sendData(res, await respondToVendorLead(portalActor(req), parseId(req), input, auditContext(req)))
})

vendorRouter.post('/leads/:id/cancel', requireLeadManager, async (req, res) => {
  const input = cancelLeadBodySchema.parse(req.body)
  sendData(res, await cancelVendorLead(portalActor(req), parseId(req), input.reason, auditContext(req)))
})

vendorRouter.post('/leads/:id/convert', requireLeadManager, async (req, res) => {
  const input = convertLeadBodySchema.parse(req.body ?? {})
  sendData(res, await convertVendorLead(portalActor(req), parseId(req), input, auditContext(req)))
})

vendorRouter.get('/bookings', async (req, res) => {
  const query = listVendorBookingsQuerySchema.parse(req.query)
  res.json(await listVendorBookings(getVendorMember(req).vendorId, query))
})

vendorRouter.get('/bookings/:id', async (req, res) => {
  sendData(res, await getVendorBooking(getVendorMember(req).vendorId, parseId(req)))
})

vendorRouter.patch('/bookings/:id/tour-status', requireLeadManager, async (req, res) => {
  const input = tourStatusBodySchema.parse(req.body)
  sendData(res, await updateVendorTourStatus(portalActor(req), parseId(req), input.status, auditContext(req)))
})

vendorRouter.patch('/bookings/:id/coordinator', requireLeadManager, async (req, res) => {
  const input = coordinatorBodySchema.parse(req.body)
  sendData(res, await updateVendorBookingCoordinator(portalActor(req), parseId(req), input, auditContext(req)))
})

vendorRouter.get('/bookings/:id/payments', async (req, res) => {
  sendData(res, await getVendorBookingPayments(portalActor(req), parseId(req)))
})

vendorRouter.post('/bookings/:id/payments', requireLeadManager, async (req, res) => {
  const body = vendorCollectionBodySchema.parse(req.body)
  const input = { ...body, receivedAt: new Date(body.receivedAt) }
  sendData(res, await recordVendorCollection(portalActor(req), parseId(req), input, auditContext(req)), 201)
})

vendorRouter.patch('/payments/:id', requireLeadManager, async (req, res) => {
  const changes = toEntryChanges(updatePaymentBodySchema.parse(req.body))
  sendData(res, await updateVendorCollection(portalActor(req), parseId(req), changes, auditContext(req)))
})

vendorRouter.delete('/payments/:id', requireLeadManager, async (req, res) => {
  sendData(res, await deleteVendorCollection(portalActor(req), parseId(req), auditContext(req)))
})

vendorRouter.get('/settlement', async (req, res) => {
  sendData(res, await getVendorSettlement(getVendorMember(req).vendorId, null))
})

vendorRouter.get('/payouts', async (req, res) => {
  const query = listVendorPayoutsQuerySchema.parse(req.query)
  res.json(await listVendorPortalPayouts(getVendorMember(req).vendorId, query))
})

vendorRouter.get('/notifications', async (req, res) => {
  const query = listVendorNotificationsQuerySchema.parse(req.query)
  res.json(await listVendorNotifications(getVendorMember(req).vendorId, { ...query, unread: query.unread === 'true' }))
})

vendorRouter.post('/notifications/read-all', async (req, res) => {
  sendData(res, await markAllVendorNotificationsRead(getVendorMember(req).vendorId))
})

vendorRouter.post('/notifications/:id/read', async (req, res) => {
  sendData(res, await markVendorNotificationRead(getVendorMember(req).vendorId, parseId(req)))
})

vendorRouter.get('/members', requireVendorAdmin, async (req, res) => {
  sendData(res, await listMembers(getVendorMember(req).vendorId))
})

vendorRouter.post('/members', requireVendorAdmin, async (req, res) => {
  const input = inviteMemberBodySchema.parse(req.body)
  sendData(res, await inviteMember(getVendorMember(req).vendorId, input, memberActor(req), auditContext(req)), 201)
})

vendorRouter.patch('/members/:memberId', requireVendorAdmin, async (req, res) => {
  const { memberId } = memberParamsSchema.parse(req.params)
  const input = updateMemberBodySchema.parse(req.body)
  sendData(res, await updateMember(getVendorMember(req).vendorId, memberId, input, memberActor(req), auditContext(req)))
})

vendorRouter.delete('/members/:memberId', requireVendorAdmin, async (req, res) => {
  const { memberId } = memberParamsSchema.parse(req.params)
  sendData(res, await removeMember(getVendorMember(req).vendorId, memberId, memberActor(req), auditContext(req)))
})

vendorRouter.post('/members/:memberId/invite', requireVendorAdmin, async (req, res) => {
  const { memberId } = memberParamsSchema.parse(req.params)
  sendData(res, await reinviteMember(getVendorMember(req).vendorId, memberId, memberActor(req), auditContext(req)))
})
