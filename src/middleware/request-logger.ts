import { pinoHttp } from 'pino-http'
import { uuidv7 } from 'uuidv7'
import { logger } from '@/shared/logger'

const requestIdPattern = /^[A-Za-z0-9-]{8,64}$/
const invitationTokenPath = /(\/vendor\/invitations\/)(?!accept(?:[/?#]|$))[^/?#]+/

export const redactSensitiveUrl = (url: string): string => url.replace(invitationTokenPath, '$1[redacted]')

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id']
    const requestId = typeof incoming === 'string' && requestIdPattern.test(incoming) ? incoming : uuidv7()
    res.setHeader('X-Request-Id', requestId)
    return requestId
  },
  customLogLevel: (_req, res, error) => {
    if (error || res.statusCode >= 500) {
      return 'error'
    }
    return res.statusCode >= 400 ? 'warn' : 'info'
  },
  autoLogging: { ignore: (req) => req.url?.startsWith('/health') ?? false },
  serializers: {
    req: (req: { id: string; method: string; url: string }) => ({
      id: req.id,
      method: req.method,
      url: redactSensitiveUrl(req.url),
    }),
    res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
  },
})
