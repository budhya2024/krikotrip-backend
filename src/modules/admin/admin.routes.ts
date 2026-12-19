import { Router } from 'express'
import { getPrincipal, requireSuperAdmin } from '@/middleware/authenticate'
import { adminDestinationsRouter } from '@/modules/destinations/destinations.routes'
import { adminMediaRouter } from '@/modules/media/media.routes'
import { adminPackagesRouter } from '@/modules/packages/packages.routes'
import { adminSettingsRouter } from '@/modules/settings/settings.routes'
import { adminThemesRouter } from '@/modules/themes/themes.routes'
import { adminOffersRouter } from '@/modules/content/offers/offers.routes'
import { adminVideosRouter } from '@/modules/content/videos/videos.routes'
import { adminFaqsRouter } from '@/modules/content/faqs/faqs.routes'
import { adminGalleryRouter } from '@/modules/gallery/gallery.routes'
import {
  adminBlogCategoriesRouter,
  adminBlogsRouter,
} from '@/modules/blogs/blogs.routes'
import { adminNotificationsRouter } from '@/modules/notifications/notifications.routes'
import { adminContactRouter } from '@/modules/contact/contact.routes'
import { adminCouponsRouter } from '@/modules/coupons/coupons.routes'
import { adminNewsletterRouter } from '@/modules/newsletter/newsletter.routes'
import { adminCustomersRouter } from '@/modules/loyalty/loyalty.routes'
import { adminEnquiriesRouter } from '@/modules/enquiries/enquiries.routes'
import { adminReviewsRouter } from '@/modules/reviews/reviews.routes'
import { adminVendorsRouter } from '@/modules/vendors/vendors.routes'
import {
  adminEnquiryPaymentsRouter,
  adminPaymentsRouter,
  adminVendorSettlementRouter,
} from '@/modules/payments/payments.routes'
import {
  adminAuditLogsRouter,
  adminDashboardRouter,
} from '@/modules/dashboard/dashboard.routes'
import { sendData } from '@/shared/http'
import { updateAdminProfileSchema } from './admin.schemas'
import { getAdminSession, updateAdminProfile } from './admin.service'
import './admin.schemas'
import '@/modules/notifications/notifications.schemas'
import '@/modules/contact/contact.schemas'
import '@/modules/newsletter/newsletter.schemas'
import '@/modules/coupons/coupons.schemas'
import '@/modules/loyalty/loyalty.schemas'
import '@/modules/enquiries/enquiries.schemas'
import '@/modules/reviews/reviews.schemas'
import '@/modules/vendors/vendors.schemas'
import '@/modules/dashboard/dashboard.schemas'

export const adminRouter = Router()

adminRouter.use('/media', adminMediaRouter)
adminRouter.use('/destinations', adminDestinationsRouter)
adminRouter.use('/themes', adminThemesRouter)
adminRouter.use('/packages', adminPackagesRouter)
adminRouter.use('/settings', adminSettingsRouter)
adminRouter.use('/offers', adminOffersRouter)
adminRouter.use('/videos', adminVideosRouter)
adminRouter.use('/faqs', adminFaqsRouter)
adminRouter.use('/gallery', adminGalleryRouter)
adminRouter.use('/blogs', adminBlogsRouter)
adminRouter.use('/blog-categories', adminBlogCategoriesRouter)
adminRouter.use('/notifications', adminNotificationsRouter)
adminRouter.use('/contact-messages', adminContactRouter)
adminRouter.use('/newsletter-subscribers', adminNewsletterRouter)
adminRouter.use('/coupons', adminCouponsRouter)
adminRouter.use('/customers', adminCustomersRouter)
adminRouter.use('/enquiries/:enquiryId', adminEnquiryPaymentsRouter)
adminRouter.use('/enquiries', adminEnquiriesRouter)
adminRouter.use('/payments', adminPaymentsRouter)
adminRouter.use('/reviews', adminReviewsRouter)
adminRouter.use('/vendors/:vendorId', adminVendorSettlementRouter)
adminRouter.use('/vendors', adminVendorsRouter)
adminRouter.use('/dashboard', adminDashboardRouter)
adminRouter.use('/audit-logs', adminAuditLogsRouter)

adminRouter.get('/session', requireSuperAdmin, async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const session = await getAdminSession(principal.userId, {
      email: principal.email,
      name: req.account?.name ?? null,
    })
    sendData(res, session)
  } catch (error) {
    next(error)
  }
})

adminRouter.patch('/profile', requireSuperAdmin, async (req, res, next) => {
  try {
    const principal = getPrincipal(req)
    const input = updateAdminProfileSchema.parse(req.body)
    const session = await updateAdminProfile(
      principal.userId,
      input,
      {
        ip: req.ip || req.socket.remoteAddress || undefined,
        userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined,
        requestId: req.id ? String(req.id) : undefined,
      },
      {
        email: principal.email,
        name: req.account?.name ?? null,
      },
    )
    sendData(res, session)
  } catch (error) {
    next(error)
  }
})
