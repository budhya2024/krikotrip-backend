import { Router } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { idempotent } from '@/middleware/idempotency'
import { createPublicFormRateLimiter } from '@/middleware/rate-limit'
import { sendData } from '@/shared/http'
import {
  contactMessageIdParamSchema,
  createContactMessageSchema,
  createContactReplySchema,
  listContactMessagesQuerySchema,
  updateContactMessageStatusSchema,
} from './contact.schemas'
import {
  createContactMessage,
  deleteContactMessage,
  getContactMessageById,
  listContactMessages,
  replyToContactMessage,
  updateContactMessageStatus,
} from './contact.service'

const contactFormRateLimiter = createPublicFormRateLimiter()

export const publicContactRouter = Router()

publicContactRouter.post(
  '/',
  contactFormRateLimiter,
  idempotent('contact-message'),
  async (req, res, next) => {
    try {
      const input = createContactMessageSchema.parse(req.body)
      const result = await createContactMessage({
        ...input,
        ip: req.ip,
        userAgent: req.get('user-agent'),
      })
      sendData(res, result, 201)
    } catch (error) {
      next(error)
    }
  },
)

export const adminContactRouter = Router()

adminContactRouter.use(requireSuperAdmin)

adminContactRouter.get('/', async (req, res, next) => {
  try {
    const query = listContactMessagesQuerySchema.parse(req.query)
    const result = await listContactMessages({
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

adminContactRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = contactMessageIdParamSchema.parse(req.params)
    const result = await getContactMessageById(id)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminContactRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const { id } = contactMessageIdParamSchema.parse(req.params)
    const body = updateContactMessageStatusSchema.parse(req.body)
    const result = await updateContactMessageStatus(id, body.status)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminContactRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = contactMessageIdParamSchema.parse(req.params)
    const result = await deleteContactMessage(id)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminContactRouter.post('/:id/replies', async (req, res, next) => {
  try {
    const { id } = contactMessageIdParamSchema.parse(req.params)
    const body = createContactReplySchema.parse(req.body)
    const userId = getPrincipal(req).userId
    const reply = await replyToContactMessage(id, body.body, userId)
    sendData(
      res,
      {
        ...reply,
        createdAt: reply.createdAt.toISOString(),
      },
      201,
    )
  } catch (error) {
    next(error)
  }
})
