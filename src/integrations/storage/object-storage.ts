import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { uuidv7 } from 'uuidv7'
import { env } from '@/config/env'

export type StorageVisibility = 'public' | 'private'

const bucketByVisibility: Record<StorageVisibility, string> = {
  public: env.STORAGE_PUBLIC_BUCKET,
  private: env.STORAGE_PRIVATE_BUCKET,
}

const immutableCacheControl = 'public, max-age=31536000, immutable'

const s3 = new S3Client({
  region: env.AWS_REGION,
  endpoint: env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
})

const publicBaseUrl = (env.PUBLIC_MEDIA_BASE_URL ?? `${env.AWS_ENDPOINT_URL_S3.replace(/\/$/, '')}/${env.STORAGE_PUBLIC_BUCKET}`).replace(/\/$/, '')

export const bucketFor = (visibility: StorageVisibility) => bucketByVisibility[visibility]

export const publicObjectUrl = (key: string) => `${publicBaseUrl}/${key}`

export const resolveMediaUrl = (
  objectKey: string | null | undefined,
  externalUrl: string | null | undefined,
): string | null => (objectKey ? publicObjectUrl(objectKey) : (externalUrl ?? null))

export const buildStorageObjectKey = (
  purpose: string,
  extension: string,
  id: string = uuidv7(),
  timestamp: Date = new Date(),
): string => {
  const yyyy = timestamp.getUTCFullYear()
  const mm = String(timestamp.getUTCMonth() + 1).padStart(2, '0')
  const ext = extension.replace(/^\./, '').toLowerCase()
  return `${purpose}/${yyyy}/${mm}/${id}.${ext}`
}

interface PutObjectInput {
  visibility: StorageVisibility
  key: string
  body: Uint8Array
  contentType: string
}

export const putObject = async ({ visibility, key, body, contentType }: PutObjectInput) => {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucketFor(visibility),
      Key: key,
      Body: body,
      ContentType: contentType,
      ContentLength: body.byteLength,
      ...(visibility === 'public' ? { CacheControl: immutableCacheControl } : {}),
    }),
  )
}

export const headObject = async (visibility: StorageVisibility, key: string) => {
  const result = await s3.send(new HeadObjectCommand({ Bucket: bucketFor(visibility), Key: key }))
  return { contentType: result.ContentType ?? null, sizeBytes: result.ContentLength ?? 0 }
}

export const deleteObject = async (visibility: StorageVisibility, key: string) => {
  await s3.send(new DeleteObjectCommand({ Bucket: bucketFor(visibility), Key: key }))
}

export const presignDownloadUrl = (visibility: StorageVisibility, key: string, expiresInSeconds = 300) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: bucketFor(visibility), Key: key }), { expiresIn: expiresInSeconds })

interface PresignUploadInput {
  visibility: StorageVisibility
  key: string
  contentType: string
  sizeBytes: number
  expiresInSeconds?: number
}

export const presignUploadUrl = ({ visibility, key, contentType, sizeBytes, expiresInSeconds = 300 }: PresignUploadInput) =>
  getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: bucketFor(visibility),
      Key: key,
      ContentType: contentType,
      ContentLength: sizeBytes,
      ...(visibility === 'public' ? { CacheControl: immutableCacheControl } : {}),
    }),
    { expiresIn: expiresInSeconds, signableHeaders: new Set(['content-type', 'content-length']) },
  )

export const checkStorageReachable = async () => {
  await Promise.all(
    Object.values(bucketByVisibility).map((bucket) => s3.send(new HeadBucketCommand({ Bucket: bucket }))),
  )
}
