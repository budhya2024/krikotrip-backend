import { Router, type Request } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { sendData, sendNoContent } from '@/shared/http'
import {
  createDestinationBodySchema,
  destinationIdParamSchema,
  listPublicDestinationsQuerySchema,
  reorderDestinationsBodySchema,
  toggleDestinationActiveBodySchema,
  updateDestinationBodySchema,
} from './destinations.schemas'
import {
  createDestination,
  deleteDestination,
  getDestinationById,
  listAdminDestinations,
  listPublicDestinations,
  reorderDestinations,
  toggleDestinationActive,
  updateDestination,
  type DestinationAuditContext,
} from './destinations.service'
import './destinations.schemas'

export const publicDestinationsRouter = Router()
export const adminDestinationsRouter = Router()

publicDestinationsRouter.get('/', async (req, res, next) => {
  try {
    const query = listPublicDestinationsQuerySchema.parse(req.query)
    const featured =
      query.featured === 'true'
        ? true
        : query.featured === 'false'
          ? false
          : undefined
    const list = await listPublicDestinations(featured)
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

const getAuditContext = (req: Request): DestinationAuditContext => {
  const principal = getPrincipal(req)
  return {
    actorUserId: principal.userId,
    ip: req.ip || req.socket.remoteAddress || null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestId: req.id ? String(req.id) : null,
  }
}

adminDestinationsRouter.use(requireSuperAdmin)

adminDestinationsRouter.get('/', async (req, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined
    const isActive =
      req.query.isActive === 'true'
        ? true
        : req.query.isActive === 'false'
          ? false
          : undefined
    const list = await listAdminDestinations(search, isActive)
    sendData(res, list)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.post('/', async (req, res, next) => {
  try {
    const input = createDestinationBodySchema.parse(req.body)
    const created = await createDestination(input, getAuditContext(req))
    sendData(res, created, 201)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.put('/order', async (req, res, next) => {
  try {
    const input = reorderDestinationsBodySchema.parse(req.body)
    await reorderDestinations(input, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.get('/:id', async (req, res, next) => {
  try {
    const { id } = destinationIdParamSchema.parse(req.params)
    const destination = await getDestinationById(id)
    sendData(res, destination)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.put('/:id', async (req, res, next) => {
  try {
    const { id } = destinationIdParamSchema.parse(req.params)
    const input = updateDestinationBodySchema.parse(req.body)
    const updated = await updateDestination(id, input, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.patch('/:id/active', async (req, res, next) => {
  try {
    const { id } = destinationIdParamSchema.parse(req.params)
    const { isActive } = toggleDestinationActiveBodySchema.parse(req.body)
    const updated = await toggleDestinationActive(id, isActive, getAuditContext(req))
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})

adminDestinationsRouter.delete('/:id', async (req, res, next) => {
  try {
    const { id } = destinationIdParamSchema.parse(req.params)
    await deleteDestination(id, getAuditContext(req))
    sendNoContent(res)
  } catch (error) {
    next(error)
  }
})
