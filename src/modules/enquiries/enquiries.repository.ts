import { and, eq, isNull } from 'drizzle-orm'
import { enquiries } from '@/db/schema'

export const customerOwnedBooking = (reference: string, customerUserId: string) =>
  and(
    eq(enquiries.reference, reference),
    eq(enquiries.customerUserId, customerUserId),
    isNull(enquiries.deletedAt),
  )
