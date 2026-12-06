import { signAccessToken } from '@/integrations/auth/access-token'
import { setTestAccountResolver, type ResolvedAccount } from '@/integrations/auth/account'

const testAccounts = new Map<string, ResolvedAccount>()

export const installTestJwks = async () => {
  setTestAccountResolver((userId) => testAccounts.get(userId) ?? null)
}

export const restoreDefaultJwks = () => {
  setTestAccountResolver(null)
  testAccounts.clear()
}

export interface TestTokenClaims {
  userId: string
  email?: string | null
  emailVerified?: boolean
  role?: string
  banned?: boolean
  isSuperAdmin?: boolean
}

export const registerTestAccount = (account: ResolvedAccount) => {
  testAccounts.set(account.userId, account)
}

export const signTestToken = async (claims: TestTokenClaims): Promise<string> => {
  const isSuperAdmin = claims.isSuperAdmin ?? (claims.role === 'admin')
  const isBanned = claims.banned ?? false
  const role: ResolvedAccount['role'] = isSuperAdmin ? 'super_admin' : 'customer'

  testAccounts.set(claims.userId, {
    userId: claims.userId,
    email: claims.email ?? 'user@example.com',
    name: isSuperAdmin ? 'Test Admin' : 'Test Customer',
    emailVerified: claims.emailVerified ?? true,
    banned: isBanned,
    banReason: isBanned ? 'Policy violation' : null,
    banExpires: null,
    isSuperAdmin,
    role,
  })

  return signAccessToken({ userId: claims.userId, audience: isSuperAdmin ? 'admin' : 'customer' })
}

export const asGuest = () => ({})

export const asCustomer = async (
  claims?: Partial<TestTokenClaims>,
): Promise<{ Authorization: string }> => {
  const token = await signTestToken({
    userId: claims?.userId ?? '01a1ff00-0000-7000-8000-000000000001',
    email: claims?.email ?? 'customer@example.com',
    emailVerified: claims?.emailVerified ?? true,
    role: claims?.role ?? 'authenticated',
    banned: claims?.banned ?? false,
    isSuperAdmin: claims?.isSuperAdmin ?? false,
  })
  return { Authorization: `Bearer ${token}` }
}

export const asAdmin = async (
  claims?: Partial<TestTokenClaims>,
): Promise<{ Authorization: string }> => {
  const token = await signTestToken({
    userId: claims?.userId ?? '01a1ff00-0000-7000-8000-000000000002',
    email: claims?.email ?? 'admin@example.com',
    emailVerified: claims?.emailVerified ?? true,
    role: 'admin',
    banned: claims?.banned ?? false,
    isSuperAdmin: claims?.isSuperAdmin ?? true,
  })
  return { Authorization: `Bearer ${token}` }
}

export const asVendor = async (
  account: { userId: string; email: string; name?: string },
): Promise<{ Authorization: string }> => {
  testAccounts.set(account.userId, {
    userId: account.userId,
    email: account.email,
    name: account.name ?? 'Test Vendor',
    emailVerified: true,
    banned: false,
    banReason: null,
    banExpires: null,
    isSuperAdmin: false,
    role: 'vendor_member',
  })
  const token = await signAccessToken({ userId: account.userId, audience: 'vendor' })
  return { Authorization: `Bearer ${token}` }
}
