import { env } from '@/config/env'
import { logger } from '@/shared/logger'
import type { MailerPort, SendEmailOptions, SendEmailResult } from '../types'

export class ResendMailer implements MailerPort {
  private readonly apiKey: string

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? env.RESEND_API_KEY ?? ''
  }

  async send(options: SendEmailOptions): Promise<SendEmailResult> {
    if (!this.apiKey) {
      return {
        success: false,
        error: 'RESEND_API_KEY is not configured',
      }
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: options.from ?? env.EMAIL_FROM,
          to: Array.isArray(options.to) ? options.to : [options.to],
          subject: options.subject,
          html: options.html,
          text: options.text,
          reply_to: options.replyTo,
        }),
      })

      if (!response.ok) {
        const errorText = await response.text()
        logger.error({ status: response.status, errorText }, 'Resend API call failed')
        return {
          success: false,
          error: `Resend error (${response.status}): ${errorText}`,
        }
      }

      const data = (await response.json()) as { id?: string }
      return {
        success: true,
        messageId: data.id,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logger.error({ err: error }, 'Resend mailer network error')
      return {
        success: false,
        error: message,
      }
    }
  }
}
