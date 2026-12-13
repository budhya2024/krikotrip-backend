import { and, asc, eq, isNull, or } from 'drizzle-orm'
import { db, type DbTransaction } from '@/db/client'
import { enquiries, enquiryNotes, type EnquiryNote, type InsertEnquiryNote } from '@/db/schema'
import { auditLog } from '@/modules/audit/audit.service'
import { notifyVendor } from '@/modules/notifications/vendor-notifications.service'
import { AppError } from '@/shared/errors'
import { requireRow } from '@/shared/rows'
import type { AuditContext } from './enquiries.service'

export interface NoteAuthor {
  userId: string
  name: string
}

export interface AddOperationsNoteInput {
  body: string
  visibleToVendor: boolean
}

export const toAdminEnquiryNote = (row: EnquiryNote) => ({
  id: row.id,
  authorName: row.authorName,
  role: row.authorRole,
  body: row.body,
  visibleToVendor: row.visibleToVendor,
  vendorId: row.vendorId,
  createdAt: row.createdAt.toISOString(),
})

export const toVendorLeadNote = (row: EnquiryNote) => ({
  id: row.id,
  authorName: row.authorName,
  role: row.authorRole,
  body: row.body,
  createdAt: row.createdAt.toISOString(),
})

export const insertEnquiryNote = async (executor: typeof db | DbTransaction, values: InsertEnquiryNote) => {
  const [created] = await executor
    .insert(enquiryNotes)
    .values({ ...values, body: values.body.trim() })
    .returning()
  return requireRow(created, 'Failed to save the note')
}

const findLiveEnquiry = async (executor: typeof db | DbTransaction, enquiryId: string) => {
  const [enquiry] = await executor
    .select({
      id: enquiries.id,
      reference: enquiries.reference,
      assignedVendorId: enquiries.assignedVendorId,
      vendorLeadStatus: enquiries.vendorLeadStatus,
    })
    .from(enquiries)
    .where(and(eq(enquiries.id, enquiryId), isNull(enquiries.deletedAt)))
    .limit(1)
  if (!enquiry) {
    throw new AppError('NOT_FOUND', 'Enquiry not found')
  }
  return enquiry
}

export const listAdminEnquiryNotes = async (enquiryId: string) => {
  await findLiveEnquiry(db, enquiryId)
  const rows = await db
    .select()
    .from(enquiryNotes)
    .where(eq(enquiryNotes.enquiryId, enquiryId))
    .orderBy(asc(enquiryNotes.createdAt))
  return rows.map(toAdminEnquiryNote)
}

export const addOperationsNote = async (
  enquiryId: string,
  input: AddOperationsNoteInput,
  author: NoteAuthor,
  auditContext?: AuditContext,
) =>
  db.transaction(async (tx) => {
    const enquiry = await findLiveEnquiry(tx, enquiryId)
    const note = await insertEnquiryNote(tx, {
      enquiryId,
      authorUserId: author.userId,
      authorRole: 'operations',
      authorName: author.name,
      vendorId: null,
      body: input.body,
      visibleToVendor: input.visibleToVendor,
    })
    if (input.visibleToVendor && enquiry.assignedVendorId && enquiry.vendorLeadStatus !== 'unassigned') {
      await notifyVendor(tx, {
        vendorId: enquiry.assignedVendorId,
        category: 'lead',
        title: 'New note from operations',
        message: `KrikoTrip operations added a note to ${enquiry.reference}.`,
        entityType: 'enquiry',
        entityId: enquiry.id,
      })
    }
    await auditLog(tx, {
      actorUserId: author.userId,
      actorType: 'super_admin',
      action: 'enquiry.note_add',
      entityType: 'enquiry',
      entityId: enquiryId,
      changes: { noteId: note.id, visibleToVendor: note.visibleToVendor },
      ip: auditContext?.ip ?? null,
      userAgent: auditContext?.userAgent ?? null,
      requestId: auditContext?.requestId ?? null,
    })
    return toAdminEnquiryNote(note)
  })

export const listVendorVisibleNotes = async (enquiryId: string, vendorId: string) => {
  const rows = await db
    .select()
    .from(enquiryNotes)
    .where(
      and(
        eq(enquiryNotes.enquiryId, enquiryId),
        eq(enquiryNotes.visibleToVendor, true),
        or(eq(enquiryNotes.authorRole, 'operations'), eq(enquiryNotes.vendorId, vendorId)),
      ),
    )
    .orderBy(asc(enquiryNotes.createdAt))
  return rows.map(toVendorLeadNote)
}
