import type { CookieOptions, Request, Response } from 'express'
import { env, isProduction } from '@/config/env'
import type { AuthAudience } from './principal'

const refreshCookiePath = '/api/v1/auth'

const cookieNames: Record<AuthAudience, { access: string; refresh: string }> = {
  admin: { access: 'kt_admin_access', refresh: 'kt_admin_refresh' },
  customer: { access: 'kt_access', refresh: 'kt_refresh' },
  vendor: { access: 'kt_vendor_access', refresh: 'kt_vendor_refresh' },
}

const baseCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax',
  ...(env.AUTH_COOKIE_DOMAIN ? { domain: env.AUTH_COOKIE_DOMAIN } : {}),
})

const parseCookieHeader = (header: string | undefined): Map<string, string> => {
  const cookies = new Map<string, string>()
  if (!header) return cookies
  for (const part of header.split(';')) {
    const separatorIndex = part.indexOf('=')
    if (separatorIndex <= 0) continue
    const name = part.slice(0, separatorIndex).trim()
    const value = part.slice(separatorIndex + 1).trim()
    try {
      cookies.set(name, decodeURIComponent(value))
    } catch {
      cookies.set(name, value)
    }
  }
  return cookies
}

export const readAccessCookie = (req: Request, audience: AuthAudience): string | null =>
  parseCookieHeader(req.headers.cookie).get(cookieNames[audience].access) ?? null

export const readRefreshCookie = (req: Request, audience: AuthAudience): string | null =>
  parseCookieHeader(req.headers.cookie).get(cookieNames[audience].refresh) ?? null

export const setAuthCookies = (
  res: Response,
  audience: AuthAudience,
  tokens: { accessToken: string; refreshToken: string },
) => {
  res.cookie(cookieNames[audience].access, tokens.accessToken, {
    ...baseCookieOptions(),
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000,
  })
  res.cookie(cookieNames[audience].refresh, tokens.refreshToken, {
    ...baseCookieOptions(),
    path: refreshCookiePath,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  })
}

export const clearAuthCookies = (res: Response, audience: AuthAudience) => {
  res.clearCookie(cookieNames[audience].access, { ...baseCookieOptions(), path: '/' })
  res.clearCookie(cookieNames[audience].refresh, { ...baseCookieOptions(), path: refreshCookiePath })
}
