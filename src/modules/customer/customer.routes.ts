import { Router } from 'express'
import { getPrincipal, requireVerifiedCustomer } from '@/middleware/authenticate'
import { sendData } from '@/shared/http'
import { updateCustomerProfileSchema } from './customer.schemas'
import { getOrCreateCustomerProfile, updateCustomerProfile } from './customer.service'
import './customer.schemas'

export const meRouter = Router()

meRouter.get('/', requireVerifiedCustomer, async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const profile = await getOrCreateCustomerProfile(principal)
    sendData(res, profile)
  } catch (error) {
    next(error)
  }
})

meRouter.patch('/', requireVerifiedCustomer, async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateCustomerProfileSchema.parse(req.body)
    const updated = await updateCustomerProfile(principal, input)
    sendData(res, updated)
  } catch (error) {
    next(error)
  }
})
