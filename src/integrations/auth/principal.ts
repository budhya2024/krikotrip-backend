export const authAudiences = ['admin', 'customer', 'vendor'] as const

export type AuthAudience = (typeof authAudiences)[number]

export interface Principal {
  userId: string
  audience: AuthAudience
  email: string | null
  emailVerified: boolean
}
