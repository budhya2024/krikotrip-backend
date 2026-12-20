import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  galleryIdParamSchema,
  listAdminGalleryQuerySchema,
  listPublicGalleryQuerySchema,
  patchGalleryItemStatusBodySchema,
  saveGalleryItemBodySchema,
} from './gallery.schemas'
import {
  createGalleryItem,
  deleteGalleryItem,
  getGalleryItemById,
  listAdminGallery,
  listPublicGallery,
  toggleGalleryItemStatus,
  updateGalleryItem,
  type GalleryAuditContext,
} from './gallery.service'

export const publicGalleryRouter = Router()
export const adminGalleryRouter = Router()

const getAuditContext = (req: Request): GalleryAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

publicGalleryRouter.get('/', async (req, res, next) => {
  try {
    const query = listPublicGalleryQuerySchema.parse(req.query)
    const result = await listPublicGallery(query)
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, result.data, 200, result.meta)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.use(requireSuperAdmin)

adminGalleryRouter.get('/', async (req, res, next) => {
  try {
    const query = listAdminGalleryQuerySchema.parse(req.query)
    const result = await listAdminGallery(query)
    sendData(res, result.data, 200, result.meta)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.post('/', async (req, res, next) => {
  try {
    const input = saveGalleryItemBodySchema.parse(req.body)
    sendData(res, await createGalleryItem(input, getAuditContext(req)), 201)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.get('/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    sendData(res, await getGalleryItemById(params.id))
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.put('/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const input = saveGalleryItemBodySchema.parse(req.body)
    sendData(res, await updateGalleryItem(params.id, input, getAuditContext(req)))
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const input = patchGalleryItemStatusBodySchema.parse(req.body)
    sendData(res, await toggleGalleryItemStatus(params.id, input.isActive, getAuditContext(req)))
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    await deleteGalleryItem(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
