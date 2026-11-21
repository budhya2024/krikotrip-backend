import type { Principal } from '@/integrations/auth/principal'
import type { ResolvedAccount } from '@/integrations/auth/account'

declare global {
  namespace Express {
    interface Request {
      principal?: Principal
      account?: ResolvedAccount
    }
  }
}

export {}
