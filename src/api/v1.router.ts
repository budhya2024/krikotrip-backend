import { Router } from 'express'
import { env } from '@/config/env'
import { authenticate } from '@/middleware/authenticate'
import { sessionRouter } from '@/modules/session/session.routes'
import { meRouter } from '@/modules/customer/customer.routes'
import { adminRouter } from '@/modules/admin/admin.routes'
import { getOpenApiSpec } from '@/shared/openapi'

export const v1Router = Router()

if (env.NODE_ENV !== 'production' || env.EXPOSE_OPENAPI) {
  v1Router.get('/openapi.json', (_req, res) => {
    res.json(getOpenApiSpec())
  })
}

v1Router.use(authenticate)
v1Router.use('/session', sessionRouter)
v1Router.use('/me', meRouter)
v1Router.use('/admin', adminRouter)
