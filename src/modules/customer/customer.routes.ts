import { Router } from 'express'
import multer from 'multer'
import { getPrincipal, requireVerifiedCustomer } from '@/middleware/authenticate'
import { customerAvatarRateLimiter } from '@/middleware/rate-limit'
import { customerLoyaltyRouter } from '@/modules/loyalty/loyalty.routes'
import { customerBookingsRouter } from '@/modules/enquiries/enquiries.routes'
import { deleteCustomerAvatar, uploadCustomerAvatar } from '@/modules/media/media.service'
import { AppError } from '@/shared/errors'
import { sendData } from '@/shared/http'
import { updateCustomerProfileSchema } from './customer.schemas'
import { getOrCreateCustomerProfile, updateCustomerProfile } from './customer.service'
import './customer.schemas'

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
})

export const meRouter = Router()

meRouter.use('/loyalty', customerLoyaltyRouter)
meRouter.use('/bookings', customerBookingsRouter)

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

meRouter.put(
  '/avatar',
  requireVerifiedCustomer,
  customerAvatarRateLimiter,
  avatarUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError('BAD_REQUEST', 'Avatar image file is required')
      }
      const principal = getPrincipal(req)
      const result = await uploadCustomerAvatar(
        {
          buffer: req.file.buffer,
          originalname: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
        },
        principal.userId,
      )
      sendData(res, result)
    } catch (error) {
      next(error)
    }
  },
)

meRouter.delete(
  '/avatar',
  requireVerifiedCustomer,
  async (req, res, next) => {
    try {
      const principal = getPrincipal(req)
      const result = await deleteCustomerAvatar(principal.userId)
      sendData(res, result)
    } catch (error) {
      next(error)
    }
  },
)
