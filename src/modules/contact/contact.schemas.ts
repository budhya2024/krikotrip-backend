import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const contactMessageStatusValues = ['unread', 'read', 'replied', 'archived'] as const
export const contactMessageStatusSchema = z.enum(contactMessageStatusValues)

export const createContactMessageSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  phoneCountryCode: z.string().trim().default('+91'),
  phone: z.string().trim().min(5).max(20),
  subject: z.string().trim().min(2).max(200),
  message: z.string().trim().min(5).max(5000),
  consent: z.boolean().refine((val) => val === true, {
    message: 'Consent is required',
  }),
  honeypot: z.string().optional(),
})

export const contactReplyItemSchema = z.object({
  id: z.string().uuid(),
  contactMessageId: z.string().uuid(),
  body: z.string(),
  sentByUserId: z.string(),
  emailOutboxId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
})

export const contactMessageItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  phoneCountryCode: z.string(),
  phone: z.string(),
  subject: z.string(),
  message: z.string(),
  consentAt: z.string().datetime(),
  status: contactMessageStatusSchema,
  readAt: z.string().datetime().nullable(),
  lastRepliedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})

export const contactMessageDetailSchema = contactMessageItemSchema.extend({
  replies: z.array(contactReplyItemSchema),
})

export const listContactMessagesQuerySchema = z.object({
  q: z.string().trim().optional(),
  status: z.enum([...contactMessageStatusValues, 'all']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const contactMessageIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const updateContactMessageStatusSchema = z.object({
  status: contactMessageStatusSchema,
})

export const createContactReplySchema = z.object({
  body: z.string().trim().min(1).max(10000),
})

export const contactMessageCreatedResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
  }),
})

export const contactMessageListResponseSchema = z.object({
  data: z.array(contactMessageItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
    unreadCount: z.number().int(),
  }),
})

export const contactMessageDetailResponseSchema = z.object({
  data: contactMessageDetailSchema,
})

export const contactReplyResponseSchema = z.object({
  data: contactReplyItemSchema,
})

export const genericSuccessResponseSchema = z.object({
  data: z.object({
    success: z.boolean(),
  }),
})

registerRoute({
  method: 'post',
  path: '/contact-messages',
  tags: ['Contact'],
  summary: 'Submit a contact message from the customer site',
  request: {
    body: createContactMessageSchema,
  },
  responses: {
    201: {
      description: 'Contact message successfully created',
      schema: contactMessageCreatedResponseSchema,
    },
    400: {
      description: 'Validation failed',
      schema: errorEnvelopeSchema,
    },
    429: {
      description: 'Rate limit exceeded',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/contact-messages',
  tags: ['Admin Contact'],
  summary: 'List contact messages for superadmin',
  request: {
    query: listContactMessagesQuerySchema,
  },
  responses: {
    200: {
      description: 'Contact messages list',
      schema: contactMessageListResponseSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'get',
  path: '/admin/contact-messages/{id}',
  tags: ['Admin Contact'],
  summary: 'Get contact message detail and conversation thread (marks as read)',
  request: {
    params: contactMessageIdParamSchema,
  },
  responses: {
    200: {
      description: 'Contact message detail',
      schema: contactMessageDetailResponseSchema,
    },
    404: {
      description: 'Message not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'patch',
  path: '/admin/contact-messages/{id}/status',
  tags: ['Admin Contact'],
  summary: 'Update contact message status',
  request: {
    params: contactMessageIdParamSchema,
    body: updateContactMessageStatusSchema,
  },
  responses: {
    200: {
      description: 'Updated message',
      schema: contactMessageDetailResponseSchema,
    },
    404: {
      description: 'Message not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'delete',
  path: '/admin/contact-messages/{id}',
  tags: ['Admin Contact'],
  summary: 'Soft-delete a contact message',
  request: {
    params: contactMessageIdParamSchema,
  },
  responses: {
    200: {
      description: 'Message deleted',
      schema: genericSuccessResponseSchema,
    },
    404: {
      description: 'Message not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})

registerRoute({
  method: 'post',
  path: '/admin/contact-messages/{id}/replies',
  tags: ['Admin Contact'],
  summary: 'Send an email reply to a contact message',
  request: {
    params: contactMessageIdParamSchema,
    body: createContactReplySchema,
  },
  responses: {
    201: {
      description: 'Reply created and email queued in outbox',
      schema: contactReplyResponseSchema,
    },
    404: {
      description: 'Message not found',
      schema: errorEnvelopeSchema,
    },
    401: {
      description: 'Unauthorized',
      schema: errorEnvelopeSchema,
    },
    403: {
      description: 'Forbidden',
      schema: errorEnvelopeSchema,
    },
  },
})
