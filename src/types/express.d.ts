import type { Principal } from '@/integrations/auth/principal'

declare global {
  namespace Express {
    interface Request {
      principal?: Principal
    }
  }
}

export {}
