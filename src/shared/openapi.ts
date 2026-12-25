import { z } from 'zod'

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

export interface RouteDefinition {
  method: HttpMethod
  path: string
  summary?: string
  description?: string
  tags?: string[]
  security?: Array<Record<string, string[]>>
  request?: {
    params?: z.ZodType
    query?: z.ZodType
    body?: z.ZodType
  }
  responses: Record<number | string, ResponseDefinition>
}

export interface ResponseDefinition {
  description: string
  schema?: z.ZodType
  binaryMediaType?: string
}

const registeredRoutes: RouteDefinition[] = []

const normalizePath = (path: string): string =>
  path.replace(/:([a-zA-Z0-9_]+)/g, '{$1}')

const stripSchemaKeyword = (json: unknown): unknown => {
  if (!json || typeof json !== 'object') {
    return json
  }
  if (Array.isArray(json)) {
    return json.map(stripSchemaKeyword)
  }
  const record = json as Record<string, unknown>
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (key !== '$schema') {
      cleaned[key] = stripSchemaKeyword(value)
    }
  }
  return cleaned
}

const convertQueryParameters = (schema: z.ZodType) => {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>
  const properties = (jsonSchema.properties ?? {}) as Record<string, unknown>
  const requiredList = Array.isArray(jsonSchema.required) ? (jsonSchema.required as string[]) : []
  const required = new Set(requiredList)

  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    in: 'query',
    required: required.has(name),
    schema: stripSchemaKeyword(propSchema),
  }))
}

const convertPathParameters = (schema: z.ZodType) => {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>
  const properties = (jsonSchema.properties ?? {}) as Record<string, unknown>

  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    in: 'path',
    required: true,
    schema: stripSchemaKeyword(propSchema),
  }))
}

const toResponseObject = ({ description, schema, binaryMediaType }: ResponseDefinition) => {
  if (binaryMediaType) {
    return { description, content: { [binaryMediaType]: { schema: { type: 'string', format: 'binary' } } } }
  }
  if (schema) {
    return { description, content: { 'application/json': { schema: stripSchemaKeyword(z.toJSONSchema(schema)) } } }
  }
  return { description }
}

export const registerRoute = (route: RouteDefinition) => {
  registeredRoutes.push(route)
}

export const clearOpenApiRoutes = () => {
  registeredRoutes.length = 0
}

export const getOpenApiSpec = () => {
  const paths: Record<string, Record<string, unknown>> = {}

  for (const route of registeredRoutes) {
    const openApiPath = normalizePath(route.path)
    if (!paths[openApiPath]) {
      paths[openApiPath] = {}
    }

    const parameters: unknown[] = []

    if (route.request?.params) {
      parameters.push(...convertPathParameters(route.request.params))
    }

    if (route.request?.query) {
      parameters.push(...convertQueryParameters(route.request.query))
    }

    const responses: Record<string, unknown> = {}

    for (const [statusCode, resDef] of Object.entries(route.responses)) {
      responses[String(statusCode)] = toResponseObject(resDef)
    }

    const operation: Record<string, unknown> = {
      summary: route.summary,
      description: route.description,
      tags: route.tags,
      security: route.security,
      parameters: parameters.length > 0 ? parameters : undefined,
      responses,
    }

    if (route.request?.body) {
      operation.requestBody = {
        required: true,
        content: {
          'application/json': {
            schema: stripSchemaKeyword(z.toJSONSchema(route.request.body)),
          },
        },
      }
    }

    paths[openApiPath][route.method.toLowerCase()] = operation
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'KrikoTrip API',
      version: '1.0.0',
      description: 'KrikoTrip REST API',
    },
    servers: [
      {
        url: '/api/v1',
        description: 'Current environment v1 API',
      },
    ],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
  }
}

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
})

export const responseMetaSchema = z.object({
  page: z.number().int().optional(),
  limit: z.number().int().optional(),
  total: z.number().int().optional(),
  totalPages: z.number().int().optional(),
  facets: z.record(z.string(), z.record(z.string(), z.number().int())).optional(),
})

export const dataEnvelopeSchema = <T extends z.ZodType>(dataSchema: T) =>
  z.object({
    data: dataSchema,
    meta: responseMetaSchema.optional(),
  })
