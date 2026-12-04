import { fitWithin, MAX_PHOTO_BYTES, PHOTO_QUALITY } from '../../shared/photos'
import { api, ApiError } from './api'

/** Why a photo could not be attached. */
export type PhotoProblem = 'read' | 'too_large' | 'network' | 'upload'

export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(problem)
  }
}

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void }

/** Decodes the picked file, upright as it was taken (the EXIF orientation applied). */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      }
    } catch {
      // Some browsers can't take this format or the options here: try an <img> instead.
    }
  }
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new PhotoError('read')
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    close: () => URL.revokeObjectURL(url),
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

/**
 * Scales a photo down to at most 1600 px on its longest side and saves it as a JPEG,
 * about 200–400 KB. Drawing it anew also leaves out the camera's metadata (such as GPS).
 */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const image = await decode(file)
  try {
    if (!image.width || !image.height) throw new PhotoError('read')
    const { width, height } = fitWithin(image.width, image.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new PhotoError('read')
    // A screenshot may be transparent; a JPEG can't be, so it gets a white background.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image.source, 0, 0, width, height)
    for (const quality of [PHOTO_QUALITY, 0.6]) {
      const blob = await toJpeg(canvas, quality)
      if (!blob) throw new PhotoError('read')
      if (blob.size <= MAX_PHOTO_BYTES) return blob
    }
    throw new PhotoError('too_large')
  } finally {
    image.close()
  }
}

/** Uploads a compressed photo and returns its key, for saving with the receipt. */
export async function uploadPhoto(photo: Blob): Promise<string> {
  try {
    const { photoKey } = await api<{ photoKey: string }>('/uploads', {
      method: 'POST',
      body: photo,
    })
    return photoKey
  } catch (error) {
    const code = error instanceof ApiError ? error.code : 'internal'
    if (code === 'network') throw new PhotoError('network')
    if (code === 'photo_too_large') throw new PhotoError('too_large')
    throw new PhotoError('upload')
  }
}

/** Compresses and uploads a picked file. */
export async function attachPhoto(file: Blob): Promise<string> {
  return uploadPhoto(await compressPhoto(file))
}

/** Where the receipt's photo is served. The key in the query lets a new photo skip the cache. */
export function receiptPhotoUrl(receiptId: string, photoKey: string): string {
  const version = photoKey.replace(/^receipts\//, '').replace(/\.jpg$/, '')
  return `/api/receipts/${encodeURIComponent(receiptId)}/photo?v=${version}`
}
