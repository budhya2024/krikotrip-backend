import { and, eq, isNull } from 'drizzle-orm'
import type { DbTransaction } from '@/db/client'
import { enquiries, type Enquiry } from '@/db/schema'
import { AppError } from '@/shared/errors'

export const customerOwnedBooking = (reference: string, customerUserId: string) =>
  and(
    eq(enquiries.reference, reference),
    eq(enquiries.customerUserId, customerUserId),
    isNull(enquiries.deletedAt),
  )

export const lockEnquiryForUpdate = async (
  tx: DbTransaction,
  id: string,
  notFoundMessage = 'Enquiry not found',
): Promise<Enquiry> => {
  const [existing] = await tx
    .select()
    .from(enquiries)
    .where(and(eq(enquiries.id, id), isNull(enquiries.deletedAt)))
    .limit(1)
    .for('update')

  if (!existing) {
    throw new AppError('NOT_FOUND', notFoundMessage)
  }
  return existing
}
