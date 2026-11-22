import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createThemeBodySchema,
  reorderThemesBodySchema,
  themeIdParamSchema,
  toggleThemeActiveBodySchema,
  updateThemeBodySchema,
} from './themes.schemas'
import {
  createTheme,
  deleteTheme,
  getThemeById,
  listAdminThemes,
  listPublicThemes,
  reorderThemes,
  toggleThemeActive,
  updateTheme,
  type ThemeAuditContext,
} from './themes.service'
import './themes.schemas'

export const publicThemesRouter = Router()
export const adminThemesRouter = Router()

publicThemesRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listPublicThemes()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): ThemeAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminThemesRouter.use(requireSuperAdmin)

adminThemesRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listAdminThemes()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.post('/', async (req, res, next) => {
  try {
    const input = createThemeBodySchema.parse(req.body)
    const created = await createTheme(input, getAuditContext(req))
    sendData(res, created, 201)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.put('/order', async (req, res, next) => {
  try {
    const input = reorderThemesBodySchema.parse(req.body)
    await reorderThemes(input, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = themeIdParamSchema.parse(req.params)
    const theme = await getThemeById(id)
    sendData(res, theme)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.put('/:id', async (req, res, next) => {
  try {
    const { id } = themeIdParamSchema.parse(req.params)
    const input = updateThemeBodySchema.parse(req.body)
    const updated = await updateTheme(id, input, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.patch('/:id/active', async (req, res, next) => {
  try {
    const { id } = themeIdParamSchema.parse(req.params)
    const { isActive } = toggleThemeActiveBodySchema.parse(req.body)
    const updated = await toggleThemeActive(id, isActive, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminThemesRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = themeIdParamSchema.parse(req.params)
    await deleteTheme(id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
