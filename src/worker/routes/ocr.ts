import { Hono } from 'hono'
import { readReceiptSchema, type ReadReceiptResult } from '../../shared/schemas'
import { apiError, type AppEnv } from '../http'
import { createOcr } from '../ocr'
import { OcrError } from '../ocr/provider'
import { isFreeUpload } from './uploads'

export const ocrApi = new Hono<AppEnv>()

/**
 * Reads an uploaded photo into a draft for the review screen. Nothing is saved: the person
 * checks the draft first and then saves it with POST /receipts.
 */
ocrApi.post('/', async (c) => {
  const input = readReceiptSchema.safeParse(await c.req.json().catch(() => null))
  if (!input.success) return apiError(c, 400, 'invalid_input')
  const { photoKey } = input.data
  // Only a photo this person uploaded and no receipt has taken yet.
  if (!(await isFreeUpload(c.var.db, photoKey, c.var.user.id))) {
    return apiError(c, 404, 'not_found')
  }
  const photo = await c.env.PHOTOS.get(photoKey)
  if (!photo) return apiError(c, 404, 'not_found')
  if (!c.env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY is not set, so receipts cannot be read')
    return apiError(c, 503, 'ocr_unavailable')
  }

  const ocr = createOcr({ apiKey: c.env.GEMINI_API_KEY })
  try {
    const { draft, provider } = await ocr.read(
      new Uint8Array(await photo.arrayBuffer()),
      'image/jpeg',
    )
    return c.json({ draft, provider } satisfies ReadReceiptResult)
  } catch (error) {
    if (!(error instanceof OcrError)) throw error
    console.error(`Reading failed (${error.problem}): ${error.message}`)
    return error.problem === 'bad_answer'
      ? apiError(c, 422, 'ocr_unreadable')
      : apiError(c, 503, 'ocr_unavailable')
  }
})
