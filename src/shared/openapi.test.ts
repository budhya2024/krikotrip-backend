import { describe, expect, it } from 'bun:test'
import { createApp } from '@/app'
import { getOpenApiSpec } from '@/shared/openapi'
import '@/modules/session/session.schemas'

interface TestSchemaProperty {
  type?: string
  properties?: Record<string, TestSchemaProperty>
}

interface TestResponseDefinition {
  content?: {
    'application/json'?: {
      schema?: {
        properties: {
          data: TestSchemaProperty
        }
      }
    }
  }
}

describe('openapi', () => {
  it('generates a valid openapi 3.1 specification listing session', () => {
    const spec = getOpenApiSpec()

    expect(spec.openapi).toBe('3.1.0')
    expect(spec.info.title).toBe('KrikoTrip API')
    expect(spec.paths).toBeDefined()
    expect(spec.paths['/session']).toBeDefined()

    const sessionGet = spec.paths['/session']?.get as Record<string, unknown>
    expect(sessionGet).toBeDefined()
    expect(sessionGet.tags).toEqual(['Session'])
    expect(sessionGet.security).toEqual([{ bearerAuth: [] }])

    const responses = sessionGet.responses as Record<string, TestResponseDefinition>
    expect(responses['200']).toBeDefined()
    expect(responses['401']).toBeDefined()

    const schema = responses['200']?.content?.['application/json']?.schema
    expect(schema).toBeDefined()
    expect(schema?.properties.data).toBeDefined()
    expect(schema?.properties.data.properties?.userId?.type).toBe('string')
    expect(schema?.properties.data.properties?.emailVerified?.type).toBe('boolean')
  })

  it('matches openapi snapshot', () => {
    const spec = getOpenApiSpec()
    expect(spec).toMatchSnapshot()
  })

  it('serves openapi json through the api', async () => {
    const app = createApp()
    const server = app.listen(0)
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new Error('Unable to get server port')
    }

    try {
      const response = await fetch(`http://localhost:${address.port}/api/v1/openapi.json`)
      expect(response.status).toBe(200)

      const body = (await response.json()) as { openapi: string; paths: Record<string, unknown> }
      expect(body.openapi).toBe('3.1.0')
      expect(body.paths['/session']).toBeDefined()
    } finally {
      server.close()
    }
  })
})
