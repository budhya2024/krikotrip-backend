import { Router } from 'express'
import { env } from '@/config/env'
import { authenticate } from '@/middleware/authenticate'
import { sessionRouter } from '@/modules/session/session.routes'
import { meRouter } from '@/modules/customer/customer.routes'
import { adminRouter } from '@/modules/admin/admin.routes'
import { publicDestinationsRouter } from '@/modules/destinations/destinations.routes'
import { publicThemesRouter } from '@/modules/themes/themes.routes'
import { publicPackagesRouter } from '@/modules/packages/packages.routes'
import { publicSettingsRouter } from '@/modules/settings/settings.routes'
import { getOpenApiSpec } from '@/shared/openapi'

export const v1Router = Router()

if (env.NODE_ENV !== 'production' || env.EXPOSE_OPENAPI) {
  v1Router.get('/openapi.json', (_req, res) => {
    res.json(getOpenApiSpec())
  })
}

v1Router.use('/destinations', publicDestinationsRouter)
v1Router.use('/themes', publicThemesRouter)
v1Router.use('/packages', publicPackagesRouter)
v1Router.use('/site/settings', publicSettingsRouter)

v1Router.use(authenticate)
v1Router.use('/session', sessionRouter)
v1Router.use('/me', meRouter)
v1Router.use('/admin', adminRouter)
