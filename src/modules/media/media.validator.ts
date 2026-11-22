import { AppError } from '@/shared/errors'

export type AllowedImageFormat = 'jpeg' | 'png' | 'webp' | 'gif'

export const detectImageFormat = (buffer: Buffer): AllowedImageFormat | null => {
  if (buffer.length < 12) {
    return null
  }

  const isSvg = (buf: Buffer): boolean => {
    const head = buf.subarray(0, Math.min(buf.length, 1024)).toString('utf-8').toLowerCase()
    return head.includes('<svg') || head.includes('<?xml') || head.includes('xmlns="http://www.w3.org/2000/svg"')
  }

  if (isSvg(buffer)) {
    return null
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg'
  }

  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png'
  }

  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'webp'
  }

  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'gif'
  }

  return null
}

export const validateImageBuffer = (
  buffer: Buffer,
  originalFilename?: string,
): AllowedImageFormat => {
  const head = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('utf-8').toLowerCase()
  if (head.includes('<svg') || head.includes('<?xml') || head.includes('xmlns="http://www.w3.org/2000/svg"')) {
    throw new AppError('BAD_REQUEST', 'SVG images are not allowed')
  }

  const detected = detectImageFormat(buffer)
  if (!detected) {
    throw new AppError('BAD_REQUEST', 'Invalid or unsupported image file format')
  }

  if (originalFilename) {
    const ext = originalFilename.split('.').pop()?.toLowerCase()
    if (ext) {
      if ((ext === 'jpg' || ext === 'jpeg') && detected !== 'jpeg') {
        throw new AppError('BAD_REQUEST', 'File content does not match jpg extension')
      }
      if (ext === 'png' && detected !== 'png') {
        throw new AppError('BAD_REQUEST', 'File content does not match png extension')
      }
      if (ext === 'webp' && detected !== 'webp') {
        throw new AppError('BAD_REQUEST', 'File content does not match webp extension')
      }
      if (ext === 'gif' && detected !== 'gif') {
        throw new AppError('BAD_REQUEST', 'File content does not match gif extension')
      }
    }
  }

  return detected
}
