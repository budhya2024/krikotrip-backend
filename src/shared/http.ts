import type { Response } from 'express'

export type FacetCounts = Record<string, Record<string, number>>

export interface ResponseMeta {
  page?: number
  limit?: number
  total?: number
  totalPages?: number
  facets?: FacetCounts
}

export const sendData = <T>(res: Response, data: T, status = 200, meta?: ResponseMeta) => {
  res.status(status).json(meta ? { data, meta } : { data })
}

export const sendNoContent = (res: Response) => {
  res.status(204).end()
}
