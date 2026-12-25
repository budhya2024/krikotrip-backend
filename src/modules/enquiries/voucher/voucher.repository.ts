import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { destinations, enquiries, systemSettings, tourPackages } from '@/db/schema'
import { customerOwnedBooking } from '../enquiries.repository'
import type { VoucherAgencyContact } from './voucher.types'

export const findCustomerVoucherBooking = async (reference: string, customerUserId: string) => {
  const [row] = await db
    .select({
      enquiry: enquiries,
      packageTitle: tourPackages.title,
      packageDays: tourPackages.days,
      packageNights: tourPackages.nights,
      destinationName: destinations.name,
    })
    .from(enquiries)
    .leftJoin(tourPackages, eq(tourPackages.id, enquiries.packageId))
    .leftJoin(destinations, eq(destinations.id, enquiries.destinationId))
    .where(customerOwnedBooking(reference, customerUserId))
    .limit(1)
  return row ?? null
}

export type CustomerVoucherBookingRow = NonNullable<Awaited<ReturnType<typeof findCustomerVoucherBooking>>>

export const findAgencyContact = async (): Promise<VoucherAgencyContact | null> => {
  const [row] = await db
    .select({
      agencyName: systemSettings.agencyName,
      supportPhone: systemSettings.supportPhone,
      whatsappNumber: systemSettings.whatsappNumber,
      contactEmail: systemSettings.contactEmail,
      address: systemSettings.address,
    })
    .from(systemSettings)
    .where(eq(systemSettings.id, 1))
    .limit(1)
  return row ?? null
}
