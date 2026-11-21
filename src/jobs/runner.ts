import { env } from '@/config/env'
import { logger } from '@/shared/logger'

export interface JobDefinition {
  name: string
  intervalMs: number
  run: () => Promise<void>
}

interface ActiveJob {
  definition: JobDefinition
  timer: ReturnType<typeof setInterval> | null
  isRunning: boolean
  currentPromise: Promise<void> | null
}

const registeredJobs = new Map<string, JobDefinition>()
const activeJobs: ActiveJob[] = []
let isStarted = false
let isStopping = false

export const registerJob = (job: JobDefinition) => {
  registeredJobs.set(job.name, job)
}

export const clearRegisteredJobs = () => {
  registeredJobs.clear()
}

export const executeJobSafely = async (activeJob: ActiveJob) => {
  if (activeJob.isRunning || isStopping) {
    return
  }

  activeJob.isRunning = true
  const execution = (async () => {
    try {
      await activeJob.definition.run()
    } catch (error) {
      logger.error({ err: error, job: activeJob.definition.name }, 'Job execution failed')
    } finally {
      activeJob.isRunning = false
      activeJob.currentPromise = null
    }
  })()

  activeJob.currentPromise = execution
  await execution
}

export const startJobs = () => {
  if (!env.JOBS_ENABLED) {
    logger.info('Background jobs disabled by JOBS_ENABLED')
    return
  }

  if (isStarted) {
    return
  }

  isStarted = true
  isStopping = false

  for (const job of registeredJobs.values()) {
    const active: ActiveJob = {
      definition: job,
      timer: null,
      isRunning: false,
      currentPromise: null,
    }

    active.timer = setInterval(() => {
      void executeJobSafely(active)
    }, job.intervalMs)

    active.timer.unref()
    activeJobs.push(active)

    void executeJobSafely(active)
  }

  logger.info({ count: activeJobs.length }, 'Background job runner started')
}

export const stopJobs = async (timeoutMs = 5000) => {
  if (!isStarted || isStopping) {
    return
  }

  isStopping = true
  logger.info('Stopping background job runner')

  for (const active of activeJobs) {
    if (active.timer) {
      clearInterval(active.timer)
      active.timer = null
    }
  }

  const inFlightPromises = activeJobs
    .map((active) => active.currentPromise)
    .filter((promise): promise is Promise<void> => promise !== null)

  if (inFlightPromises.length > 0) {
    const timeoutPromise = new Promise((resolve) => setTimeout(resolve, timeoutMs))
    await Promise.race([Promise.all(inFlightPromises), timeoutPromise])
  }

  activeJobs.length = 0
  isStarted = false
  isStopping = false
  logger.info('Background job runner stopped')
}
