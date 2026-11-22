import { Router } from 'express'
import multer from 'multer'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { adminUploadRateLimiter } from '@/middleware/rate-limit'
import { sendData } from '@/shared/http'
import { AppError } from '@/shared/errors'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import {
  listMediaQuerySchema,
  mediaIdParamSchema,
  presignVideoBodySchema,
  uploadAdminImageBodySchema,
} from './media.schemas'
import {
  completeVideoUpload,
  deleteMediaAsset,
  listMediaAssets,
  presignVideoUpload,
  uploadAdminImage,
} from './media.service'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
})

export const adminMediaRouter = Router()

adminMediaRouter.post(
  '/images',
  requireSuperAdmin,
  adminUploadRateLimiter,
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError('BAD_REQUEST', 'Image file is required')
      }

      const body = uploadAdminImageBodySchema.parse(req.body)
      const principal = getPrincipal(req)

      const result = await uploadAdminImage(
        {
          buffer: req.file.buffer,
          originalname: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
        },
        body,
        principal.userId,
      )

      sendData(res, result, 201)
    } catch (error) {
      next(error)
    }
  },
)

adminMediaRouter.post(
  '/videos/presign',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const body = presignVideoBodySchema.parse(req.body)
      const principal = getPrincipal(req)
      const result = await presignVideoUpload(body, principal.userId)
      sendData(res, result, 201)
    } catch (error) {
      next(error)
    }
  },
)

adminMediaRouter.post(
  '/:id/complete',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const { id } = mediaIdParamSchema.parse(req.params)
      const result = await completeVideoUpload(id)
      sendData(res, result)
    } catch (error) {
      next(error)
    }
  },
)

adminMediaRouter.delete(
  '/:id',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const { id } = mediaIdParamSchema.parse(req.params)
      const result = await deleteMediaAsset(id)
      sendData(res, result)
    } catch (error) {
      next(error)
    }
  },
)

adminMediaRouter.get(
  '/',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const query = listMediaQuerySchema.parse(req.query)
      const result = await listMediaAssets(query)
      sendData(res, result.items, 200, {
        page: result.page,
        limit: result.limit,
        total: result.total,
      })
    } catch (error) {
      next(error)
    }
  },
)

registerRoute({
  method: 'post',
  path: '/admin/media/images',
  summary: 'Upload and optimize admin image to storage',
  tags: ['Media'],
  security: [{ bearerAuth: [] }],
  responses: {
    201: {
      description: 'Image uploaded and processed',
    },
    400: {
      description: 'Validation failed or invalid file',
      schema: errorEnvelopeSchema,
    },
    413: {
      description: 'Image file too large (max 10MB)',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/media/videos/presign',
  summary: 'Request presigned URL for direct video upload',
  tags: ['Media'],
  security: [{ bearerAuth: [] }],
  request: {
    body: presignVideoBodySchema,
  },
  responses: {
    201: {
      description: 'Presigned video upload url',
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/media/{id}/complete',
  summary: 'Verify and complete direct video upload',
  tags: ['Media'],
  security: [{ bearerAuth: [] }],
  request: {
    params: mediaIdParamSchema,
  },
  responses: {
    200: {
      description: 'Video verified and marked ready',
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/media/{id}',
  summary: 'Delete media asset',
  tags: ['Media'],
  security: [{ bearerAuth: [] }],
  request: {
    params: mediaIdParamSchema,
  },
  responses: {
    200: {
      description: 'Media asset deleted',
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/media',
  summary: 'List media assets',
  tags: ['Media'],
  security: [{ bearerAuth: [] }],
  request: {
    query: listMediaQuerySchema,
  },
  responses: {
    200: {
      description: 'Media assets list',
    },
  },
})
