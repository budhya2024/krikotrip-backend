import { Router } from 'express'
import { requireSuperAdmin } from '@/middleware/authenticate'
import { listAuditLogs } from '@/modules/audit/audit.service'
import { sendData } from '@/shared/http'
import {
  adminAuditLogQuerySchema,
  dashboardLeadRatioQuerySchema,
  dashboardRevenueSeriesQuerySchema,
  dashboardSummaryQuerySchema,
} from './dashboard.schemas'
import {
  getDashboardSummary,
  getDestinationBookings,
  getLeadRatio,
  getRevenueSeries,
} from './dashboard.service'

export const adminDashboardRouter = Router()
export const adminAuditLogsRouter = Router()

adminDashboardRouter.get('/summary', requireSuperAdmin, async (req, res, next) => {
  try {
    const query = dashboardSummaryQuerySchema.parse(req.query)
    const data = await getDashboardSummary(query.period)
    sendData(res, data)
  } catch (error) {
    next(error)
  }
})

adminDashboardRouter.get(
  '/revenue-series',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const query = dashboardRevenueSeriesQuerySchema.parse(req.query)
      const data = await getRevenueSeries(query.months)
      sendData(res, data)
    } catch (error) {
      next(error)
    }
  },
)

adminDashboardRouter.get(
  '/destination-bookings',
  requireSuperAdmin,
  async (_req, res, next) => {
    try {
      const data = await getDestinationBookings()
      sendData(res, data)
    } catch (error) {
      next(error)
    }
  },
)

adminDashboardRouter.get(
  '/lead-ratio',
  requireSuperAdmin,
  async (req, res, next) => {
    try {
      const query = dashboardLeadRatioQuerySchema.parse(req.query)
      const data = await getLeadRatio(query.destinationId)
      sendData(res, data)
    } catch (error) {
      next(error)
    }
  },
)

adminAuditLogsRouter.get('/', requireSuperAdmin, async (req, res, next) => {
  try {
    const query = adminAuditLogQuerySchema.parse(req.query)
    const data = await listAuditLogs(query)
    sendData(res, data)
  } catch (error) {
    next(error)
  }
})
