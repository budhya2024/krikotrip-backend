import { z } from 'zod'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/modules/auth/auth.policy'
import { authSessionResponseSchema } from '@/modules/auth/auth.schemas'
import { vendorMemberSchema, vendorPortalRoleSchema } from '@/modules/vendors/vendors.schemas'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'

export const inviteMemberBodySchema = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.email().max(254),
  role: vendorPortalRoleSchema,
})

export const updateMemberBodySchema = z.object({
  role: vendorPortalRoleSchema.optional(),
  status: z.enum(['active', 'disabled']).optional(),
})

export const memberParamsSchema = z.object({ memberId: z.string().uuid() })
export const adminMemberParamsSchema = z.object({ id: z.string().uuid(), memberId: z.string().uuid() })
export const vendorIdParamsSchema = z.object({ id: z.string().uuid() })

export const invitationTokenSchema = z.string().trim().min(20).max(200)
export const invitationParamsSchema = z.object({ token: invitationTokenSchema })

export const acceptInvitationBodySchema = z.object({
  token: invitationTokenSchema,
  name: z.string().trim().min(2).max(100).optional(),
  password: z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH),
})

export const invitationPreviewSchema = z.object({
  vendorName: z.string(),
  memberName: z.string(),
  email: z.string(),
  role: vendorPortalRoleSchema,
  expiresAt: z.string().nullable(),
  requiresPassword: z.boolean(),
  accessBlockedReason: z.string().nullable(),
})

const memberResponseSchema = z.object({ data: vendorMemberSchema })
const memberListResponseSchema = z.object({ data: z.array(vendorMemberSchema) })
const memberInviteResponseSchema = z.object({
  data: z.object({ member: vendorMemberSchema, inviteUrl: z.string(), emailSent: z.boolean() }),
})
const memberDeletedResponseSchema = z.object({ data: z.object({ deleted: z.literal(true) }) })

const errorResponses = {
  403: { description: 'Not allowed', schema: errorEnvelopeSchema },
  404: { description: 'Vendor or member not found', schema: errorEnvelopeSchema },
  409: { description: 'Duplicate email, last vendor admin or invalid member change', schema: errorEnvelopeSchema },
}

interface MemberRouteGroup {
  basePath: string
  tag: string
  vendorParams?: z.ZodType
  memberParams: z.ZodType
}

const registerMemberRoutes = ({ basePath, tag, vendorParams, memberParams }: MemberRouteGroup) => {
  const vendorScope = vendorParams ? { params: vendorParams } : {}
  registerRoute({
    method: 'get',
    path: `${basePath}/members`,
    summary: 'List vendor team members',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: vendorScope,
    responses: { 200: { description: 'Members', schema: memberListResponseSchema }, ...errorResponses },
  })
  registerRoute({
    method: 'post',
    path: `${basePath}/members`,
    summary: 'Invite a vendor team member and return a shareable invite link',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: { ...vendorScope, body: inviteMemberBodySchema },
    responses: { 201: { description: 'Member invited', schema: memberInviteResponseSchema }, ...errorResponses },
  })
  registerRoute({
    method: 'patch',
    path: `${basePath}/members/{memberId}`,
    summary: 'Change a member role or enable/disable a member',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: { params: memberParams, body: updateMemberBodySchema },
    responses: { 200: { description: 'Member updated', schema: memberResponseSchema }, ...errorResponses },
  })
  registerRoute({
    method: 'delete',
    path: `${basePath}/members/{memberId}`,
    summary: 'Remove a vendor team member',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: { params: memberParams },
    responses: { 200: { description: 'Member removed', schema: memberDeletedResponseSchema }, ...errorResponses },
  })
  registerRoute({
    method: 'post',
    path: `${basePath}/members/{memberId}/invite`,
    summary: 'Issue a new invite link for a member who has not joined yet',
    tags: [tag],
    security: [{ bearerAuth: [] }],
    request: { params: memberParams },
    responses: { 200: { description: 'New invite issued', schema: memberInviteResponseSchema }, ...errorResponses },
  })
}

registerMemberRoutes({
  basePath: '/admin/vendors/{id}',
  tag: 'Vendors',
  vendorParams: vendorIdParamsSchema,
  memberParams: adminMemberParamsSchema,
})
registerMemberRoutes({ basePath: '/vendor', tag: 'Vendor Portal', memberParams: memberParamsSchema })

registerRoute({
  method: 'get',
  path: '/vendor/invitations/{token}',
  summary: 'Preview a vendor invitation',
  tags: ['Vendor Portal'],
  request: { params: invitationParamsSchema },
  responses: {
    200: { description: 'Invitation details', schema: z.object({ data: invitationPreviewSchema }) },
    404: { description: 'Unknown or already used invite', schema: errorEnvelopeSchema },
    410: { description: 'Invite expired', schema: errorEnvelopeSchema },
  },
})

registerRoute({
  method: 'post',
  path: '/vendor/invitations/accept',
  summary: 'Accept a vendor invitation and start a vendor session (sets kt_vendor_* cookies)',
  tags: ['Vendor Portal'],
  request: { body: acceptInvitationBodySchema },
  responses: {
    200: { description: 'Invitation accepted and signed in', schema: authSessionResponseSchema },
    401: { description: 'Wrong password for the existing account', schema: errorEnvelopeSchema },
    403: { description: 'Vendor inactive or portal access off', schema: errorEnvelopeSchema },
    404: { description: 'Unknown or already used invite', schema: errorEnvelopeSchema },
    409: { description: 'Account already belongs to another vendor', schema: errorEnvelopeSchema },
    410: { description: 'Invite expired', schema: errorEnvelopeSchema },
  },
})
