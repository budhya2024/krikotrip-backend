import { logger } from '@/shared/logger'
import { newId } from '@/shared/ids'
import type { MailerPort, SendEmailOptions, SendEmailResult } from '../types'

export class LogMailer implements MailerPort {
  async send(options: SendEmailOptions): Promise<SendEmailResult> {
    const messageId = `log-${newId()}`
    logger.info(
      {
        to: options.to,
        subject: options.subject,
        messageId,
      },
      'Email logged by LogMailer adapter',
    )
    return {
      success: true,
      messageId,
    }
  }
}
