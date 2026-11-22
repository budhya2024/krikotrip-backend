import { env } from '@/config/env'
import { LogMailer } from './adapters/log.mailer'
import { ResendMailer } from './adapters/resend.mailer'
import type { MailerPort } from './types'

let cachedMailer: MailerPort | null = null

export const getMailer = (): MailerPort => {
  if (cachedMailer) {
    return cachedMailer
  }

  if (env.MAILER_ADAPTER === 'resend' && env.RESEND_API_KEY) {
    cachedMailer = new ResendMailer(env.RESEND_API_KEY)
  } else {
    cachedMailer = new LogMailer()
  }

  return cachedMailer
}

export const setTestMailer = (mailer: MailerPort | null) => {
  cachedMailer = mailer
}

export * from './types'
export * from './templates'
