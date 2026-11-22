import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createPackageBodySchema,
  listAdminPackagesQuerySchema,
  listPublicPackagesQuerySchema,
  packageIdParamSchema,
  packageSlugParamSchema,
  patchPackageStatusBodySchema,
  updatePackageBodySchema,
} from './packages.schemas'
import {
  createPackage,
  duplicatePackage,
  getAdminPackageById,
  getPublicPackageBySlug,
  getRelatedPackages,
  listAdminPackages,
  listPublishedSlugs,
  listPublicPackages,
  patchPackageStatus,
  softDeletePackage,
  updatePackage,
  type PackageAuditContext,
} from './packages.service'
import './packages.schemas'

export const publicPackagesRouter = Router()
export const adminPackagesRouter = Router()

const getAuditContext = (req: Request): PackageAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

publicPackagesRouter.get('/', async (req, res, next) => {
  try {
    const query = listPublicPackagesQuerySchema.parse(req.query)
    const { data, total } = await listPublicPackages(query)
    const totalPages = Math.max(1, Math.ceil(total / query.limit))
    sendData(res, data, 200, {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
    })
  } catch (error) {
    next(error)
  }
})

publicPackagesRouter.get('/slugs', async (_req, res, next) => {
  try {
    const list = await listPublishedSlugs()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

publicPackagesRouter.get('/:slug', async (req, res, next) => {
  try {
    const { slug } = packageSlugParamSchema.parse(req.params)
    const pkg = await getPublicPackageBySlug(slug)
    sendData(res, pkg)
  } catch (error) {
    next(error)
  }
})

publicPackagesRouter.get('/:slug/related', async (req, res, next) => {
  try {
    const { slug } = packageSlugParamSchema.parse(req.params)
    const limit = req.query.limit ? Number(req.query.limit) : 8
    const list = await getRelatedPackages(slug, limit)
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.use(requireSuperAdmin)

adminPackagesRouter.get('/', async (req, res, next) => {
  try {
    const query = listAdminPackagesQuerySchema.parse(req.query)
    const { data, total, facets } = await listAdminPackages(query)
    const totalPages = Math.max(1, Math.ceil(total / query.limit))
    sendData(res, data, 200, {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      facets,
    })
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.post('/', async (req, res, next) => {
  try {
    const input = createPackageBodySchema.parse(req.body)
    const created = await createPackage(input, getAuditContext(req))
    sendData(res, created, 201)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = packageIdParamSchema.parse(req.params)
    const pkg = await getAdminPackageById(id)
    sendData(res, pkg)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.put('/:id', async (req, res, next) => {
  try {
    const { id } = packageIdParamSchema.parse(req.params)
    const input = updatePackageBodySchema.parse(req.body)
    const updated = await updatePackage(id, input, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const { id } = packageIdParamSchema.parse(req.params)
    const { status } = patchPackageStatusBodySchema.parse(req.body)
    const updated = await patchPackageStatus(id, status, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.post('/:id/duplicate', async (req, res, next) => {
  try {
    const { id } = packageIdParamSchema.parse(req.params)
    const duplicated = await duplicatePackage(id, getAuditContext(req))
    sendData(res, duplicated, 201)
  } catch (error) {
    next(error)
  }
})

adminPackagesRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = packageIdParamSchema.parse(req.params)
    await softDeletePackage(id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
