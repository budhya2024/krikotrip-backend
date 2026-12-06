import { z } from 'zod'
import { authAudiences } from '@/integrations/auth/principal'
import { errorEnvelopeSchema, registerRoute } from '@/shared/openapi'
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth.policy'

export const authAudienceSchema = z.enum(authAudiences)

export const audienceParamsSchema = z.object({ audience: authAudienceSchema })

const emailSchema = z.email().max(254)
const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH)
const emailCodeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code')

export const passwordSignInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
})

export const customerSignUpSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema,
})

export const emailCodeRequestSchema = z.object({ email: emailSchema })

export const emailCodeSignInSchema = z.object({
  email: emailSchema,
  code: emailCodeSchema,
})

export const verifyEmailSchema = z.object({ code: emailCodeSchema })

export const forgotPasswordSchema = z.object({ email: emailSchema })

export const resetPasswordSchema = z.object({
  email: emailSchema,
  code: emailCodeSchema,
  newPassword: passwordSchema,
})

export const changePasswordSchema = z.object({
  currentPassword: z.string().max(PASSWORD_MAX_LENGTH).optional(),
  newPassword: passwordSchema,
})

export const emailChangeRequestSchema = z.object({ newEmail: emailSchema })

export const confirmEmailChangeSchema = z.object({
  newEmail: emailSchema,
  code: emailCodeSchema,
})

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  emailVerified: z.boolean(),
  hasPassword: z.boolean(),
})

export const authConfigSchema = z.object({
  passwordSignIn: z.boolean(),
  customerSignUp: z.boolean(),
  emailCodes: z.boolean(),
  google: z.boolean(),
})

export const authSessionResponseSchema = z.object({ data: z.object({ user: authUserSchema }) })
export const authConfigResponseSchema = z.object({ data: authConfigSchema })
export const authAcceptedResponseSchema = z.object({ data: z.object({ accepted: z.literal(true) }) })

export type AuthAudienceInput = z.infer<typeof authAudienceSchema>
export type PasswordSignInInput = z.infer<typeof passwordSignInSchema>
export type CustomerSignUpInput = z.infer<typeof customerSignUpSchema>
export type EmailCodeSignInInput = z.infer<typeof emailCodeSignInSchema>
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>
export type ConfirmEmailChangeInput = z.infer<typeof confirmEmailChangeSchema>
export type AuthUser = z.infer<typeof authUserSchema>
export type AuthConfig = z.infer<typeof authConfigSchema>

const authErrors = {
  401: { description: 'Invalid credentials or session', schema: errorEnvelopeSchema },
  403: { description: 'Not allowed', schema: errorEnvelopeSchema },
  429: { description: 'Too many attempts', schema: errorEnvelopeSchema },
}

registerRoute({
  method: 'get',
  path: '/auth/config',
  summary: 'Sign-in methods currently available',
  tags: ['Auth'],
  responses: { 200: { description: 'Auth configuration', schema: authConfigResponseSchema } },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/sign-in',
  summary: 'Sign in with email and password; sets httpOnly session cookies',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: passwordSignInSchema },
  responses: { 200: { description: 'Signed in', schema: authSessionResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/customer/sign-up',
  summary: 'Create a customer account; sets httpOnly session cookies',
  tags: ['Auth'],
  request: { body: customerSignUpSchema },
  responses: {
    201: { description: 'Account created', schema: authSessionResponseSchema },
    409: { description: 'Email already registered', schema: errorEnvelopeSchema },
    429: authErrors[429],
  },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/email-code',
  summary: 'Email a one-time sign-in code (only when email delivery is enabled)',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: emailCodeRequestSchema },
  responses: { 202: { description: 'Code sent if the account exists', schema: authAcceptedResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/email-code/verify',
  summary: 'Sign in with a one-time email code',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: emailCodeSignInSchema },
  responses: { 200: { description: 'Signed in', schema: authSessionResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/customer/verify-email',
  summary: 'Verify the signed-in customer email with a one-time code',
  tags: ['Auth'],
  request: { body: verifyEmailSchema },
  responses: { 200: { description: 'Email verified', schema: authSessionResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/customer/verify-email/resend',
  summary: 'Email a new verification code to the signed-in customer',
  tags: ['Auth'],
  responses: { 202: { description: 'Code sent', schema: authAcceptedResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/password/forgot',
  summary: 'Email a password reset code (only when email delivery is enabled)',
  tags: ['Auth'],
  request: { body: forgotPasswordSchema },
  responses: { 202: { description: 'Code sent if the account exists', schema: authAcceptedResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/password/reset',
  summary: 'Set a new password with a reset code; signs out every session',
  tags: ['Auth'],
  request: { body: resetPasswordSchema },
  responses: { 202: { description: 'Password reset', schema: authAcceptedResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/password',
  summary: 'Change the signed-in user password; other sessions are signed out',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: changePasswordSchema },
  responses: { 200: { description: 'Password changed', schema: authSessionResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/email/change',
  summary: 'Email a confirmation code to a new address (only when email delivery is enabled)',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: emailChangeRequestSchema },
  responses: {
    202: { description: 'Code sent to the new address', schema: authAcceptedResponseSchema },
    409: { description: 'Address already in use', schema: errorEnvelopeSchema },
    ...authErrors,
  },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/email/change/confirm',
  summary: 'Confirm the new email address with its code',
  tags: ['Auth'],
  request: { params: audienceParamsSchema, body: confirmEmailChangeSchema },
  responses: { 200: { description: 'Email changed', schema: z.object({ data: z.object({ user: authUserSchema }) }) }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/refresh',
  summary: 'Rotate the refresh cookie and issue a new access cookie',
  tags: ['Auth'],
  request: { params: audienceParamsSchema },
  responses: { 200: { description: 'Session refreshed', schema: authSessionResponseSchema }, ...authErrors },
})

registerRoute({
  method: 'post',
  path: '/auth/{audience}/sign-out',
  summary: 'Revoke the session and clear its cookies',
  tags: ['Auth'],
  request: { params: audienceParamsSchema },
  responses: { 202: { description: 'Signed out', schema: authAcceptedResponseSchema } },
})
