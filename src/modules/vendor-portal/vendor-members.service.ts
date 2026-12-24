import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm'
import { env } from '@/config/env'
import { db, type DbTransaction } from '@/db/client'
import {
  users,
  vendorMembers,
  vendors,
  type VendorMember as VendorMemberRow,
  type VendorPortalRole,
} from '@/db/schema'
import { vendorAccessDenialReason } from '@/integrations/auth/vendor-membership.policy'
import { auditLog } from '@/modules/audit/audit.service'
import { normalizeEmail } from '@/modules/auth/auth.policy'
import {
  emailDeliveryEnabled,
  hashPassword,
  isBanned,
  issueUserSession,
  revokeAudienceSessions,
  verifyUserPassword,
  type IssuedSession,
  type RequestContext,
} from '@/modules/auth/auth.service'
import { enqueueEmail } from '@/modules/notifications/email-outbox.service'
import type { AuditContext } from '@/modules/vendors/vendors.service'
import { AppError } from '@/shared/errors'
import { requireRow } from '@/shared/rows'
import {
  assertKeepsActiveAdmin,
  assertMemberInvitable,
  assertNotSelfRemoval,
  assertVendorReadyForInvites,
  buildInviteUrl,
  generateInviteToken,
  hashInviteToken,
  inviteExpiryFrom,
  isInvitePending,
  resolveInvitationState,
  type MemberChange,
} from './vendor-portal.policy'

export type MemberActor =
  | { type: 'super_admin'; userId: string }
  | { type: 'vendor_member'; userId: string; memberId: string }

export interface InviteMemberInput {
  name: string
  email: string
  role: VendorPortalRole
}

export interface UpdateMemberInput {
  role?: VendorPortalRole | undefined
  status?: 'active' | 'disabled' | undefined
}

export interface AcceptInvitationInput {
  token: string
  name?: string | undefined
  password: string
}

export const toVendorMember = (row: VendorMemberRow, now: Date) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.portalRole,
  status: row.status,
  invitePending: isInvitePending(row, now),
  inviteExpiresAt: row.inviteExpiresAt ? row.inviteExpiresAt.toISOString() : null,
  lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
})

export type VendorMemberView = ReturnType<typeof toVendorMember>

const memberActorId = (actor: MemberActor): string | null => (actor.type === 'vendor_member' ? actor.memberId : null)

const writeMemberAudit = (
  tx: DbTransaction,
  actor: MemberActor,
  action: string,
  memberId: string,
  changes: Record<string, unknown>,
  auditContext: AuditContext | undefined,
) =>
  auditLog(tx, {
    actorUserId: actor.userId,
    actorType: actor.type,
    action,
    entityType: 'vendor_member',
    entityId: memberId,
    changes,
    ip: auditContext?.ip ?? null,
    userAgent: auditContext?.userAgent ?? null,
    requestId: auditContext?.requestId ?? null,
  })

const findVendor = async (executor: typeof db | DbTransaction, vendorId: string) => {
  const [vendor] = await executor
    .select({
      id: vendors.id,
      businessName: vendors.businessName,
      status: vendors.status,
      portalAccess: vendors.portalAccess,
    })
    .from(vendors)
    .where(and(eq(vendors.id, vendorId), isNull(vendors.deletedAt)))
    .limit(1)
  if (!vendor) {
    throw new AppError('NOT_FOUND', 'Vendor not found')
  }
  return vendor
}

const lockVendorMembers = (tx: DbTransaction, vendorId: string) =>
  tx
    .select()
    .from(vendorMembers)
    .where(eq(vendorMembers.vendorId, vendorId))
    .orderBy(asc(vendorMembers.createdAt))
    .for('update')

const findLockedMember = (members: readonly VendorMemberRow[], memberId: string): VendorMemberRow => {
  const member = members.find((candidate) => candidate.id === memberId)
  if (!member) {
    throw new AppError('NOT_FOUND', 'Member not found')
  }
  return member
}

const issueInvite = async (
  tx: DbTransaction,
  input: { member: VendorMemberRow; vendorName: string; now: Date },
) => {
  const token = generateInviteToken()
  const inviteExpiresAt = inviteExpiryFrom(input.now)
  const [updated] = await tx
    .update(vendorMembers)
    .set({ inviteTokenHash: hashInviteToken(token), inviteExpiresAt })
    .where(eq(vendorMembers.id, input.member.id))
    .returning()
  const member = requireRow(updated, 'Failed to issue the invite')
  const inviteUrl = buildInviteUrl(env.VENDOR_PORTAL_URL, token)
  if (emailDeliveryEnabled()) {
    const existingUser = await findUserRecordByEmail(tx, member.email)
    await enqueueEmail(tx, {
      template: 'vendor_invitation',
      toEmail: member.email,
      payload: {
        vendorName: input.vendorName,
        memberName: member.name,
        email: member.email,
        hasExistingAccount: existingUser !== null,
        portalUrl: env.VENDOR_PORTAL_URL,
        inviteUrl,
        expiresAt: inviteExpiresAt.toISOString(),
      },
    })
  }
  return { member, inviteUrl, emailSent: emailDeliveryEnabled() }
}

export const listMembers = async (vendorId: string) => {
  await findVendor(db, vendorId)
  const rows = await db
    .select()
    .from(vendorMembers)
    .where(eq(vendorMembers.vendorId, vendorId))
    .orderBy(asc(vendorMembers.createdAt))
  const now = new Date()
  return rows.map((row) => toVendorMember(row, now))
}

export const inviteMember = async (
  vendorId: string,
  input: InviteMemberInput,
  actor: MemberActor,
  auditContext?: AuditContext,
) => {
  const email = normalizeEmail(input.email)
  return db.transaction(async (tx) => {
    const vendor = await findVendor(tx, vendorId)
    assertVendorReadyForInvites(vendor)
    const [duplicate] = await tx
      .select({ id: vendorMembers.id })
      .from(vendorMembers)
      .where(and(eq(vendorMembers.vendorId, vendorId), sql`lower(${vendorMembers.email}) = ${email}`))
      .limit(1)
    if (duplicate) {
      throw new AppError('CONFLICT', 'A member with this email already exists for this vendor')
    }

    const [created] = await tx
      .insert(vendorMembers)
      .values({ vendorId, name: input.name.trim(), email, portalRole: input.role, status: 'invited' })
      .returning()
    const now = new Date()
    const invite = await issueInvite(tx, {
      member: requireRow(created, 'Failed to invite member'),
      vendorName: vendor.businessName,
      now,
    })
    await writeMemberAudit(
      tx,
      actor,
      'vendor.member_invite',
      invite.member.id,
      { vendorId, email, name: invite.member.name, role: invite.member.portalRole },
      auditContext,
    )
    return { member: toVendorMember(invite.member, now), inviteUrl: invite.inviteUrl, emailSent: invite.emailSent }
  })
}

export const reinviteMember = async (
  vendorId: string,
  memberId: string,
  actor: MemberActor,
  auditContext?: AuditContext,
) =>
  db.transaction(async (tx) => {
    const vendor = await findVendor(tx, vendorId)
    assertVendorReadyForInvites(vendor)
    const member = findLockedMember(await lockVendorMembers(tx, vendorId), memberId)
    assertMemberInvitable(member.status)
    const now = new Date()
    const invite = await issueInvite(tx, { member, vendorName: vendor.businessName, now })
    await writeMemberAudit(tx, actor, 'vendor.member_reinvite', memberId, { vendorId }, auditContext)
    return { member: toVendorMember(invite.member, now), inviteUrl: invite.inviteUrl, emailSent: invite.emailSent }
  })

export interface VendorOwnerContact {
  vendorId: string
  vendorName: string
  email: string
  name: string
}

const reopenOwnerMembership = async (tx: DbTransaction, owner: VendorMemberRow): Promise<VendorMemberRow> => {
  if (owner.status !== 'disabled') return owner
  const [reopened] = await tx
    .update(vendorMembers)
    .set({ status: owner.userId ? 'active' : 'invited' })
    .where(eq(vendorMembers.id, owner.id))
    .returning()
  return requireRow(reopened, 'Failed to reopen the owner membership')
}

const findOrCreateOwner = async (
  tx: DbTransaction,
  members: readonly VendorMemberRow[],
  contact: VendorOwnerContact,
): Promise<VendorMemberRow> => {
  const email = normalizeEmail(contact.email)
  const existing = members.find((member) => normalizeEmail(member.email) === email)
  if (existing) return reopenOwnerMembership(tx, existing)
  const [created] = await tx
    .insert(vendorMembers)
    .values({ vendorId: contact.vendorId, name: contact.name.trim(), email, portalRole: 'vendor_admin', status: 'invited' })
    .returning()
  return requireRow(created, 'Failed to add the owner member')
}

export const inviteVendorOwner = async (
  tx: DbTransaction,
  contact: VendorOwnerContact,
  actor: MemberActor,
  auditContext?: AuditContext,
) => {
  const owner = await findOrCreateOwner(tx, await lockVendorMembers(tx, contact.vendorId), contact)
  const now = new Date()
  if (owner.status === 'active') {
    return { member: toVendorMember(owner, now), inviteUrl: null, emailSent: false }
  }
  const invite = await issueInvite(tx, { member: owner, vendorName: contact.vendorName, now })
  await writeMemberAudit(tx, actor, 'vendor.member_reinvite', owner.id, { vendorId: contact.vendorId }, auditContext)
  return { member: toVendorMember(invite.member, now), inviteUrl: invite.inviteUrl, emailSent: invite.emailSent }
}

const assertMemberChangeAllowed = (
  members: readonly VendorMemberRow[],
  change: MemberChange,
  actor: MemberActor,
) => {
  assertNotSelfRemoval(memberActorId(actor), change)
  assertKeepsActiveAdmin(
    members.map((member) => ({ id: member.id, role: member.portalRole, status: member.status })),
    change,
  )
}

export const updateMember = async (
  vendorId: string,
  memberId: string,
  input: UpdateMemberInput,
  actor: MemberActor,
  auditContext?: AuditContext,
) => {
  if (input.role === undefined && input.status === undefined) {
    throw new AppError('BAD_REQUEST', 'Nothing to update')
  }
  return db.transaction(async (tx) => {
    await findVendor(tx, vendorId)
    const members = await lockVendorMembers(tx, vendorId)
    const member = findLockedMember(members, memberId)
    const activatingWithoutAccount = input.status === 'active' && !member.userId
    if (activatingWithoutAccount && member.status === 'invited') {
      throw new AppError('CONFLICT', 'This member has not accepted the invite yet')
    }
    const nextStatus = activatingWithoutAccount ? 'invited' : input.status
    assertMemberChangeAllowed(members, { memberId, role: input.role, status: nextStatus }, actor)

    const disabling = nextStatus === 'disabled'
    const [updated] = await tx
      .update(vendorMembers)
      .set({
        ...(input.role !== undefined ? { portalRole: input.role } : {}),
        ...(nextStatus !== undefined ? { status: nextStatus } : {}),
        ...(disabling ? { inviteTokenHash: null, inviteExpiresAt: null } : {}),
      })
      .where(eq(vendorMembers.id, memberId))
      .returning()
    if (disabling && member.userId) {
      await revokeAudienceSessions(tx, member.userId, 'vendor')
    }
    await writeMemberAudit(
      tx,
      actor,
      'vendor.member_update',
      memberId,
      { vendorId, fromRole: member.portalRole, toRole: input.role, fromStatus: member.status, toStatus: nextStatus },
      auditContext,
    )
    return toVendorMember(requireRow(updated, 'Failed to update member'), new Date())
  })
}

export const removeMember = async (
  vendorId: string,
  memberId: string,
  actor: MemberActor,
  auditContext?: AuditContext,
) =>
  db.transaction(async (tx) => {
    await findVendor(tx, vendorId)
    const members = await lockVendorMembers(tx, vendorId)
    const member = findLockedMember(members, memberId)
    assertMemberChangeAllowed(members, { memberId, removed: true }, actor)
    await tx.delete(vendorMembers).where(eq(vendorMembers.id, memberId))
    if (member.userId) {
      await revokeAudienceSessions(tx, member.userId, 'vendor')
    }
    await writeMemberAudit(
      tx,
      actor,
      'vendor.member_remove',
      memberId,
      { vendorId, email: member.email, role: member.portalRole },
      auditContext,
    )
    return { deleted: true as const }
  })

const invitationQuery = (executor: typeof db | DbTransaction, tokenHash: string) =>
  executor
    .select({
      member: vendorMembers,
      vendorName: vendors.businessName,
      vendorStatus: vendors.status,
      portalAccess: vendors.portalAccess,
      vendorDeletedAt: vendors.deletedAt,
    })
    .from(vendorMembers)
    .innerJoin(vendors, eq(vendors.id, vendorMembers.vendorId))
    .where(eq(vendorMembers.inviteTokenHash, tokenHash))
    .limit(1)

type InvitationRow = Awaited<ReturnType<typeof invitationQuery>>[number]

const assertUsableInvitation = (row: InvitationRow | undefined, now: Date): InvitationRow => {
  const state = row ? resolveInvitationState(row.member, now) : 'invalid'
  if (!row || state === 'invalid') {
    throw new AppError('NOT_FOUND', 'This invite link is invalid or was already used')
  }
  if (state === 'expired') {
    throw new AppError('GONE', 'This invite has expired. Ask your administrator for a new link.')
  }
  return row
}

const findUserRecordByEmail = async (executor: typeof db | DbTransaction, email: string) => {
  const [user] = await executor.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1)
  return user ?? null
}

export const getInvitationPreview = async (token: string) => {
  const [row] = await invitationQuery(db, hashInviteToken(token))
  const invitation = assertUsableInvitation(row, new Date())
  const existingUser = await findUserRecordByEmail(db, invitation.member.email)
  return {
    vendorName: invitation.vendorName,
    memberName: invitation.member.name,
    email: invitation.member.email,
    role: invitation.member.portalRole,
    expiresAt: invitation.member.inviteExpiresAt?.toISOString() ?? null,
    requiresPassword: existingUser !== null,
    accessBlockedReason: vendorDenialFor(invitation),
  }
}

const vendorDenialFor = (invitation: InvitationRow): string | null =>
  vendorAccessDenialReason({
    vendorId: invitation.member.vendorId,
    memberId: invitation.member.id,
    role: invitation.member.portalRole,
    memberStatus: 'active',
    vendorStatus: invitation.vendorStatus,
    portalAccess: invitation.portalAccess,
    vendorDeleted: invitation.vendorDeletedAt !== null,
  })

const assertVendorOpenForMember = (invitation: InvitationRow) => {
  const denial = vendorDenialFor(invitation)
  if (denial) {
    throw new AppError('FORBIDDEN', denial)
  }
}

const resolveAcceptingUser = async (
  tx: DbTransaction,
  invitation: InvitationRow,
  input: AcceptInvitationInput,
  now: Date,
): Promise<string> => {
  const existingUser = await findUserRecordByEmail(tx, invitation.member.email)
  if (!existingUser) {
    const [created] = await tx
      .insert(users)
      .values({
        email: normalizeEmail(invitation.member.email),
        name: input.name?.trim() || invitation.member.name,
        passwordHash: await hashPassword(input.password),
        passwordChangedAt: now,
        emailVerifiedAt: now,
      })
      .returning({ id: users.id })
    return requireRow(created, 'Failed to create account').id
  }

  if (!(await verifyUserPassword(existingUser, input.password))) {
    throw new AppError('UNAUTHENTICATED', 'Incorrect email or password')
  }
  if (isBanned(existingUser, now)) {
    throw new AppError('FORBIDDEN', 'Account has been suspended')
  }
  const [otherMembership] = await tx
    .select({ id: vendorMembers.id })
    .from(vendorMembers)
    .where(
      and(
        eq(vendorMembers.userId, existingUser.id),
        eq(vendorMembers.status, 'active'),
        ne(vendorMembers.id, invitation.member.id),
      ),
    )
    .limit(1)
  if (otherMembership) {
    throw new AppError('CONFLICT', 'This account already belongs to another vendor')
  }
  return existingUser.id
}

export const acceptInvitation = async (
  input: AcceptInvitationInput,
  context: RequestContext,
): Promise<IssuedSession> => {
  const userId = await db.transaction(async (tx) => {
    const now = new Date()
    const [row] = await invitationQuery(tx, hashInviteToken(input.token)).for('update', { of: vendorMembers })
    const invitation = assertUsableInvitation(row, now)
    assertVendorOpenForMember(invitation)
    const acceptingUserId = await resolveAcceptingUser(tx, invitation, input, now)

    await tx
      .update(vendorMembers)
      .set({ userId: acceptingUserId, status: 'active', inviteTokenHash: null, inviteExpiresAt: null })
      .where(eq(vendorMembers.id, invitation.member.id))
    await auditLog(tx, {
      actorUserId: acceptingUserId,
      actorType: 'vendor_member',
      action: 'vendor.member_accept',
      entityType: 'vendor_member',
      entityId: invitation.member.id,
      changes: { vendorId: invitation.member.vendorId },
      ip: context.ip,
      userAgent: context.userAgent,
    })
    return acceptingUserId
  })
  return issueUserSession(userId, 'vendor', context)
}
