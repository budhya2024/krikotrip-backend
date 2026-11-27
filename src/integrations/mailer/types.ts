export interface SendEmailOptions {
  to: string | string[]
  subject: string
  html: string
  text?: string
  from?: string
  replyTo?: string
}

export interface SendEmailResult {
  success: boolean
  messageId?: string | undefined
  error?: string
}

export interface MailerPort {
  send(options: SendEmailOptions): Promise<SendEmailResult>
}
