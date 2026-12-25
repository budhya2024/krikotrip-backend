import type { EnquiryStatus } from '@/db/schema'

export interface VoucherBooking {
  reference: string
  status: EnquiryStatus
  customerName: string
  customerEmail: string | null
  phoneCountryCode: string
  phone: string
  packageTitle: string | null
  destinationName: string | null
  travelDate: string | null
  packageDays: number | null
  packageNights: number | null
  travellers: number
  adults: number | null
  children: number | null
  infants: number | null
  seniors: number | null
  hotelCategory: string | null
  mealPlan: string | null
  pickupPoint: string | null
}

export interface VoucherPayments {
  finalPricePaise: number | null
  receivedPaise: number
  balancePaise: number | null
}

export interface VoucherAgencyContact {
  agencyName: string
  supportPhone: string
  whatsappNumber: string | null
  contactEmail: string
  address: string | null
}

export interface VoucherSource {
  booking: VoucherBooking
  payments: VoucherPayments
  agency: VoucherAgencyContact | null
  issuedAt: Date
}

export interface VoucherField {
  label: string
  value: string
}

export interface VoucherSection {
  title: string
  fields: VoucherField[]
}

export interface VoucherDocument {
  brandName: string
  title: string
  reference: string
  issuedOn: string
  statusLabel: string
  sections: VoucherSection[]
  footerNote: string
}

export interface VoucherFile {
  fileName: string
  content: Uint8Array
}
