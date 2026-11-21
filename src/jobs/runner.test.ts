import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import {
  clearRegisteredJobs,
  registerJob,
  startJobs,
  stopJobs,
} from '@/jobs/runner'

describe('job runner', () => {
  beforeEach(() => {
    clearRegisteredJobs()
  })

  afterEach(async () => {
    await stopJobs()
    clearRegisteredJobs()
  })

  it('runs registered jobs on interval and stops cleanly', async () => {
    let executionCount = 0

    registerJob({
      name: 'test-counter-job',
      intervalMs: 50,
      run: async () => {
        executionCount += 1
      },
    })

    startJobs()

    await new Promise((resolve) => setTimeout(resolve, 140))
    expect(executionCount).toBeGreaterThanOrEqual(1)

    const countBeforeStop = executionCount
    await stopJobs()

    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(executionCount).toBe(countBeforeStop)
  })
})
