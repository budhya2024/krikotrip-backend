import { Router } from 'express'
import { pingDatabase } from '@/db/client'
import { checkAuthReachable } from '@/integrations/auth/neon-auth'
import { checkStorageReachable } from '@/integrations/storage/object-storage'
import { logger } from '@/shared/logger'

type DependencyStatus = 'up' | 'down'

const probe = async (name: string, check: () => Promise<void>): Promise<[string, DependencyStatus]> => {
  try {
    await check()
    return [name, 'up']
  } catch (error) {
    logger.warn({ err: error, dependency: name }, 'Readiness probe failed')
    return [name, 'down']
  }
}

export const healthRouter = Router()

healthRouter.get('/live', (_req, res) => {
  res.json({ status: 'ok' })
})

healthRouter.get('/ready', async (_req, res) => {
  const results = await Promise.all([
    probe('database', pingDatabase),
    probe('auth', checkAuthReachable),
    probe('storage', checkStorageReachable),
  ])
  const dependencies = Object.fromEntries(results)
  const ready = results.every(([, status]) => status === 'up')
  res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'degraded', dependencies })
})
