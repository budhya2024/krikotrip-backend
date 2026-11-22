import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createOfferBodySchema,
  offerIdParamSchema,
  reorderOffersBodySchema,
  toggleOfferActiveBodySchema,
  updateOfferBodySchema,
} from './offers.schemas'
import {
  createOffer,
  deleteOffer,
  getOfferById,
  listAdminOffers,
  listPublicOffers,
  reorderOffers,
  toggleOfferActive,
  updateOffer,
  type OfferAuditContext,
} from './offers.service'
import './offers.schemas'

export const publicOffersRouter = Router()
export const adminOffersRouter = Router()

publicOffersRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listPublicOffers()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): OfferAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminOffersRouter.use(requireSuperAdmin)

adminOffersRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listAdminOffers()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.post('/', async (req, res, next) => {
  try {
    const input = createOfferBodySchema.parse(req.body)
    const offer = await createOffer(input, getAuditContext(req))
    sendData(res, offer, 201)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.get('/:id', async (req, res, next) => {
  try {
    const params = offerIdParamSchema.parse(req.params)
    const offer = await getOfferById(params.id)
    sendData(res, offer)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.put('/:id', async (req, res, next) => {
  try {
    const params = offerIdParamSchema.parse(req.params)
    const input = updateOfferBodySchema.parse(req.body)
    const offer = await updateOffer(params.id, input, getAuditContext(req))
    sendData(res, offer)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.patch('/reorder', async (req, res, next) => {
  try {
    const input = reorderOffersBodySchema.parse(req.body)
    const list = await reorderOffers(input, getAuditContext(req))
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = offerIdParamSchema.parse(req.params)
    const input = toggleOfferActiveBodySchema.parse(req.body)
    const offer = await toggleOfferActive(params.id, input.isActive, getAuditContext(req))
    sendData(res, offer)
  } catch (error) {
    next(error)
  }
})

adminOffersRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = offerIdParamSchema.parse(req.params)
    await deleteOffer(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
