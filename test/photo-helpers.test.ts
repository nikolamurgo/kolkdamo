import { describe, expect, it } from 'vitest'
import { fitWithin, looksLikeJpeg, newPhotoKey, photoKeySchema } from '../src/shared/photos'

describe('fitWithin', () => {
  it('scales the longest side down to 1600 px, keeping the shape', () => {
    // A 12 MP iPhone photo, portrait and landscape.
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 })
    // An iPhone screenshot of an e-receipt.
    expect(fitWithin(1179, 2556)).toEqual({ width: 738, height: 1600 })
  })

  it('never makes a small photo larger', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600 })
  })

  it('keeps a very thin image at least 1 px wide', () => {
    expect(fitWithin(10, 20000)).toEqual({ width: 1, height: 1600 })
  })
})

describe('photo keys', () => {
  it('are receipts/{uuid}.jpg', () => {
    const key = newPhotoKey()
    expect(photoKeySchema.safeParse(key).success).toBe(true)
    expect(newPhotoKey()).not.toBe(key)
  })

  it('refuse anything else', () => {
    for (const key of [
      'receipts/x.jpg',
      'receipts/../../etc.jpg',
      'Receipts/00000000-0000-4000-8000-000000000000.jpg',
      'receipts/00000000-0000-4000-8000-000000000000.png',
      'receipts/00000000-0000-4000-8000-000000000000.jpg/x',
    ]) {
      expect(photoKeySchema.safeParse(key).success, key).toBe(false)
    }
  })
})

describe('looksLikeJpeg', () => {
  it('checks the first bytes', () => {
    expect(looksLikeJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]))).toBe(true)
    expect(looksLikeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
    expect(looksLikeJpeg(new Uint8Array([0xff, 0xd8]))).toBe(false)
  })
})
