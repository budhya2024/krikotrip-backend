import { describe, expect, it } from 'bun:test'
import express from 'express'
import { errorHandler } from '@/middleware/error-handler'
import { idempotent } from '@/middleware/idempotency'

describe('idempotent middleware', () => {
  it(
    'replays response on matching key and rejects conflict on different body',
    async () => {
    let callCount = 0
    const app = express()
    app.use(express.json())

    app.post('/test-action', idempotent('test_scope'), (req, res) => {
      callCount += 1
      res.status(200).json({ callCount, echo: req.body })
    })

    app.use(errorHandler)

    const server = app.listen(0)
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new Error('Server address unavailable')
    }

    const url = `http://localhost:${address.port}/test-action`
    const key = `test-key-${Date.now()}`

    try {
      const res1 = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amount: 5000 }),
      })

      expect(res1.status).toBe(200)
      const data1 = (await res1.json()) as { callCount: number; echo: { amount: number } }
      expect(data1.callCount).toBe(1)
      expect(data1.echo.amount).toBe(5000)

      const res2 = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amount: 5000 }),
      })

      expect(res2.status).toBe(200)
      expect(res2.headers.get('idempotent-replayed')).toBe('true')
      const data2 = (await res2.json()) as { callCount: number; echo: { amount: number } }
      expect(data2.callCount).toBe(1)
      expect(callCount).toBe(1)

      const resConflict = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify({ amount: 9999 }),
      })

      expect(resConflict.status).toBe(409)
      const conflictBody = (await resConflict.json()) as { error: { code: string } }
      expect(conflictBody.error.code).toBe('CONFLICT')
      expect(callCount).toBe(1)

      const resNoKey = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ amount: 100 }),
      })

      expect(resNoKey.status).toBe(200)
      const dataNoKey = (await resNoKey.json()) as { callCount: number }
      expect(dataNoKey.callCount).toBe(2)
      expect(callCount).toBe(2)
    } finally {
      server.close()
    }
  }, 15000)
})
