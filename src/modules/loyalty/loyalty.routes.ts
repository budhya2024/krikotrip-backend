import { Router, type Request } from 'express'
import { getPrincipal, requireAuth, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'
import {
  customerUserIdParamSchema,
  listCustomersQuerySchema,
  listLoyaltyTransactionsQuerySchema,
  loyaltyAdjustmentSchema,
} from './loyalty.schemas'
import {
  adjustCustomerLoyalty,
  getAdminCustomerById,
  getCustomerTransactions,
  listAdminCustomers,
  type AuditContext,
} from './loyalty.service'

const getAuditContext = (req: Request): AuditContext => ({
  ...(req.ip ? { ip: req.ip } : {}),
  ...(req.get('user-agent') ? { userAgent: req.get('user-agent') } : {}),
})

export const customerLoyaltyRouter = Router()

customerLoyaltyRouter.use(requireAuth)

customerLoyaltyRouter.get('/transactions', async (req, res, next) => {
  try {
    const query = listLoyaltyTransactionsQuerySchema.parse(req.query)
    const userId = getPrincipal(req).userId
    const result = await getCustomerTransactions(userId, {
      page: query.page,
      limit: query.limit,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

export const adminCustomersRouter = Router()

adminCustomersRouter.use(requireSuperAdmin)

adminCustomersRouter.get('/', async (req, res, next) => {
  try {
    const query = listCustomersQuerySchema.parse(req.query)
    const result = await listAdminCustomers({
      ...(query.q !== undefined ? { q: query.q } : {}),
      ...(query.tier !== undefined ? { tier: query.tier } : {}),
      page: query.page,
      limit: query.limit,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

adminCustomersRouter.get('/:userId', async (req, res, next) => {
  try {
    const { userId } = customerUserIdParamSchema.parse(req.params)
    const result = await getAdminCustomerById(userId)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminCustomersRouter.post('/:userId/loyalty-adjustments', async (req, res, next) => {
  try {
    const { userId } = customerUserIdParamSchema.parse(req.params)
    const body = loyaltyAdjustmentSchema.parse(req.body)
    const adminUserId = getPrincipal(req).userId
    const result = await adjustCustomerLoyalty(
      userId,
      body,
      adminUserId,
      getAuditContext(req),
    )
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})
