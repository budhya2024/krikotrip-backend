import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin, authenticate } from '@/middleware/authenticate'
import { couponValidateRateLimiter } from '@/middleware/rate-limit'
import { sendData } from '@/shared/http'
import {
  couponIdParamSchema,
  createCouponSchema,
  listCouponsQuerySchema,
  toggleCouponActiveSchema,
  updateCouponSchema,
  validateCouponSchema,
} from './coupons.schemas'
import {
  createAdminCoupon,
  deleteAdminCoupon,
  getAdminCouponById,
  listAdminCoupons,
  listCouponRedemptions,
  toggleAdminCouponActive,
  updateAdminCoupon,
  validateCoupon,
  type AuditContext,
} from './coupons.service'

const getAuditContext = (req: Request): AuditContext => ({
  ...(req.ip ? { ip: req.ip } : {}),
  ...(req.get('user-agent') ? { userAgent: req.get('user-agent') } : {}),
})

export const publicCouponsRouter = Router()
publicCouponsRouter.use(authenticate)

publicCouponsRouter.post('/validate', couponValidateRateLimiter, async (req, res, next) => {
  try {
    const input = validateCouponSchema.parse(req.body)
    const result = await validateCoupon({
      ...input,
      customerUserId: req.principal?.userId ?? null,
      ip: req.ip ?? null,
    })
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

export const adminCouponsRouter = Router()

adminCouponsRouter.use(requireSuperAdmin)

adminCouponsRouter.get('/', async (req, res, next) => {
  try {
    const query = listCouponsQuerySchema.parse(req.query)
    const result = await listAdminCoupons({
      ...(query.q !== undefined ? { q: query.q } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      page: query.page,
      limit: query.limit,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.post('/', async (req, res, next) => {
  try {
    const input = createCouponSchema.parse(req.body)
    const userId = getPrincipal(req).userId
    const result = await createAdminCoupon(input, userId, getAuditContext(req))
    sendData(res, result, 201)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = couponIdParamSchema.parse(req.params)
    const result = await getAdminCouponById(id)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.put('/:id', async (req, res, next) => {
  try {
    const { id } = couponIdParamSchema.parse(req.params)
    const input = updateCouponSchema.parse(req.body)
    const userId = getPrincipal(req).userId
    const result = await updateAdminCoupon(id, input, userId, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.patch('/:id/active', async (req, res, next) => {
  try {
    const { id } = couponIdParamSchema.parse(req.params)
    const body = toggleCouponActiveSchema.parse(req.body)
    const userId = getPrincipal(req).userId
    const result = await toggleAdminCouponActive(id, body.isActive, userId, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = couponIdParamSchema.parse(req.params)
    const userId = getPrincipal(req).userId
    const result = await deleteAdminCoupon(id, userId, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminCouponsRouter.get('/:id/redemptions', async (req, res, next) => {
  try {
    const { id } = couponIdParamSchema.parse(req.params)
    const page = req.query.page ? Number(req.query.page) : 1
    const limit = req.query.limit ? Number(req.query.limit) : 20
    const result = await listCouponRedemptions(id, { page, limit })
    res.json(result)
  } catch (error) {
    next(error)
  }
})
