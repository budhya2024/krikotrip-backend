import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createFaqBodySchema,
  faqIdParamSchema,
  listAdminFaqsQuerySchema,
  listPublicFaqsQuerySchema,
  reorderFaqsBodySchema,
  toggleFaqActiveBodySchema,
  updateFaqBodySchema,
} from './faqs.schemas'
import {
  createFaq,
  deleteFaq,
  getFaqById,
  listAdminFaqs,
  listPublicFaqs,
  reorderFaqs,
  toggleFaqActive,
  updateFaq,
  type FaqAuditContext,
} from './faqs.service'
import './faqs.schemas'

export const publicFaqsRouter = Router()
export const adminFaqsRouter = Router()

publicFaqsRouter.get('/', async (req, res, next) => {
  try {
    const query = listPublicFaqsQuerySchema.parse(req.query)
    const list = await listPublicFaqs(query.scope, query.category)
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): FaqAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminFaqsRouter.use(requireSuperAdmin)

adminFaqsRouter.get('/', async (req, res, next) => {
  try {
    const query = listAdminFaqsQuerySchema.parse(req.query)
    const isActive =
      query.isActive === 'true'
        ? true
        : query.isActive === 'false'
          ? false
          : undefined
    const list = await listAdminFaqs(query.q, query.scope, query.category, isActive)
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.post('/', async (req, res, next) => {
  try {
    const input = createFaqBodySchema.parse(req.body)
    const faq = await createFaq(input, getAuditContext(req))
    sendData(res, faq, 201)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.get('/:id', async (req, res, next) => {
  try {
    const params = faqIdParamSchema.parse(req.params)
    const faq = await getFaqById(params.id)
    sendData(res, faq)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.put('/:id', async (req, res, next) => {
  try {
    const params = faqIdParamSchema.parse(req.params)
    const input = updateFaqBodySchema.parse(req.body)
    const faq = await updateFaq(params.id, input, getAuditContext(req))
    sendData(res, faq)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.patch('/reorder', async (req, res, next) => {
  try {
    const input = reorderFaqsBodySchema.parse(req.body)
    const list = await reorderFaqs(input, getAuditContext(req))
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = faqIdParamSchema.parse(req.params)
    const input = toggleFaqActiveBodySchema.parse(req.body)
    const faq = await toggleFaqActive(params.id, input.isActive, getAuditContext(req))
    sendData(res, faq)
  } catch (error) {
    next(error)
  }
})

adminFaqsRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = faqIdParamSchema.parse(req.params)
    await deleteFaq(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
