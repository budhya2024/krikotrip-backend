import { describe, expect, it } from 'bun:test'
import { AppError } from '@/shared/errors'
import {
  assertVoucherAvailable,
  buildVoucherDocument,
  describeDuration,
  describeTravellers,
  formatIssueDate,
  formatTravelDate,
  isVoucherStatus,
  voucherFileName,
} from './voucher.policy'
import type { VoucherBooking, VoucherSection, VoucherSource } from './voucher.types'

const booking: VoucherBooking = {
  reference: 'KT-2026-000123',
  status: 'confirmed',
  customerName: 'Ananya Sen',
  customerEmail: 'ananya@example.com',
  phoneCountryCode: '+91',
  phone: '9876543210',
  packageTitle: 'Kashmir Valley Escape',
  destinationName: 'Kashmir',
  travelDate: '2027-01-15',
  packageDays: 5,
  packageNights: 4,
  travellers: 3,
  adults: 2,
  children: 1,
  infants: null,
  seniors: null,
  hotelCategory: '4 Star Deluxe',
  mealPlan: 'MAP (Breakfast + Dinner)',
  pickupPoint: 'Srinagar Airport',
}

const source: VoucherSource = {
  booking,
  payments: { finalPricePaise: 3_700_000, receivedPaise: 1_000_000, balancePaise: 2_700_000 },
  agency: {
    agencyName: 'KrikoTrip Holidays',
    supportPhone: '+91 8250338715',
    whatsappNumber: '+91 8250338715',
    contactEmail: 'info@krikotrips.com',
    address: 'Sonarpur, Kolkata - 700103',
  },
  issuedAt: new Date('2026-12-24T20:00:00.000Z'),
}

const sectionNamed = (sections: VoucherSection[], title: string) => sections.find((section) => section.title === title)

const valuesOf = (section: VoucherSection | undefined) =>
  Object.fromEntries((section?.fields ?? []).map((field) => [field.label, field.value]))

describe('booking voucher policy', () => {
  it('offers a voucher only for confirmed and completed bookings', () => {
    expect(isVoucherStatus('confirmed')).toBe(true)
    expect(isVoucherStatus('completed')).toBe(true)
    for (const status of ['new', 'pending', 'in_progress', 'cancelled'] as const) {
      expect(isVoucherStatus(status)).toBe(false)
      expect(() => assertVoucherAvailable(status)).toThrow(AppError)
    }
    expect(() => assertVoucherAvailable('pending')).toThrow('A voucher is available once your booking is confirmed')
    expect(assertVoucherAvailable('completed')).toBe('completed')
  })

  it('reports a conflict for bookings that are not confirmed yet', () => {
    try {
      assertVoucherAvailable('new')
      throw new Error('expected a conflict')
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect(error instanceof AppError ? error.status : 0).toBe(409)
    }
  })

  it('names the file after the booking reference with only safe characters', () => {
    expect(voucherFileName('KT-2026-000123')).toBe('krikotrip-voucher-KT-2026-000123.pdf')
    expect(voucherFileName('KT-2026"\r\n-1')).toBe('krikotrip-voucher-KT-2026-1.pdf')
  })

  it('formats travel and issue dates for the voucher', () => {
    expect(formatTravelDate('2027-01-15')).toBe('15 Jan 2027')
    expect(formatTravelDate('Mid January')).toBe('Mid January')
    expect(formatIssueDate(new Date('2026-12-24T20:00:00.000Z'))).toBe('25 Dec 2026')
  })

  it('describes travellers with the adult and child split when it is known', () => {
    expect(describeTravellers({ travellers: 3, adults: 2, children: 1 })).toBe('2 Adults, 1 Child')
    expect(describeTravellers({ travellers: 2, adults: 2, children: 0 })).toBe('2 Adults')
    expect(describeTravellers({ travellers: 1, adults: 1, children: 0 })).toBe('1 Adult')
    expect(describeTravellers({ travellers: 4, adults: 2, children: 2 })).toBe('2 Adults, 2 Children')
    expect(describeTravellers({ travellers: 5, adults: 2, children: 1, infants: 1, seniors: 1 })).toBe(
      '2 Adults, 1 Child, 1 Infant, 1 Senior',
    )
    expect(describeTravellers({ travellers: 3, adults: 2, children: null })).toBe('3 Guests')
    expect(describeTravellers({ travellers: 1, adults: null, children: null })).toBe('1 Guest')
  })

  it('describes the duration from package days and nights', () => {
    expect(describeDuration(5, 4)).toBe('5 Days / 4 Nights')
    expect(describeDuration(1, 0)).toBe('1 Day')
    expect(describeDuration(2, 1)).toBe('2 Days / 1 Night')
    expect(describeDuration(null, null)).toBeNull()
  })

  it('builds every voucher section from the booking, payments and agency contact', () => {
    const document = buildVoucherDocument(source)

    expect(document.brandName).toBe('KrikoTrips')
    expect(document.title).toBe('Booking Voucher')
    expect(document.reference).toBe('KT-2026-000123')
    expect(document.issuedOn).toBe('25 Dec 2026')
    expect(document.statusLabel).toBe('Confirmed')
    expect(document.footerNote).toBe('Please carry this voucher (printed or on your phone) during your trip.')
    expect(document.sections.map((section) => section.title)).toEqual([
      'Traveller',
      'Trip',
      'Stay & Logistics',
      'Payment Summary',
      'Contact Us',
    ])
    expect(valuesOf(sectionNamed(document.sections, 'Traveller'))).toEqual({
      Name: 'Ananya Sen',
      Email: 'ananya@example.com',
      Phone: '+91 9876543210',
    })
    expect(valuesOf(sectionNamed(document.sections, 'Trip'))).toEqual({
      Package: 'Kashmir Valley Escape',
      Destination: 'Kashmir',
      'Travel Date': '15 Jan 2027',
      Duration: '5 Days / 4 Nights',
      Travellers: '2 Adults, 1 Child',
    })
    expect(valuesOf(sectionNamed(document.sections, 'Stay & Logistics'))).toEqual({
      Hotel: '4 Star Deluxe',
      'Meal Plan': 'MAP (Breakfast + Dinner)',
      'Pickup Point': 'Srinagar Airport',
    })
    expect(valuesOf(sectionNamed(document.sections, 'Payment Summary'))).toEqual({
      'Total Price': 'INR 37,000',
      'Amount Paid': 'INR 10,000',
      'Balance Due': 'INR 27,000',
    })
    expect(valuesOf(sectionNamed(document.sections, 'Contact Us'))).toEqual({
      Agency: 'KrikoTrip Holidays',
      Phone: '+91 8250338715',
      WhatsApp: '+91 8250338715',
      Email: 'info@krikotrips.com',
      Address: 'Sonarpur, Kolkata - 700103',
    })
  })

  it('leaves out values that do not exist instead of using placeholders', () => {
    const document = buildVoucherDocument({
      ...source,
      booking: {
        ...booking,
        status: 'completed',
        customerEmail: null,
        destinationName: null,
        travelDate: null,
        packageDays: null,
        packageNights: null,
        adults: null,
        children: null,
        hotelCategory: null,
        mealPlan: '  ',
        pickupPoint: null,
      },
      payments: { finalPricePaise: null, receivedPaise: 0, balancePaise: null },
      agency: null,
    })

    expect(document.statusLabel).toBe('Completed')
    expect(document.sections.map((section) => section.title)).toEqual(['Traveller', 'Trip', 'Payment Summary'])
    expect(valuesOf(sectionNamed(document.sections, 'Traveller'))).toEqual({ Name: 'Ananya Sen', Phone: '+91 9876543210' })
    expect(valuesOf(sectionNamed(document.sections, 'Trip'))).toEqual({
      Package: 'Kashmir Valley Escape',
      Travellers: '3 Guests',
    })
    expect(valuesOf(sectionNamed(document.sections, 'Payment Summary'))).toEqual({ 'Amount Paid': 'INR 0' })
  })

  it('never shows a negative balance when a booking is overpaid', () => {
    const document = buildVoucherDocument({
      ...source,
      payments: { finalPricePaise: 1_000_000, receivedPaise: 1_050_050, balancePaise: -50_050 },
    })
    expect(valuesOf(sectionNamed(document.sections, 'Payment Summary'))).toEqual({
      'Total Price': 'INR 10,000',
      'Amount Paid': 'INR 10,500.50',
      'Balance Due': 'INR 0',
    })
  })

  it('refuses to build a voucher for a booking that is not confirmed', () => {
    expect(() => buildVoucherDocument({ ...source, booking: { ...booking, status: 'cancelled' } })).toThrow(AppError)
  })
})
