import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'
import {
  createAdminVendorBodySchema,
  createVendorPayoutBodySchema,
  inviteVendorMemberBodySchema,
  listAdminVendorsQuerySchema,
  updateAdminVendorBodySchema,
  updateAdminVendorPortalAccessBodySchema,
  updateAdminVendorStatusBodySchema,
  updateAdminVendorTerritoriesBodySchema,
  updateVendorPayoutBodySchema,
} from './vendors.schemas'
import {
  createAdminVendor,
  createVendorPayout,
  deleteAdminVendor,
  getAdminVendorById,
  inviteVendorMember,
  listAdminVendors,
  listVendorCompletedTours,
  listVendorMembers,
  listVendorPayouts,
  updateAdminVendor,
  updateAdminVendorPortalAccess,
  updateAdminVendorStatus,
  updateAdminVendorTerritories,
  updateVendorPayout,
} from './vendors.service'

const buildAuditContext = (req: Request) => ({
  ip: req.ip || req.socket.remoteAddress || undefined,
  userAgent:
    typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent']
      : undefined,
  requestId: req.id ? String(req.id) : undefined,
})

export const adminVendorsRouter = Router()
adminVendorsRouter.use(requireSuperAdmin)

adminVendorsRouter.get('/', async (req, res, next) => {
  try {
    const query = listAdminVendorsQuerySchema.parse(req.query)
    const result = await listAdminVendors(query)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.post('/', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = createAdminVendorBodySchema.parse(req.body)
    const result = await createAdminVendor(
      input,
      principal.userId,
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.get('/:id', async (req, res, next) => {
  try {
    const result = await getAdminVendorById(req.params.id)
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.patch('/:id', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateAdminVendorBodySchema.parse(req.body)
    const result = await updateAdminVendor(
      req.params.id,
      input,
      principal.userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateAdminVendorStatusBodySchema.parse(req.body)
    const result = await updateAdminVendorStatus(
      req.params.id,
      input.status,
      principal.userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.patch('/:id/portal-access', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateAdminVendorPortalAccessBodySchema.parse(req.body)
    const result = await updateAdminVendorPortalAccess(
      req.params.id,
      input.portalAccess,
      principal.userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.put('/:id/territories', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateAdminVendorTerritoriesBodySchema.parse(req.body)
    const result = await updateAdminVendorTerritories(
      req.params.id,
      input.destinationIds,
      principal.userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.delete('/:id', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const result = await deleteAdminVendor(
      req.params.id,
      principal.userId,
      buildAuditContext(req),
    )
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.get('/:id/members', async (req, res, next) => {
  try {
    const result = await listVendorMembers(req.params.id)
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.post('/:id/members', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = inviteVendorMemberBodySchema.parse(req.body)
    const result = await inviteVendorMember(
      req.params.id,
      input,
      principal.userId,
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (error)
    {
    next(error)
  }
})

adminVendorsRouter.get('/:id/payouts', async (req, res, next) => {
  try {
    const result = await listVendorPayouts(req.params.id)
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.post('/:id/payouts', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = createVendorPayoutBodySchema.parse(req.body)
    const result = await createVendorPayout(
      req.params.id,
      input,
      principal.userId,
      buildAuditContext(req),
    )
    res.status(201).json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.patch('/:id/payouts/:payoutId', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateVendorPayoutBodySchema.parse(req.body)
    const result = await updateVendorPayout(
      req.params.id,
      req.params.payoutId,
      input,
      principal.userId,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})

adminVendorsRouter.get('/:id/completed-tours', async (req, res, next) => {
  try {
    const result = await listVendorCompletedTours(req.params.id)
    res.json({ data: result })
  } catch (error) {
    next(error)
  }
})
