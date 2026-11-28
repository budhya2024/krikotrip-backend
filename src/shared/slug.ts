import { z } from 'zod'

const maxSlugLength = 120

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const slugSchema = z.string().min(1).max(maxSlugLength).regex(slugPattern, 'Must be lowercase words separated by hyphens')

export const slugify = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxSlugLength)
    .replace(/-+$/g, '')

const releasedSlugPrefixLength = 90

export const releasedSlug = (slug: string, id: string) =>
  `${slug.slice(0, releasedSlugPrefixLength).replace(/-+$/g, '')}-deleted-${id.replace(/-/g, '').slice(-12)}`
