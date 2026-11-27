import { and, asc, eq, ilike, isNull, or } from 'drizzle-orm'
import { db } from '@/db/client'
import { faqs } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { contentChanged } from '@/modules/content/content-change.service'
import { AppError } from '@/shared/errors'
import type {
  AdminFaq,
  CreateFaqInput,
  FaqCategory,
  FaqScope,
  PublicFaq,
  ReorderFaqsInput,
  UpdateFaqInput,
} from './faqs.schemas'

export interface FaqAuditContext {
  actorUserId?: string | null
  ip?: string | null
  userAgent?: string | null
  requestId?: string | null
}

export const listPublicFaqs = async (
  scope: FaqScope = 'general',
  category?: FaqCategory,
): Promise<PublicFaq[]> => {
  const conditions = [
    eq(faqs.isActive, true),
    isNull(faqs.deletedAt),
    eq(faqs.scope, scope),
  ]

  if (category) {
    conditions.push(eq(faqs.category, category))
  }

  const rows = await db
    .select({
      id: faqs.id,
      scope: faqs.scope,
      category: faqs.category,
      question: faqs.question,
      answer: faqs.answer,
      displayOrder: faqs.displayOrder,
    })
    .from(faqs)
    .where(and(...conditions))
    .orderBy(asc(faqs.displayOrder), asc(faqs.createdAt))

  return rows
}

export const listAdminFaqs = async (
  search?: string,
  scope?: FaqScope,
  category?: FaqCategory,
  isActive?: boolean,
): Promise<AdminFaq[]> => {
  const conditions = [isNull(faqs.deletedAt)]

  if (search && search.trim().length > 0) {
    const term = `%${search.trim()}%`
    const searchFilter = or(ilike(faqs.question, term), ilike(faqs.answer, term))
    if (searchFilter) {
      conditions.push(searchFilter)
    }
  }

  if (scope) {
    conditions.push(eq(faqs.scope, scope))
  }

  if (category) {
    conditions.push(eq(faqs.category, category))
  }

  if (isActive !== undefined) {
    conditions.push(eq(faqs.isActive, isActive))
  }

  const rows = await db
    .select({
      id: faqs.id,
      scope: faqs.scope,
      category: faqs.category,
      question: faqs.question,
      answer: faqs.answer,
      displayOrder: faqs.displayOrder,
      isActive: faqs.isActive,
      createdAt: faqs.createdAt,
      updatedAt: faqs.updatedAt,
    })
    .from(faqs)
    .where(and(...conditions))
    .orderBy(asc(faqs.displayOrder), asc(faqs.createdAt))

  return rows.map((row) => ({
    id: row.id,
    scope: row.scope,
    category: row.category,
    question: row.question,
    answer: row.answer,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export const getFaqById = async (id: string): Promise<AdminFaq> => {
  const [row] = await db
    .select({
      id: faqs.id,
      scope: faqs.scope,
      category: faqs.category,
      question: faqs.question,
      answer: faqs.answer,
      displayOrder: faqs.displayOrder,
      isActive: faqs.isActive,
      createdAt: faqs.createdAt,
      updatedAt: faqs.updatedAt,
    })
    .from(faqs)
    .where(and(eq(faqs.id, id), isNull(faqs.deletedAt)))
    .limit(1)

  if (!row) {
    throw new AppError('NOT_FOUND', 'FAQ not found')
  }

  return {
    id: row.id,
    scope: row.scope,
    category: row.category,
    question: row.question,
    answer: row.answer,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export const createFaq = async (
  input: CreateFaqInput,
  auditContext: FaqAuditContext,
): Promise<AdminFaq> => {
  const result = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(faqs)
      .values({
        scope: input.scope,
        category: input.category,
        question: input.question,
        answer: input.answer,
        displayOrder: input.displayOrder ?? 0,
        isActive: input.isActive ?? true,
      })
      .returning()

    if (!inserted) {
      throw new AppError('INTERNAL', 'Failed to create FAQ')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'faq.create',
      entityType: 'faq',
      entityId: inserted.id,
      changes: { after: inserted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })

    return inserted
  })

  await contentChanged(['faqs'])
  return getFaqById(result.id)
}

export const updateFaq = async (
  id: string,
  input: UpdateFaqInput,
  auditContext: FaqAuditContext,
): Promise<AdminFaq> => {
  const existing = await getFaqById(id)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(faqs)
      .set({
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.question !== undefined ? { question: input.question } : {}),
        ...(input.answer !== undefined ? { answer: input.answer } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(faqs.id, id), isNull(faqs.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'FAQ not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'faq.update',
      entityType: 'faq',
      entityId: id,
      changes: { before: existing, after: updated },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['faqs'])
  return getFaqById(id)
}

export const toggleFaqActive = async (
  id: string,
  isActive: boolean,
  auditContext: FaqAuditContext,
): Promise<AdminFaq> => {
  const existing = await getFaqById(id)

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(faqs)
      .set({
        isActive,
        updatedAt: new Date(),
      })
      .where(and(eq(faqs.id, id), isNull(faqs.deletedAt)))
      .returning()

    if (!updated) {
      throw new AppError('NOT_FOUND', 'FAQ not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'faq.toggle_active',
      entityType: 'faq',
      entityId: id,
      changes: { before: { isActive: existing.isActive }, after: { isActive } },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['faqs'])
  return getFaqById(id)
}

export const reorderFaqs = async (
  input: ReorderFaqsInput,
  auditContext: FaqAuditContext,
): Promise<AdminFaq[]> => {
  await db.transaction(async (tx) => {
    for (let index = 0; index < input.ids.length; index += 1) {
      const faqId = input.ids[index]
      if (!faqId) {
        continue
      }
      await tx
        .update(faqs)
        .set({
          displayOrder: index + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(faqs.id, faqId), isNull(faqs.deletedAt)))
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'faq.reorder',
      entityType: 'faq',
      entityId: input.ids[0] ?? '',
      changes: { order: input.ids },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['faqs'])
  return listAdminFaqs()
}

export const deleteFaq = async (
  id: string,
  auditContext: FaqAuditContext,
): Promise<void> => {
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .update(faqs)
      .set({
        deletedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(faqs.id, id), isNull(faqs.deletedAt)))
      .returning()

    if (!deleted) {
      throw new AppError('NOT_FOUND', 'FAQ not found')
    }

    await auditLog(tx, {
      actorType: 'super_admin',
      actorUserId: auditContext.actorUserId ?? null,
      action: 'faq.delete',
      entityType: 'faq',
      entityId: id,
      changes: { before: deleted },
      ip: auditContext.ip ?? null,
      userAgent: auditContext.userAgent ?? null,
      requestId: auditContext.requestId ?? null,
    })
  })

  await contentChanged(['faqs'])
}
