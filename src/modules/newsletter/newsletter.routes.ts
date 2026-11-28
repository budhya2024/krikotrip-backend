import { Router } from 'express'
import { requireSuperAdmin } from '@/middleware/authenticate'
import { createPublicFormRateLimiter } from '@/middleware/rate-limit'
import { sendData } from '@/shared/http'
import {
  exportNewsletterCsvQuerySchema,
  listNewsletterSubscribersQuerySchema,
  subscribeNewsletterSchema,
  unsubscribeNewsletterSchema,
} from './newsletter.schemas'
import {
  exportNewsletterSubscribersCsv,
  listNewsletterSubscribers,
  subscribeNewsletter,
  unsubscribeNewsletter,
} from './newsletter.service'

const subscribeRateLimiter = createPublicFormRateLimiter()
const unsubscribeRateLimiter = createPublicFormRateLimiter()

export const publicNewsletterRouter = Router()

publicNewsletterRouter.post('/subscriptions', subscribeRateLimiter, async (req, res, next) => {
  try {
    const input = subscribeNewsletterSchema.parse(req.body)
    const result = await subscribeNewsletter(input)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

publicNewsletterRouter.post('/unsubscribe', unsubscribeRateLimiter, async (req, res, next) => {
  try {
    const input = unsubscribeNewsletterSchema.parse(req.body)
    const result = await unsubscribeNewsletter(input)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

export const adminNewsletterRouter = Router()

adminNewsletterRouter.use(requireSuperAdmin)

adminNewsletterRouter.get('/', async (req, res, next) => {
  try {
    const query = listNewsletterSubscribersQuerySchema.parse(req.query)
    const result = await listNewsletterSubscribers({
      q: query.q,
      status: query.status,
      page: query.page,
      limit: query.limit,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

adminNewsletterRouter.get('/export.csv', async (req, res, next) => {
  try {
    const query = exportNewsletterCsvQuerySchema.parse(req.query)
    const csvContent = await exportNewsletterSubscribersCsv(query.status)
    res.setHeader('Content-Type', 'text/csv')
    res.setHeader('Content-Disposition', 'attachment; filename="newsletter-subscribers.csv"')
    res.send(csvContent)
  } catch (error) {
    next(error)
  }
})
