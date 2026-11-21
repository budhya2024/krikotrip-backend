import { Router } from 'express'
import { authenticate } from '@/middleware/authenticate'
import { sessionRouter } from '@/modules/session/session.routes'

export const v1Router = Router()

v1Router.use(authenticate)
v1Router.use('/session', sessionRouter)
