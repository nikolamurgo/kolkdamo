import { and, eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { looksLikeJpeg, MAX_PHOTO_BYTES, newPhotoKey } from '../../shared/photos'
import type { UserId } from '../../shared/users'
import type { Db } from '../db'
import { uploads } from '../db/schema'
import { apiError, type AppEnv } from '../http'

export const uploadsApi = new Hono<AppEnv>()

/**
 * Stores a receipt photo (the JPEG body) in R2 and records it as unused until a receipt
 * takes it. The app compresses photos first, so anything else is refused.
 */
uploadsApi.post('/', async (c) => {
  const type = c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()
  if (type !== 'image/jpeg') return apiError(c, 415, 'photo_type')
  const declared = Number(c.req.header('Content-Length') ?? 0)
  if (declared > MAX_PHOTO_BYTES) return apiError(c, 413, 'photo_too_large')

  const bytes = new Uint8Array(await c.req.arrayBuffer())
  if (bytes.byteLength > MAX_PHOTO_BYTES) return apiError(c, 413, 'photo_too_large')
  if (!looksLikeJpeg(bytes)) return apiError(c, 415, 'photo_type')

  const key = newPhotoKey()
  await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } })
  try {
    await c.var.db.insert(uploads).values({ key, createdBy: c.var.user.id })
  } catch (error) {
    await c.env.PHOTOS.delete(key)
    throw error
  }
  return c.json({ photoKey: key }, 201)
})

/** An upload of this person's that no receipt uses yet. */
export async function isFreeUpload(db: Db, key: string, user: UserId): Promise<boolean> {
  const [row] = await db
    .select({ key: uploads.key })
    .from(uploads)
    .where(and(eq(uploads.key, key), eq(uploads.createdBy, user), eq(uploads.used, false)))
  return row !== undefined
}

/**
 * Deletes a photo that no receipt uses any more. Its upload row was marked unused in the
 * same batch that let go of it, so if this fails the daily cleanup deletes it later.
 */
export async function discardPhoto(c: Context<AppEnv>, key: string): Promise<void> {
  try {
    await c.env.PHOTOS.delete(key)
    await c.var.db.delete(uploads).where(and(eq(uploads.key, key), eq(uploads.used, false)))
  } catch (error) {
    console.error('Could not delete photo', key, error)
  }
}
