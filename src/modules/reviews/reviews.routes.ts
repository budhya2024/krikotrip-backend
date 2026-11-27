import { Router, type Request } from 'express'
import { authenticate, getPrincipal, requireAuth, requireSuperAdmin } from '@/middleware/authenticate'
import {
  adminCreateReviewBodySchema,
  createReviewBodySchema,
  replyReviewBodySchema,
  updateReviewStatusBodySchema,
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
import type { ReviewStatus } from './reviews.policy'
import './reviews.schemas'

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
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 10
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
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20
    const rating = req.query.rating ? parseInt(String(req.query.rating), 10) : undefined
    const currentUserId = req.principal?.userId

    const result = await getPackageReviews(
      String(req.params.slug),
      { page, limit, rating },
      currentUserId,
    )
    res.json(result)
  } catch (err) {
    next(err)
  }
})

packageReviewsRouter.post('/:slug/reviews', requireAuth, async (req, res, next) => {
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
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20
    const rating = req.query.rating ? parseInt(String(req.query.rating), 10) : undefined
    const status = req.query.status as ReviewStatus | undefined

    const result = await listAdminReviews({
      q: req.query.q as string | undefined,
      destinationId: req.query.destinationId as string | undefined,
      packageId: req.query.packageId as string | undefined,
      rating,
      status,
      page,
      limit,
    })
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
