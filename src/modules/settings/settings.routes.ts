import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'
import { updateAdminSettingsBodySchema } from './settings.schemas'
import {
  getAdminSettings,
  getPublicSettings,
  updateAdminSettings,
  type SettingsAuditContext,
} from './settings.service'
import './settings.schemas'

export const publicSettingsRouter = Router()
export const adminSettingsRouter = Router()

publicSettingsRouter.get('/', async (_req, res, next) => {
  try {
    const settings = await getPublicSettings()
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
    sendData(res, settings)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): SettingsAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminSettingsRouter.use(requireSuperAdmin)

adminSettingsRouter.get('/', async (_req, res, next) => {
  try {
    const settings = await getAdminSettings()
    sendData(res, settings)
  } catch (error) {
    next(error)
  }
})

adminSettingsRouter.put('/', async (req, res, next) => {
  try {
    const input = updateAdminSettingsBodySchema.parse(req.body)
    const updated = await updateAdminSettings(input, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})
