import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createGalleryCategoryBodySchema,
  createGalleryItemBodySchema,
  galleryIdParamSchema,
  listAdminGalleryQuerySchema,
  listPublicGalleryQuerySchema,
  patchGalleryItemStatusBodySchema,
  reorderGalleryCategoriesBodySchema,
  reorderGalleryItemsBodySchema,
  updateGalleryCategoryBodySchema,
  updateGalleryItemBodySchema,
} from './gallery.schemas'
import {
  createGalleryCategory,
  createGalleryItem,
  deleteGalleryCategory,
  deleteGalleryItem,
  getGalleryItemById,
  listAdminGallery,
  listAdminGalleryCategories,
  listPublicGallery,
  listPublicGalleryCategories,
  reorderGalleryCategories,
  reorderGalleryItems,
  toggleGalleryItemStatus,
  updateGalleryCategory,
  updateGalleryItem,
  type GalleryAuditContext,
} from './gallery.service'
import './gallery.schemas'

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

publicGalleryRouter.get('/categories', async (_req, res, next) => {
  try {
    const list = await listPublicGalleryCategories()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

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

adminGalleryRouter.get('/categories', async (_req, res, next) => {
  try {
    const list = await listAdminGalleryCategories()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.post('/categories', async (req, res, next) => {
  try {
    const input = createGalleryCategoryBodySchema.parse(req.body)
    const category = await createGalleryCategory(input, getAuditContext(req))
    sendData(res, category, 201)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.put('/categories/reorder', async (req, res, next) => {
  try {
    const input = reorderGalleryCategoriesBodySchema.parse(req.body)
    const result = await reorderGalleryCategories(input, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.put('/categories/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const input = updateGalleryCategoryBodySchema.parse(req.body)
    const category = await updateGalleryCategory(params.id, input, getAuditContext(req))
    sendData(res, category)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.delete('/categories/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    await deleteGalleryCategory(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})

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
    const input = createGalleryItemBodySchema.parse(req.body)
    const item = await createGalleryItem(input, getAuditContext(req))
    sendData(res, item, 201)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.put('/reorder', async (req, res, next) => {
  try {
    const input = reorderGalleryItemsBodySchema.parse(req.body)
    const result = await reorderGalleryItems(input, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.get('/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const item = await getGalleryItemById(params.id)
    sendData(res, item)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.put('/:id', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const input = updateGalleryItemBodySchema.parse(req.body)
    const item = await updateGalleryItem(params.id, input, getAuditContext(req))
    sendData(res, item)
  } catch (error) {
    next(error)
  }
})

adminGalleryRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = galleryIdParamSchema.parse(req.params)
    const input = patchGalleryItemStatusBodySchema.parse(req.body)
    const item = await toggleGalleryItemStatus(params.id, input.isActive, getAuditContext(req))
    sendData(res, item)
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
