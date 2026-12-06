import type { Principal } from '@/integrations/auth/principal'
import type { ResolvedAccount } from '@/integrations/auth/account'
import type { VendorMemberContext } from '@/integrations/auth/vendor-membership.policy'

declare global {
  namespace Express {
    interface Request {
      principal?: Principal
      account?: ResolvedAccount
      vendorMember?: VendorMemberContext
    }
  }
}

export {}
