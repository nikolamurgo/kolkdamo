import { z } from 'zod'

/** The largest upload the API accepts. A compressed photo is about 200–400 KB. */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024

/** Photos are scaled down so their longest side is at most this, and saved as JPEG. */
export const PHOTO_MAX_SIDE = 1600
export const PHOTO_QUALITY = 0.8

/** Where an uploaded photo lives in the bucket: `receipts/{uuid}.jpg`. */
export const photoKeySchema = z
  .string()
  .regex(/^receipts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/)

export function newPhotoKey(): string {
  return `receipts/${crypto.randomUUID()}.jpg`
}

/** The size to draw an image at so it fits within `max` on its longest side, never larger. */
export function fitWithin(
  width: number,
  height: number,
  max = PHOTO_MAX_SIDE,
): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= max) return { width, height }
  const scale = max / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Every JPEG file starts with these three bytes (the SOI marker and the next marker's start). */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}
