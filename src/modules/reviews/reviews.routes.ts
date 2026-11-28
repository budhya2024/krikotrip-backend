import { Router, type Request } from 'express'
import { authenticate, getPrincipal, requireAuth, requireSuperAdmin } from '@/middleware/authenticate'
import { requireVerifiedCustomer } from '@/middleware/guards'
import {
  adminCreateReviewBodySchema,
  createReviewBodySchema,
  replyReviewBodySchema,
  updateReviewStatusBodySchema,
  adminReviewsQuerySchema,
  packageReviewsQuerySchema,
  testimonialsQuerySchema,
} from './reviews.schemas'
import {
  createAdminReview,
  createCustomerReview,
  deleteAdminReview,
  getAdminReviewById,
  getPackageReviews,
  getTestimonials,
  listAdminReviews,
  replyAdminReview,
  toggleReviewHelpful,
  updateAdminReviewStatus,
  type AuditContext,
} from './reviews.service'

const buildAuditContext = (req: Request): AuditContext => {
  return {
    actorUserId: req.principal?.userId,
    ip: req.ip || req.socket.remoteAddress || undefined,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
    requestId: req.id ? String(req.id) : (req.headers['x-request-id'] as string) || undefined,
  }
}

export const publicTestimonialsRouter = Router()

publicTestimonialsRouter.get('/', async (req, res, next) => {
  try {
    const { limit } = testimonialsQuerySchema.parse(req.query)
    const data = await getTestimonials(limit)
    res.json({ data })
  } catch (err) {
    next(err)
  }
})

export const helpfulVotesRouter = Router()
helpfulVotesRouter.use(authenticate, requireAuth)

helpfulVotesRouter.post('/:id/helpful', async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const result = await toggleReviewHelpful(String(req.params.id), principal.userId)
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

export const packageReviewsRouter = Router()
packageReviewsRouter.use(authenticate)

packageReviewsRouter.get('/:slug/reviews', async (req, res, next) => {
  try {
    const query = packageReviewsQuerySchema.parse(req.query)
    const result = await getPackageReviews(String(req.params.slug), query, req.principal?.userId)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

packageReviewsRouter.post('/:slug/reviews', requireVerifiedCustomer, async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = createReviewBodySchema.parse(req.body)
    const result = await createCustomerReview(
      String(req.params.slug),
      principal.userId,
      input,
      buildAuditContext(req),
    )
    res.status(201).json(result)
  } catch (err) {
    next(err)
  }
})

export const adminReviewsRouter = Router()
adminReviewsRouter.use(authenticate, requireSuperAdmin)

adminReviewsRouter.get('/', async (req, res, next) => {
  try {
    const result = await listAdminReviews(adminReviewsQuerySchema.parse(req.query))
    res.json(result)
  } catch (err) {
    next(err)
  }
})

adminReviewsRouter.get('/:id', async (req, res, next) => {
  try {
    const result = await getAdminReviewById(String(req.params.id))
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminReviewsRouter.post('/', async (req, res, next) => {
  try {
    const input = adminCreateReviewBodySchema.parse(req.body)
    const result = await createAdminReview(input, buildAuditContext(req))
    res.status(201).json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminReviewsRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const input = updateReviewStatusBodySchema.parse(req.body)
    const result = await updateAdminReviewStatus(
      String(req.params.id),
      input,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminReviewsRouter.put('/:id/reply', async (req, res, next) => {
  try {
    const input = replyReviewBodySchema.parse(req.body)
    const result = await replyAdminReview(
      String(req.params.id),
      input.reply,
      buildAuditContext(req),
    )
    res.json({ data: result })
  } catch (err) {
    next(err)
  }
})

adminReviewsRouter.delete('/:id', async (req, res, next) => {
  try {
    const result = await deleteAdminReview(String(req.params.id), buildAuditContext(req))
    res.json(result)
  } catch (err) {
    next(err)
  }
})
