import { Router, type Request } from 'express'
import { authenticate, getPrincipal } from '@/middleware/authenticate'
import { requireSuperAdmin, requireVerifiedCustomer } from '@/middleware/guards'
import {
  createCallbackRequestBodySchema,
  createEnquiryBodySchema,
  updateEnquiryPaymentBodySchema,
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
  updateAdminEnquiryPayment,
  updateAdminEnquiryPricing,
  updateAdminEnquiryStatus,
  updateAdminEnquiryTripDetails,
} from './enquiries.service'

const buildAuditContext = (req: Request) => ({
  ip: req.ip || req.socket.remoteAddress || undefined,
  userAgent: req.headers['user-agent'] || undefined,
  requestId: (req.headers['x-request-id'] as string) || undefined,
})

export const publicEnquiriesRouter = Router()
publicEnquiriesRouter.use(authenticate)

publicEnquiriesRouter.post('/', async (req, res, next) => {
  try {
    const input = createEnquiryBodySchema.parse(req.body)
    const result = await createPublicEnquiry(
      {
        ...input,
        customerUserId: req.principal?.userId ?? null,
        ipHash: req.ip || null,
      },
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (err) {
    next(err)
  }
})

export const publicCallbackRouter = Router()
publicCallbackRouter.use(authenticate)

publicCallbackRouter.post('/', async (req, res, next) => {
  try {
    const input = createCallbackRequestBodySchema.parse(req.body)
    const result = await createCallbackRequest(
      {
        ...input,
        customerUserId: req.principal?.userId ?? null,
        ipHash: req.ip || null,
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
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20
    const result = await listCustomerBookings(getPrincipal(req).userId, { page, limit })
    res.json(result)
  } catch (err) {
    next(err)
  }
})

customerBookingsRouter.get('/:reference', async (req, res, next) => {
  try {
    const result = await getCustomerBookingDetail(req.params.reference, getPrincipal(req).userId)
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

export const adminEnquiriesRouter = Router()
adminEnquiriesRouter.use(requireSuperAdmin)

adminEnquiriesRouter.get('/', async (req, res, next) => {
  try {
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20
    const result = await listAdminEnquiries({
      q: req.query.q as string | undefined,
      status: req.query.status as string | undefined,
      source: req.query.source as string | undefined,
      destinationId: req.query.destinationId as string | undefined,
      vendorId: req.query.vendorId as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
      page,
      limit,
    })
    res.json(result)
  } catch (err) {
    next(err)
  }
})

adminEnquiriesRouter.get('/export', async (req, res, next) => {
  try {
    const csv = await exportAdminEnquiriesCsv({
      q: req.query.q as string | undefined,
      status: req.query.status as string | undefined,
      source: req.query.source as string | undefined,
      destinationId: req.query.destinationId as string | undefined,
      vendorId: req.query.vendorId as string | undefined,
      from: req.query.from as string | undefined,
      to: req.query.to as string | undefined,
    })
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

adminEnquiriesRouter.patch('/:id/payment', async (req, res, next) => {
  try {
    const input = updateEnquiryPaymentBodySchema.parse(req.body)
    const result = await updateAdminEnquiryPayment(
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
      getPrincipal(req).userId,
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
