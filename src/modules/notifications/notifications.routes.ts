import { Router } from 'express'
import { requireSuperAdmin } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
} from './notifications.schemas'
import {
  getAdminNotificationUnreadCount,
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
} from './notifications.service'

export const adminNotificationsRouter = Router()

adminNotificationsRouter.use(requireSuperAdmin)

adminNotificationsRouter.get('/', async (req, res, next) => {
  try {
    const query = listNotificationsQuerySchema.parse(req.query)
    const unreadOnly = query.unreadOnly === 'true' || query.unreadOnly === '1'
    const result = await listAdminNotifications({
      page: query.page,
      limit: query.limit,
      unreadOnly,
    })
    res.json(result)
  } catch (error) {
    next(error)
  }
})

adminNotificationsRouter.get('/unread-count', async (_req, res, next) => {
  try {
    const unreadCount = await getAdminNotificationUnreadCount()
    sendData(res, { unreadCount })
  } catch (error) {
    next(error)
  }
})

adminNotificationsRouter.patch('/:id/read', async (req, res, next) => {
  try {
    const { id } = notificationIdParamSchema.parse(req.params)
    const result = await markAdminNotificationRead(id)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminNotificationsRouter.post('/read-all', async (_req, res, next) => {
  try {
    const updatedCount = await markAllAdminNotificationsRead()
    sendData(res, { updatedCount })
  } catch (error) {
    next(error)
  }
})
