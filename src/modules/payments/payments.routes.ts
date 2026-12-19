import { Router, type Request } from 'express'
import { getPrincipal } from '@/middleware/authenticate'
import { requireSuperAdmin } from '@/middleware/guards'
import { sendData } from '@/shared/http'
import type { EntryChanges, LedgerAuditContext } from './ledger.service'
import {
  enquiryParamsSchema,
  handoverBodySchema,
  handoverParamsSchema,
  ledgerFilterSchema,
  ledgerQuerySchema,
  paymentPlanBodySchema,
  paymentSettingsBodySchema,
  reasonBodySchema,
  receivablesQuerySchema,
  recordPaymentBodySchema,
  updateHandoverBodySchema,
  updatePaymentBodySchema,
  uuidParamsSchema,
  vendorParamsSchema,
} from './payments.schemas'
import {
  confirmVendorEntry,
  deleteAdminEntry,
  exportLedgerCsv,
  getEnquiryPayments,
  listLedger,
  listReceivables,
  recordAdminEntry,
  rejectVendorEntry,
  replacePaymentPlan,
  updateAdminEntry,
  updatePaymentSettings,
  voidEntry,
  type AdminActor,
} from './payments.service'
import { deleteHandover, getVendorSettlement, recordHandover, updateHandover, voidHandover } from './settlement.service'

export const auditContextOf = (req: Request): LedgerAuditContext => ({
  ip: req.ip || undefined,
  userAgent: req.get('user-agent') || undefined,
  requestId: req.id ? String(req.id) : undefined,
})

const adminActorOf = (req: Request): AdminActor => {
  const principal = getPrincipal(req)
  return { userId: principal.userId, name: req.account?.name || principal.email || 'KrikoTrip' }
}

export const toEntryChanges = (body: ReturnType<typeof updatePaymentBodySchema.parse>): EntryChanges => ({
  amountPaise: body.amountPaise,
  method: body.method,
  receivedAt: body.receivedAt ? new Date(body.receivedAt) : undefined,
  handledByName: body.handledByName,
  reference: body.reference,
  note: body.note,
})

export const adminEnquiryPaymentsRouter = Router({ mergeParams: true })
adminEnquiryPaymentsRouter.use(requireSuperAdmin)

adminEnquiryPaymentsRouter.get('/payments', async (req, res) => {
  const { enquiryId } = enquiryParamsSchema.parse(req.params)
  sendData(res, await getEnquiryPayments(enquiryId, getPrincipal(req).userId))
})

adminEnquiryPaymentsRouter.post('/payments', async (req, res) => {
  const { enquiryId } = enquiryParamsSchema.parse(req.params)
  const body = recordPaymentBodySchema.parse(req.body)
  const input = { ...body, receivedAt: new Date(body.receivedAt) }
  sendData(res, await recordAdminEntry(enquiryId, input, adminActorOf(req), auditContextOf(req)), 201)
})

adminEnquiryPaymentsRouter.put('/payment-plan', async (req, res) => {
  const { enquiryId } = enquiryParamsSchema.parse(req.params)
  const { items } = paymentPlanBodySchema.parse(req.body)
  sendData(res, await replacePaymentPlan(enquiryId, items, adminActorOf(req), auditContextOf(req)))
})

adminEnquiryPaymentsRouter.patch('/payment-settings', async (req, res) => {
  const { enquiryId } = enquiryParamsSchema.parse(req.params)
  const input = paymentSettingsBodySchema.parse(req.body)
  sendData(res, await updatePaymentSettings(enquiryId, input, adminActorOf(req), auditContextOf(req)))
})

export const adminPaymentsRouter = Router()
adminPaymentsRouter.use(requireSuperAdmin)

adminPaymentsRouter.get('/', async (req, res) => {
  res.json(await listLedger(ledgerQuerySchema.parse(req.query), getPrincipal(req).userId))
})

adminPaymentsRouter.get('/export.csv', async (req, res) => {
  const csv = await exportLedgerCsv(ledgerFilterSchema.parse(req.query))
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="krikotrip-payments-${new Date().toISOString().slice(0, 10)}.csv"`)
  res.send(csv)
})

adminPaymentsRouter.get('/receivables', async (req, res) => {
  const query = receivablesQuerySchema.parse(req.query)
  res.json(await listReceivables({ ...query, overdue: query.overdue === 'true' }))
})

adminPaymentsRouter.patch('/:id', async (req, res) => {
  const { id } = uuidParamsSchema.parse(req.params)
  const changes = toEntryChanges(updatePaymentBodySchema.parse(req.body))
  sendData(res, await updateAdminEntry(id, changes, adminActorOf(req), auditContextOf(req)))
})

adminPaymentsRouter.delete('/:id', async (req, res) => {
  const { id } = uuidParamsSchema.parse(req.params)
  sendData(res, await deleteAdminEntry(id, adminActorOf(req), auditContextOf(req)))
})

adminPaymentsRouter.post('/:id/confirm', async (req, res) => {
  const { id } = uuidParamsSchema.parse(req.params)
  sendData(res, await confirmVendorEntry(id, adminActorOf(req), auditContextOf(req)))
})

adminPaymentsRouter.post('/:id/reject', async (req, res) => {
  const { id } = uuidParamsSchema.parse(req.params)
  const { reason } = reasonBodySchema.parse(req.body)
  sendData(res, await rejectVendorEntry(id, reason, adminActorOf(req), auditContextOf(req)))
})

adminPaymentsRouter.post('/:id/void', async (req, res) => {
  const { id } = uuidParamsSchema.parse(req.params)
  const { reason } = reasonBodySchema.parse(req.body)
  sendData(res, await voidEntry(id, reason, adminActorOf(req), auditContextOf(req)))
})

export const adminVendorSettlementRouter = Router({ mergeParams: true })
adminVendorSettlementRouter.use(requireSuperAdmin)

adminVendorSettlementRouter.get('/settlement', async (req, res) => {
  const { vendorId } = vendorParamsSchema.parse(req.params)
  sendData(res, await getVendorSettlement(vendorId, getPrincipal(req).userId))
})

adminVendorSettlementRouter.post('/handovers', async (req, res) => {
  const { vendorId } = vendorParamsSchema.parse(req.params)
  const body = handoverBodySchema.parse(req.body)
  const input = { ...body, handedOverAt: new Date(body.handedOverAt) }
  sendData(res, await recordHandover(vendorId, input, adminActorOf(req), auditContextOf(req)), 201)
})

adminVendorSettlementRouter.patch('/handovers/:handoverId', async (req, res) => {
  const { vendorId, handoverId } = handoverParamsSchema.parse(req.params)
  const body = updateHandoverBodySchema.parse(req.body)
  const input = {
    enquiryId: body.enquiryId,
    amountPaise: body.amountPaise,
    method: body.method,
    handedOverAt: body.handedOverAt ? new Date(body.handedOverAt) : undefined,
    receivedByName: body.receivedByName,
    reference: body.reference,
    note: body.note,
  }
  sendData(res, await updateHandover(vendorId, handoverId, input, adminActorOf(req), auditContextOf(req)))
})

adminVendorSettlementRouter.delete('/handovers/:handoverId', async (req, res) => {
  const { vendorId, handoverId } = handoverParamsSchema.parse(req.params)
  sendData(res, await deleteHandover(vendorId, handoverId, adminActorOf(req), auditContextOf(req)))
})

adminVendorSettlementRouter.post('/handovers/:handoverId/void', async (req, res) => {
  const { vendorId, handoverId } = handoverParamsSchema.parse(req.params)
  const { reason } = reasonBodySchema.parse(req.body)
  sendData(res, await voidHandover(vendorId, handoverId, reason, adminActorOf(req), auditContextOf(req)))
})
