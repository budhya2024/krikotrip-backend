import { getCustomerPayments } from '@/modules/payments/payments.service'
import { AppError } from '@/shared/errors'
import { linkGuestEnquiries } from '../enquiries.service'
import { renderVoucherPdf } from './voucher.pdf'
import { assertVoucherAvailable, buildVoucherDocument, voucherFileName } from './voucher.policy'
import {
  findAgencyContact,
  findCustomerVoucherBooking,
  type CustomerVoucherBookingRow,
} from './voucher.repository'
import type { VoucherBooking, VoucherFile } from './voucher.types'

const toVoucherBooking = ({
  enquiry,
  packageTitle,
  packageDays,
  packageNights,
  destinationName,
}: CustomerVoucherBookingRow): VoucherBooking => ({
  reference: enquiry.reference,
  status: enquiry.status,
  customerName: enquiry.customerName,
  customerEmail: enquiry.customerEmail,
  phoneCountryCode: enquiry.phoneCountryCode,
  phone: enquiry.phone,
  packageTitle: enquiry.packageTitleSnapshot ?? packageTitle,
  destinationName,
  travelDate: enquiry.travelDate,
  packageDays,
  packageNights,
  travellers: enquiry.travellers,
  adults: enquiry.adults,
  children: enquiry.children,
  infants: enquiry.infants,
  seniors: enquiry.seniors,
  hotelCategory: enquiry.hotelCategory,
  mealPlan: enquiry.mealPlan,
  pickupPoint: enquiry.pickupPoint,
})

export const getCustomerBookingVoucher = async (
  reference: string,
  customerUserId: string,
  verifiedEmail: string | null,
): Promise<VoucherFile> => {
  await linkGuestEnquiries(customerUserId, verifiedEmail)

  const row = await findCustomerVoucherBooking(reference, customerUserId)
  if (!row) {
    throw new AppError('NOT_FOUND', 'Booking not found')
  }
  assertVoucherAvailable(row.enquiry.status)

  const [payments, agency] = await Promise.all([getCustomerPayments(row.enquiry.id), findAgencyContact()])
  const issuedAt = new Date()
  const document = buildVoucherDocument({ booking: toVoucherBooking(row), payments, agency, issuedAt })

  return {
    fileName: voucherFileName(row.enquiry.reference),
    content: await renderVoucherPdf(document, issuedAt),
  }
}
