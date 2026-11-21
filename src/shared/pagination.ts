import { z } from 'zod'

export const maxPageLimit = 100

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(maxPageLimit).default(20),
})

export type PaginationQuery = z.infer<typeof paginationQuerySchema>

export const toOffset = ({ page, limit }: PaginationQuery) => (page - 1) * limit

export const buildPageMeta = ({ page, limit }: PaginationQuery, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.max(1, Math.ceil(total / limit)),
})
