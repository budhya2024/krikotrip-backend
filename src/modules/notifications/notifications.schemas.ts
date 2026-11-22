import { z } from 'zod'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const notificationTypeValues = ['booking', 'review', 'vendor', 'contact'] as const
export const notificationTypeSchema = z.enum(notificationTypeValues)

export const notificationItemSchema = z.object({
  id: z.string().uuid(),
  type: notificationTypeSchema,
  title: z.string(),
  body: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  targetTab: z.string().nullable(),
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
})

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: z.enum(['true', 'false', '1', '0']).optional(),
})

export const notificationListResponseSchema = z.object({
  data: z.array(notificationItemSchema),
  meta: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
})

export const unreadCountResponseSchema = z.object({
  data: z.object({
    unreadCount: z.number().int().min(0),
  }),
})

export const notificationIdParamSchema = z.object({
  id: z.string().uuid(),
})

export const markNotificationReadResponseSchema = z.object({
  data: z.object({
    id: z.string().uuid(),
    readAt: z.string().datetime(),
  }),
})

export const markAllNotificationsReadResponseSchema = z.object({
  data: z.object({
    updatedCount: z.number().int().min(0),
  }),
})

registerRoute({
  method: 'get',
  path: '/admin/notifications',
  summary: 'List admin notifications',
  tags: ['Admin Notifications'],
  request: {
    query: listNotificationsQuerySchema,
  },
  responses: {
    200: {
      description: 'List of admin notifications',
      schema: notificationListResponseSchema,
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
  path: '/admin/notifications/unread-count',
  summary: 'Get count of unread admin notifications',
  tags: ['Admin Notifications'],
  responses: {
    200: {
      description: 'Unread notifications count',
      schema: unreadCountResponseSchema,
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
  path: '/admin/notifications/{id}/read',
  summary: 'Mark an admin notification as read',
  tags: ['Admin Notifications'],
  request: {
    params: notificationIdParamSchema,
  },
  responses: {
    200: {
      description: 'Notification marked as read',
      schema: markNotificationReadResponseSchema,
    },
    404: {
      description: 'Notification not found',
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
  path: '/admin/notifications/read-all',
  summary: 'Mark all admin notifications as read',
  tags: ['Admin Notifications'],
  responses: {
    200: {
      description: 'All notifications marked as read',
      schema: markAllNotificationsReadResponseSchema,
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
