import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib'
import { toEncodableText, wrapText } from './voucher.layout'
import type { VoucherDocument, VoucherField, VoucherSection } from './voucher.types'

const pageSize: [number, number] = [595.28, 841.89]
const [pageWidth, pageHeight] = pageSize
const margin = 48
const contentWidth = pageWidth - margin * 2
const headerHeight = 112
const accentHeight = 4
const contentTop = pageHeight - headerHeight - accentHeight - 32
const continuationTop = pageHeight - margin
const footerBandBottom = 36
const footerBandHeight = 34
const contentBottom = footerBandBottom + footerBandHeight + 18
const labelColumnWidth = 120
const valueWidth = contentWidth - labelColumnWidth
const bodySize = 10
const lineHeight = 13
const fieldGap = 4
const sectionTitleHeight = 24
const sectionGap = 18
const maxValueLines = 3

const fromHex = (hex: number): RGB => rgb(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)

const colors = {
  brand: fromHex(0x1877f2),
  navy: fromHex(0x00285c),
  ink: fromHex(0x1b2433),
  muted: fromHex(0x5b6b82),
  rule: fromHex(0xdde4ee),
  tint: fromHex(0xeef4ff),
  onDark: fromHex(0xffffff),
  onDarkMuted: fromHex(0xbfd4f5),
}

interface VoucherFonts {
  regular: PDFFont
  bold: PDFFont
}

interface Cursor {
  page: PDFPage
  y: number
}

interface TextStyle {
  font: PDFFont
  size: number
  color: RGB
}

const drawRightAligned = (page: PDFPage, text: string, y: number, style: TextStyle) => {
  page.drawText(text, { ...style, x: pageWidth - margin - style.font.widthOfTextAtSize(text, style.size), y })
}

const drawStatusPill = (page: PDFPage, label: string, fonts: VoucherFonts) => {
  const size = 9
  const paddingX = 10
  const width = fonts.bold.widthOfTextAtSize(label, size) + paddingX * 2
  const x = pageWidth - margin - width
  const y = pageHeight - 100
  page.drawRectangle({ x, y, width, height: 17, color: colors.brand })
  page.drawText(label, { x: x + paddingX, y: y + 5, size, font: fonts.bold, color: colors.onDark })
}

const drawHeader = (page: PDFPage, document: VoucherDocument, fonts: VoucherFonts) => {
  page.drawRectangle({ x: 0, y: pageHeight - headerHeight, width: pageWidth, height: headerHeight, color: colors.navy })
  page.drawRectangle({
    x: 0,
    y: pageHeight - headerHeight - accentHeight,
    width: pageWidth,
    height: accentHeight,
    color: colors.brand,
  })
  page.drawText(document.brandName, { x: margin, y: pageHeight - 56, size: 26, font: fonts.bold, color: colors.onDark })
  page.drawText(document.title.toUpperCase(), {
    x: margin,
    y: pageHeight - 80,
    size: 11,
    font: fonts.regular,
    color: colors.onDarkMuted,
  })
  drawRightAligned(page, 'BOOKING REFERENCE', pageHeight - 38, { font: fonts.regular, size: 8, color: colors.onDarkMuted })
  drawRightAligned(page, document.reference, pageHeight - 56, { font: fonts.bold, size: 15, color: colors.onDark })
  drawRightAligned(page, `Issued ${document.issuedOn}`, pageHeight - 72, {
    font: fonts.regular,
    size: 9,
    color: colors.onDarkMuted,
  })
  drawStatusPill(page, document.statusLabel, fonts)
}

const drawFooter = (page: PDFPage, note: string, fonts: VoucherFonts) => {
  page.drawRectangle({ x: margin, y: footerBandBottom, width: contentWidth, height: footerBandHeight, color: colors.tint })
  const size = 10
  const width = fonts.bold.widthOfTextAtSize(note, size)
  page.drawText(note, {
    x: margin + (contentWidth - width) / 2,
    y: footerBandBottom + (footerBandHeight - size) / 2 + 2,
    size,
    font: fonts.bold,
    color: colors.navy,
  })
}

const reserveSpace = (pdf: PDFDocument, cursor: Cursor, height: number, footerNote: string, fonts: VoucherFonts) => {
  if (cursor.y - height >= contentBottom) return
  cursor.page = pdf.addPage(pageSize)
  drawFooter(cursor.page, footerNote, fonts)
  cursor.y = continuationTop
}

const drawSectionTitle = (cursor: Cursor, title: string, fonts: VoucherFonts) => {
  cursor.page.drawText(title.toUpperCase(), { x: margin, y: cursor.y, size: bodySize, font: fonts.bold, color: colors.brand })
  cursor.page.drawLine({
    start: { x: margin, y: cursor.y - 7 },
    end: { x: pageWidth - margin, y: cursor.y - 7 },
    thickness: 0.75,
    color: colors.rule,
  })
  cursor.y -= sectionTitleHeight
}

const drawField = (cursor: Cursor, field: VoucherField, lines: string[], fonts: VoucherFonts) => {
  cursor.page.drawText(field.label, { x: margin, y: cursor.y, size: bodySize, font: fonts.regular, color: colors.muted })
  lines.forEach((line, index) => {
    cursor.page.drawText(line, {
      x: margin + labelColumnWidth,
      y: cursor.y - index * lineHeight,
      size: bodySize,
      font: fonts.bold,
      color: colors.ink,
    })
  })
  cursor.y -= lines.length * lineHeight + fieldGap
}

const drawSection = (
  pdf: PDFDocument,
  cursor: Cursor,
  section: VoucherSection,
  footerNote: string,
  fonts: VoucherFonts,
) => {
  const measureValue = (text: string) => fonts.bold.widthOfTextAtSize(text, bodySize)
  const wrappedFields = section.fields.map((field) => ({
    field,
    lines: wrapText(field.value, valueWidth, maxValueLines, measureValue),
  }))
  const firstFieldHeight = (wrappedFields[0]?.lines.length ?? 1) * lineHeight
  reserveSpace(pdf, cursor, sectionTitleHeight + firstFieldHeight, footerNote, fonts)
  drawSectionTitle(cursor, section.title, fonts)
  for (const { field, lines } of wrappedFields) {
    reserveSpace(pdf, cursor, lines.length * lineHeight, footerNote, fonts)
    drawField(cursor, field, lines, fonts)
  }
  cursor.y -= sectionGap - fieldGap
}

const encodableDocument = (document: VoucherDocument, supportedCodePoints: ReadonlySet<number>): VoucherDocument => {
  const encode = (text: string) => toEncodableText(text, supportedCodePoints)
  return {
    brandName: encode(document.brandName),
    title: encode(document.title),
    reference: encode(document.reference),
    issuedOn: encode(document.issuedOn),
    statusLabel: encode(document.statusLabel),
    footerNote: encode(document.footerNote),
    sections: document.sections.map((section) => ({
      title: encode(section.title),
      fields: section.fields.map((field) => ({ label: encode(field.label), value: encode(field.value) })),
    })),
  }
}

export const renderVoucherPdf = async (source: VoucherDocument, issuedAt: Date): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create()
  const fonts: VoucherFonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  }
  const document = encodableDocument(source, new Set(fonts.regular.getCharacterSet()))

  pdf.setTitle(`${source.brandName} ${source.title} ${source.reference}`)
  pdf.setAuthor(source.brandName)
  pdf.setCreator(source.brandName)
  pdf.setProducer(source.brandName)
  pdf.setCreationDate(issuedAt)
  pdf.setModificationDate(issuedAt)

  const cursor: Cursor = { page: pdf.addPage(pageSize), y: contentTop }
  drawHeader(cursor.page, document, fonts)
  drawFooter(cursor.page, document.footerNote, fonts)
  for (const section of document.sections) {
    drawSection(pdf, cursor, section, document.footerNote, fonts)
  }

  return pdf.save()
}
