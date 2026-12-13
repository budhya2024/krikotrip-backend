import type { VendorMemberContext } from '@/integrations/auth/vendor-membership.policy'

export interface PortalActor extends VendorMemberContext {
  userId: string
}

export interface PortalAuditContext {
  ip?: string | undefined
  userAgent?: string | undefined
  requestId?: string | undefined
}
