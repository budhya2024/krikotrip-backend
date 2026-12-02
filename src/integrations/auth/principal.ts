export type AuthAudience = 'admin' | 'customer'

export interface Principal {
  userId: string
  audience: AuthAudience
  email: string | null
  emailVerified: boolean
}
