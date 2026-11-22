import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createVideoBodySchema,
  reorderVideosBodySchema,
  toggleVideoActiveBodySchema,
  updateVideoBodySchema,
  videoIdParamSchema,
} from './videos.schemas'
import {
  createVideo,
  deleteVideo,
  getVideoById,
  listAdminVideos,
  listPublicVideos,
  reorderVideos,
  toggleVideoActive,
  updateVideo,
  type VideoAuditContext,
} from './videos.service'
import './videos.schemas'

export const publicVideosRouter = Router()
export const adminVideosRouter = Router()

publicVideosRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listPublicVideos()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): VideoAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminVideosRouter.use(requireSuperAdmin)

adminVideosRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listAdminVideos()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.post('/', async (req, res, next) => {
  try {
    const input = createVideoBodySchema.parse(req.body)
    const video = await createVideo(input, getAuditContext(req))
    sendData(res, video, 201)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.get('/:id', async (req, res, next) => {
  try {
    const params = videoIdParamSchema.parse(req.params)
    const video = await getVideoById(params.id)
    sendData(res, video)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.put('/:id', async (req, res, next) => {
  try {
    const params = videoIdParamSchema.parse(req.params)
    const input = updateVideoBodySchema.parse(req.body)
    const video = await updateVideo(params.id, input, getAuditContext(req))
    sendData(res, video)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.patch('/reorder', async (req, res, next) => {
  try {
    const input = reorderVideosBodySchema.parse(req.body)
    const list = await reorderVideos(input, getAuditContext(req))
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = videoIdParamSchema.parse(req.params)
    const input = toggleVideoActiveBodySchema.parse(req.body)
    const video = await toggleVideoActive(params.id, input.isActive, getAuditContext(req))
    sendData(res, video)
  } catch (error) {
    next(error)
  }
})

adminVideosRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = videoIdParamSchema.parse(req.params)
    await deleteVideo(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
