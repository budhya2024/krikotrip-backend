import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import sharp from 'sharp'
import { db } from '@/db/client'
import { mediaAssets } from '@/db/schema'
import { createTestApp } from '@/testing/app'
import { resetDatabase } from '@/testing/db'
import {
  asAdmin,
  asCustomer,
  asGuest,
  installTestJwks,
  restoreDefaultJwks,
} from '@/testing/tokens'
import { cleanupExpiredPendingMedia } from './media.service'
import { detectImageFormat, validateImageBuffer } from './media.validator'

describe('media uploads module (M2)', () => {
  let validPngBuffer: Buffer
  let validJpegBuffer: Buffer
  let validWebpBuffer: Buffer
  const { request } = createTestApp()

  beforeAll(async () => {
    await installTestJwks()

    validPngBuffer = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer()

    validJpegBuffer = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 0, g: 255, b: 0 },
      },
    })
      .jpeg()
      .toBuffer()

    validWebpBuffer = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 0, g: 0, b: 255, alpha: 1 },
      },
    })
      .webp()
      .toBuffer()
  })

  afterAll(async () => {
    restoreDefaultJwks()
    await resetDatabase()
  })

  describe('media validator unit tests', () => {
    it('detects png, jpeg, and webp magic bytes', () => {
      expect(detectImageFormat(validPngBuffer)).toBe('png')
      expect(detectImageFormat(validJpegBuffer)).toBe('jpeg')
      expect(detectImageFormat(validWebpBuffer)).toBe('webp')
    })

    it('rejects svg content as an image format', () => {
      const svgBuffer = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="10"/></svg>',
      )
      expect(detectImageFormat(svgBuffer)).toBeNull()
      expect(() => validateImageBuffer(svgBuffer, 'image.svg')).toThrow(
        'SVG images are not allowed',
      )
    })

    it('rejects spoofed extension where file content does not match', () => {
      const textBuffer = Buffer.from('just plain text pretending to be an image')
      expect(() => validateImageBuffer(textBuffer, 'photo.jpg')).toThrow()

      expect(() => validateImageBuffer(validPngBuffer, 'photo.jpg')).toThrow(
        'File content does not match jpg extension',
      )
    })

    it('validates matching image buffer and filename extension', () => {
      expect(validateImageBuffer(validPngBuffer, 'icon.png')).toBe('png')
      expect(validateImageBuffer(validJpegBuffer, 'scenery.jpeg')).toBe('jpeg')
      expect(validateImageBuffer(validWebpBuffer, 'banner.webp')).toBe('webp')
    })
  })

  describe('admin image upload API (POST /api/v1/admin/media/images)', () => {
    it('rejects guest with 401', async () => {
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(asGuest())
        .attach('file', validPngBuffer, 'test.png')
        .field('purpose', 'package')

      expect(res.status).toBe(401)
    })

    it('rejects customer with 403', async () => {
      const customerAuth = await asCustomer({
        userId: '01a20000-0000-7000-8000-000000000001',
      })
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(customerAuth)
        .attach('file', validPngBuffer, 'test.png')
        .field('purpose', 'package')

      expect(res.status).toBe(403)
    })

    it('uploads and processes image to webp for super admin', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', validJpegBuffer, 'tour.jpg')
        .field('purpose', 'package')
        .field('altText', 'Beautiful beach')

      expect(res.status).toBe(201)
      expect(res.body.data.id).toBeDefined()
      expect(res.body.data.url).toContain('.webp')
      expect(res.body.data.mimeType).toBe('image/webp')
      expect(res.body.data.purpose).toBe('package')
      expect(res.body.data.width).toBe(32)
      expect(res.body.data.height).toBe(32)
    })

    it('accepts admin avatar uploads', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', validPngBuffer, 'avatar.png')
        .field('purpose', 'avatar')

      expect(res.status).toBe(201)
      expect(res.body.data.purpose).toBe('avatar')
      expect(res.body.data.url).toContain('avatar/')
    })

    it('rejects svg file upload with 400', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const svgBuffer = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
      )
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', svgBuffer, 'vector.svg')
        .field('purpose', 'package')

      expect(res.status).toBe(400)
      expect(res.body.error.message).toContain('SVG')
    })

    it('rejects non-image payload with 400', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const textBuffer = Buffer.from('hello world')
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', textBuffer, 'doc.txt')
        .field('purpose', 'package')

      expect(res.status).toBe(400)
    })

    it('rejects spoofed extension with 400', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const fakeImage = Buffer.from('malicious payload disguised as jpg')
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', fakeImage, 'payload.jpg')
        .field('purpose', 'package')

      expect(res.status).toBe(400)
    })

    it('rejects oversized file over 10MB with 413', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })
      const oversizedBuffer = Buffer.alloc(11 * 1024 * 1024)
      const res = await request
        .post('/api/v1/admin/media/images')
        .set(adminAuth)
        .attach('file', oversizedBuffer, 'large.jpg')
        .field('purpose', 'package')

      expect(res.status).toBe(413)
    })
  })

  describe('customer avatar API (PUT & DELETE /api/v1/me/avatar)', () => {
    const customerUserId = '01a20000-0000-7000-8000-000000000010'

    it('uploads avatar, updates customer profile, and returns avatarUrl', async () => {
      const customerAuth = await asCustomer({
        userId: customerUserId,
        email: 'avataruser@example.com',
      })

      const uploadRes = await request
        .put('/api/v1/me/avatar')
        .set(customerAuth)
        .attach('file', validPngBuffer, 'avatar.png')

      expect(uploadRes.status).toBe(200)
      expect(uploadRes.body.data.avatarMediaId).toBeDefined()
      expect(uploadRes.body.data.avatarUrl).toContain('avatar/')

      const profileRes = await request.get('/api/v1/me').set(customerAuth)
      expect(profileRes.status).toBe(200)
      expect(profileRes.body.data.avatarUrl).toBe(uploadRes.body.data.avatarUrl)
    })

    it('removes avatar on DELETE /api/v1/me/avatar', async () => {
      const customerAuth = await asCustomer({
        userId: customerUserId,
        email: 'avataruser@example.com',
      })

      const deleteRes = await request
        .delete('/api/v1/me/avatar')
        .set(customerAuth)

      expect(deleteRes.status).toBe(200)
      expect(deleteRes.body.data.success).toBe(true)

      const profileRes = await request.get('/api/v1/me').set(customerAuth)
      expect(profileRes.status).toBe(200)
      expect(profileRes.body.data.avatarUrl).toBeNull()
    })

    it('rejects oversized avatar over 5MB with 413', async () => {
      const customerAuth = await asCustomer({
        userId: customerUserId,
      })
      const oversizedBuffer = Buffer.alloc(6 * 1024 * 1024)
      const res = await request
        .put('/api/v1/me/avatar')
        .set(customerAuth)
        .attach('file', oversizedBuffer, 'huge_avatar.png')

      expect(res.status).toBe(413)
    })
  })

  describe('admin video presign API', () => {
    it('creates pending video asset and returns presigned PUT url', async () => {
      const adminAuth = await asAdmin({
        userId: '01a20000-0000-7000-8000-000000000002',
      })

      const res = await request
        .post('/api/v1/admin/media/videos/presign')
        .set(adminAuth)
        .send({
          contentType: 'video/mp4',
          sizeBytes: 50 * 1024 * 1024,
          purpose: 'video',
          altText: 'Promotional video',
        })

      expect(res.status).toBe(201)
      expect(res.body.data.mediaId).toBeDefined()
      expect(res.body.data.uploadUrl).toContain('https://')
      expect(res.body.data.objectKey).toContain('video/')
      expect(res.body.data.publicUrl).toBeDefined()
    })
  })

  describe('media cleanup job', () => {
    it('cleans up pending assets older than 24 hours', async () => {
      const [oldPending] = await db
        .insert(mediaAssets)
        .values({
          source: 'storage',
          objectKey: 'video/2026/11/old-pending-test.mp4',
          kind: 'video',
          mimeType: 'video/mp4',
          sizeBytes: 1000,
          purpose: 'video',
          status: 'pending',
          createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
        })
        .returning()

      expect(oldPending).toBeDefined()

      const cleanedCount = await cleanupExpiredPendingMedia()
      expect(cleanedCount).toBeGreaterThanOrEqual(1)
    })
  })
})
