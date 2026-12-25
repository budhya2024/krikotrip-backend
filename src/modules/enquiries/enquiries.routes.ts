import { Router, type Request } from 'express'
import { authenticate, getPrincipal } from '@/middleware/authenticate'
import { requireSuperAdmin, requireVerifiedCustomer } from '@/middleware/guards'
import { idempotent } from '@/middleware/idempotency'
import { createPublicFormRateLimiter, enquiryFollowUpRateLimiter } from '@/middleware/rate-limit'
import { sendData } from '@/shared/http'
import { hashIp } from '@/shared/ip'
import {
  adminEnquiriesFilterSchema,
  createCallbackRequestBodySchema,
  createEnquiryBodySchema,
  createEnquiryNoteBodySchema,
  customerBookingsQuerySchema,
  enquiryReferenceParamsSchema,
  listAdminEnquiriesQuerySchema,
  updateEnquiryFollowUpBodySchema,
  updateEnquiryPricingBodySchema,
  updateEnquiryStatusBodySchema,
  updateEnquiryTripDetailsBodySchema,
} from './enquiries.schemas'
import {
  assignVendorLeadBodySchema,
  recordVendorLeadResponseBodySchema,
  recordVendorTourFeedbackBodySchema,
} from '@/modules/vendors/vendors.schemas'
import {
  assignVendorLead,
  recordVendorLeadResponse,
  recordVendorTourFeedback,
} from '@/modules/vendors/vendors.service'
import {
  createCallbackRequest,
  createPublicEnquiry,
  deleteAdminEnquiry,
  exportAdminEnquiriesCsv,
  getAdminEnquiryById,
  getCustomerBookingDetail,
  listAdminEnquiries,
  listCustomerBookings,
  updateAdminEnquiryPricing,
  updateAdminEnquiryStatus,
  updateAdminEnquiryTripDetails,
  updatePublicEnquiry,
} from './enquiries.service'
import { addOperationsNote, listAdminEnquiryNotes } from './enquiry-notes.service'
import { getCustomerBookingVoucher } from './voucher/voucher.service'

const buildAuditContext = (req: Request) => ({
  ip: req.ip || req.socket.remoteAddress || undefined,
  userAgent: req.headers['user-agent'] || undefined,
  requestId: (req.headers['x-request-id'] as string) || undefined,
})

const enquiryRateLimiter = createPublicFormRateLimiter()
const callbackRateLimiter = createPublicFormRateLimiter()

export const publicEnquiriesRouter = Router()
publicEnquiriesRouter.use(authenticate)

publicEnquiriesRouter.post('/', enquiryRateLimiter, idempotent('enquiry'), async (req, res, next) => {
  try {
    const input = createEnquiryBodySchema.parse(req.body)
    const result = await createPublicEnquiry(
      {
        ...input,
        customerUserId: req.principal?.userId ?? null,
        customerEmailVerified: req.account?.emailVerified ?? false,
        ipHash: hashIp(req.ip),
      },
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (err) {
    next(err)
  }
})

publicEnquiriesRouter.patch('/:reference', enquiryFollowUpRateLimiter, async (req, res, next) => {
  try {
    const { reference } = enquiryReferenceParamsSchema.parse(req.params)
    const input = updateEnquiryFollowUpBodySchema.parse(req.body)
    const result = await updatePublicEnquiry(
      reference,
      { ...input, customerUserId: req.principal?.userId ?? null },
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

export const publicCallbackRouter = Router()
publicCallbackRouter.use(authenticate)

publicCallbackRouter.post('/', callbackRateLimiter, idempotent('callback-request'), async (req, res, next) => {
  try {
    const input = createCallbackRequestBodySchema.parse(req.body)
    const result = await createCallbackRequest(
      {
        ...input,
        customerUserId: req.principal?.userId ?? null,
        ipHash: hashIp(req.ip),
      },
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (err) {
    next(err)
  }
})

export const customerBookingsRouter = Router()
customerBookingsRouter.use(requireVerifiedCustomer)

customerBookingsRouter.get('/', async (req, res, next) => {
  try {
    const query = customerBookingsQuerySchema.parse(req.query)
    const result = await listCustomerBookings(getPrincipal(req).userId, req.account?.email ?? null, query)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

customerBookingsRouter.get('/:reference', async (req, res, next) => {
  try {
    const result = await getCustomerBookingDetail(
      req.params.reference,
      getPrincipal(req).userId,
      req.account?.email ?? null,
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

customerBookingsRouter.get('/:reference/voucher', async (req, res, next) => {
  try {
    const voucher = await getCustomerBookingVoucher(
      req.params.reference,
      getPrincipal(req).userId,
      req.account?.email ?? null,
    )
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${voucher.fileName}"`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.send(Buffer.from(voucher.content))
  } catch (err) {
    next(err)
  }
})

export const adminEnquiriesRouter = Router()
adminEnquiriesRouter.use(requireSuperAdmin)

adminEnquiriesRouter.get('/', async (req, res, next) => {
  try {
    const result = await listAdminEnquiries(listAdminEnquiriesQuerySchema.parse(req.query))
    res.json(result)
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.get('/export', async (req, res, next) => {
  try {
    const csv = await exportAdminEnquiriesCsv(adminEnquiriesFilterSchema.parse(req.query))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="krikotrip-enquiries-${new Date().toISOString().slice(0, 10)}.csv"`,
    )
    res.send(csv)
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.get('/:id', async (req, res, next) => {
  try {
    const result = await getAdminEnquiryById(req.params.id)
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const input = updateEnquiryStatusBodySchema.parse(req.body)
    const result = await updateAdminEnquiryStatus(
      req.params.id,
      input,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.put('/:id/pricing', async (req, res, next) => {
  try {
    const input = updateEnquiryPricingBodySchema.parse(req.body)
    const result = await updateAdminEnquiryPricing(
      req.params.id,
      input,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.patch('/:id/trip-details', async (req, res, next) => {
  try {
    const input = updateEnquiryTripDetailsBodySchema.parse(req.body)
    const result = await updateAdminEnquiryTripDetails(
      req.params.id,
      input,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.put('/:id/vendor-assignment', async (req, res, next) => {
  try {
    const input = assignVendorLeadBodySchema.parse(req.body)
    const result = await assignVendorLead(
      req.params.id,
      input,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.put('/:id/vendor-response', async (req, res, next) => {
  try {
    const input = recordVendorLeadResponseBodySchema.parse(req.body)
    const result = await recordVendorLeadResponse(
      req.params.id,
      input,
      { type: 'super_admin', userId: getPrincipal(req).userId },
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.put('/:id/vendor-feedback', async (req, res, next) => {
  try {
    const input = recordVendorTourFeedbackBodySchema.parse(req.body)
    const result = await recordVendorTourFeedback(
      req.params.id,
      input,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.get('/:id/notes', async (req, res) => {
  sendData(res, await listAdminEnquiryNotes(req.params.id))
})

adminEnquiriesRouter.post('/:id/notes', async (req, res) => {
  const input = createEnquiryNoteBodySchema.parse(req.body)
  const principal = getPrincipal(req)
  const author = { userId: principal.userId, name: req.account?.name || principal.email || 'KrikoTrip Operations' }
  sendData(res, await addOperationsNote(req.params.id, input, author, buildAuditContext(req)), 201)
})

adminEnquiriesRouter.delete('/:id', async (req, res, next) => {
  try {
    const result = await deleteAdminEnquiry(
      req.params.id,
      getPrincipal(req).userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})
