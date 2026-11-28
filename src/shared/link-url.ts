import { z } from 'zod'

const maxLinkLength = 2048

const isSafeRelativePath = (value: string) => value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')

const isAllowedHttpsUrl = (value: string, allowedHosts: ReadonlySet<string>) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.username === '' && url.password === '' && allowedHosts.has(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

export const isSafeLinkUrl = (value: string, allowedHosts: ReadonlySet<string>) =>
  value.length <= maxLinkLength && (isSafeRelativePath(value) || isAllowedHttpsUrl(value, allowedHosts))

export const safeLinkUrlSchema = (allowedHosts: ReadonlySet<string>) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((value) => isSafeLinkUrl(value, allowedHosts), 'Link must be a site path starting with / or an https link to an allowed domain')

export const httpsUrlSchema = z
  .string()
  .trim()
  .max(maxLinkLength)
  .url()
  .refine((value) => value.startsWith('https://'), 'Must be an https:// URL')
