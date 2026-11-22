import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  blogIdParamSchema,
  blogSlugParamSchema,
  createBlogCategoryBodySchema,
  createBlogPostBodySchema,
  listAdminBlogsQuerySchema,
  listPublicBlogsQuerySchema,
  patchBlogStatusBodySchema,
  reorderBlogCategoriesBodySchema,
  updateBlogCategoryBodySchema,
  updateBlogPostBodySchema,
} from './blogs.schemas'
import {
  createBlogCategory,
  createBlogPost,
  deleteBlogCategory,
  deleteBlogPost,
  getAdminBlogById,
  getPublicBlogBySlug,
  incrementBlogViews,
  listAdminBlogCategories,
  listAdminBlogs,
  listPublicBlogCategories,
  listPublicBlogs,
  patchBlogPostStatus,
  reorderBlogCategories,
  updateBlogCategory,
  updateBlogPost,
  type BlogAuditContext,
} from './blogs.service'
import './blogs.schemas'

export const publicBlogsRouter = Router()
export const adminBlogsRouter = Router()
export const adminBlogCategoriesRouter = Router()

const getAuditContext = (req: Request): BlogAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

publicBlogsRouter.get('/categories', async (_req, res, next) => {
  try {
    const list = await listPublicBlogCategories()
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

publicBlogsRouter.get('/', async (req, res, next) => {
  try {
    const query = listPublicBlogsQuerySchema.parse(req.query)
    const result = await listPublicBlogs(query)
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    sendData(res, result.data, 200, result.meta)
  } catch (error) {
    next(error)
  }
})

publicBlogsRouter.get('/:slug', async (req, res, next) => {
  try {
    const params = blogSlugParamSchema.parse(req.params)
    const result = await getPublicBlogBySlug(params.slug)
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
    res.status(200).json(result)
  } catch (error) {
    next(error)
  }
})

publicBlogsRouter.post('/:slug/views', async (req, res, next) => {
  try {
    const params = blogSlugParamSchema.parse(req.params)
    const result = await incrementBlogViews(params.slug)
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.use(requireSuperAdmin)

adminBlogsRouter.get('/', async (req, res, next) => {
  try {
    const query = listAdminBlogsQuerySchema.parse(req.query)
    const result = await listAdminBlogs(query)
    sendData(res, result.data, 200, result.meta)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.post('/', async (req, res, next) => {
  try {
    const input = createBlogPostBodySchema.parse(req.body)
    const post = await createBlogPost(input, getAuditContext(req))
    sendData(res, post, 201)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.get('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const post = await getAdminBlogById(params.id)
    sendData(res, post)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.put('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const input = updateBlogPostBodySchema.parse(req.body)
    const post = await updateBlogPost(params.id, input, getAuditContext(req))
    sendData(res, post)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.patch('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const input = updateBlogPostBodySchema.parse(req.body)
    const post = await updateBlogPost(params.id, input, getAuditContext(req))
    sendData(res, post)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const input = patchBlogStatusBodySchema.parse(req.body)
    const post = await patchBlogPostStatus(params.id, input, getAuditContext(req))
    sendData(res, post)
  } catch (error) {
    next(error)
  }
})

adminBlogsRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    await deleteBlogPost(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.use(requireSuperAdmin)

adminBlogCategoriesRouter.get('/', async (_req, res, next) => {
  try {
    const list = await listAdminBlogCategories()
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.post('/', async (req, res, next) => {
  try {
    const input = createBlogCategoryBodySchema.parse(req.body)
    const category = await createBlogCategory(input, getAuditContext(req))
    sendData(res, category, 201)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.put('/reorder', async (req, res, next) => {
  try {
    const input = reorderBlogCategoriesBodySchema.parse(req.body)
    const result = await reorderBlogCategories(input, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.post('/reorder', async (req, res, next) => {
  try {
    const input = reorderBlogCategoriesBodySchema.parse(req.body)
    const result = await reorderBlogCategories(input, getAuditContext(req))
    sendData(res, result)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.put('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const input = updateBlogCategoryBodySchema.parse(req.body)
    const category = await updateBlogCategory(params.id, input, getAuditContext(req))
    sendData(res, category)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.patch('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    const input = updateBlogCategoryBodySchema.parse(req.body)
    const category = await updateBlogCategory(params.id, input, getAuditContext(req))
    sendData(res, category)
  } catch (error) {
    next(error)
  }
})

adminBlogCategoriesRouter.delete('/:id', async (req, res, next) => {
  try {
    const params = blogIdParamSchema.parse(req.params)
    await deleteBlogCategory(params.id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
