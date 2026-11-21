import { Router } from 'express'
import { getPrincipal, requireAuth } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'

export const sessionRouter = Router()

sessionRouter.get('/', requireAuth, (req, res) => {
  sendData(res, getPrincipal(req))
})
