import { describe, expect, it } from 'bun:test'
import { PDFDocument } from 'pdf-lib'
import { renderVoucherPdf } from './voucher.pdf'
import type { VoucherDocument } from './voucher.types'

const issuedAt = new Date('2026-12-25T06:00:00.000Z')

const voucher: VoucherDocument = {
  brandName: 'KrikoTrips',
  title: 'Booking Voucher',
  reference: 'KT-2026-000123',
  issuedOn: '25 Dec 2026',
  statusLabel: 'Confirmed',
  footerNote: 'Please carry this voucher (printed or on your phone) during your trip.',
  sections: [
    {
      title: 'Traveller',
      fields: [
        { label: 'Name', value: 'অনন্যা Sen' },
        { label: 'Email', value: 'ananya@example.com' },
      ],
    },
    {
      title: 'Trip',
      fields: [
        { label: 'Package', value: 'Śrīnagar Houseboat & Gulmarg Gondola Escape with Pahalgam Valley Day Trip' },
        { label: 'Travellers', value: '2 Adults, 1 Child' },
      ],
    },
  ],
}

const pageCountOf = async (content: Uint8Array) => (await PDFDocument.load(content)).getPageCount()

describe('voucher pdf renderer', () => {
  it('renders a single A4 page even with characters the standard font cannot draw', async () => {
    const content = await renderVoucherPdf(voucher, issuedAt)

    expect(new TextDecoder().decode(content.slice(0, 5))).toBe('%PDF-')
    const loaded = await PDFDocument.load(content)
    expect(loaded.getPageCount()).toBe(1)
    expect(loaded.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 })
    expect(loaded.getTitle()).toBe('KrikoTrips Booking Voucher KT-2026-000123')
  })

  it('continues on another page instead of drawing over the footer', async () => {
    const crowded: VoucherDocument = {
      ...voucher,
      sections: Array.from({ length: 12 }, (_, index) => ({
        title: `Section ${index + 1}`,
        fields: Array.from({ length: 5 }, (_, fieldIndex) => ({
          label: `Field ${fieldIndex + 1}`,
          value: 'A long value that wraps across more than one line of the voucher value column to use space',
        })),
      })),
    }

    expect(await pageCountOf(await renderVoucherPdf(crowded, issuedAt))).toBeGreaterThan(1)
  })
})
