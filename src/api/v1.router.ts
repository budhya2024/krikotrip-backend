import { Router } from 'express'
import { env } from '@/config/env'
import { authenticate } from '@/middleware/authenticate'
import { adminApiRateLimiter, vendorApiRateLimiter } from '@/middleware/rate-limit'
import { sessionRouter } from '@/modules/session/session.routes'
import { authRouter } from '@/modules/auth/auth.routes'
import { meRouter } from '@/modules/customer/customer.routes'
import { adminRouter } from '@/modules/admin/admin.routes'
import { publicDestinationsRouter } from '@/modules/destinations/destinations.routes'
import { publicThemesRouter } from '@/modules/themes/themes.routes'
import { publicPackagesRouter } from '@/modules/packages/packages.routes'
import { publicSettingsRouter } from '@/modules/settings/settings.routes'
import { publicOffersRouter } from '@/modules/content/offers/offers.routes'
import { publicVideosRouter } from '@/modules/content/videos/videos.routes'
import { publicFaqsRouter } from '@/modules/content/faqs/faqs.routes'
import { publicGalleryRouter } from '@/modules/gallery/gallery.routes'
import { publicBlogsRouter } from '@/modules/blogs/blogs.routes'
import { publicContactRouter } from '@/modules/contact/contact.routes'
import { publicCouponsRouter } from '@/modules/coupons/coupons.routes'
import { publicNewsletterRouter } from '@/modules/newsletter/newsletter.routes'
import {
  publicCallbackRouter,
  publicEnquiriesRouter,
} from '@/modules/enquiries/enquiries.routes'
import {
  helpfulVotesRouter,
  packageReviewsRouter,
  publicTestimonialsRouter,
} from '@/modules/reviews/reviews.routes'
import {
  publicVendorInvitationsRouter,
  vendorRouter,
} from '@/modules/vendor-portal/vendor-portal.routes'
import { getOpenApiSpec } from '@/shared/openapi'

export const v1Router = Router()

if (env.NODE_ENV !== 'production' || env.EXPOSE_OPENAPI) {
  v1Router.get('/openapi.json', (_req, res) => {
    res.json(getOpenApiSpec())
  })
}

v1Router.use('/auth', authRouter)
v1Router.use('/destinations', publicDestinationsRouter)
v1Router.use('/themes', publicThemesRouter)
v1Router.use('/packages', packageReviewsRouter)
v1Router.use('/packages', publicPackagesRouter)
v1Router.use('/testimonials', publicTestimonialsRouter)
v1Router.use('/reviews', helpfulVotesRouter)
v1Router.use('/site/settings', publicSettingsRouter)
v1Router.use('/offers', publicOffersRouter)
v1Router.use('/videos', publicVideosRouter)
v1Router.use('/faqs', publicFaqsRouter)
v1Router.use('/gallery', publicGalleryRouter)
v1Router.use('/blogs', publicBlogsRouter)
v1Router.use('/contact-messages', publicContactRouter)
v1Router.use('/coupons', publicCouponsRouter)
v1Router.use('/newsletter', publicNewsletterRouter)
v1Router.use('/enquiries', publicEnquiriesRouter)
v1Router.use('/callback-requests', publicCallbackRouter)
v1Router.use('/vendor/invitations', publicVendorInvitationsRouter)

v1Router.use(authenticate)
v1Router.use('/session', sessionRouter)
v1Router.use('/me', meRouter)
v1Router.use('/admin', adminApiRateLimiter, adminRouter)
v1Router.use('/vendor', vendorApiRateLimiter, vendorRouter)
