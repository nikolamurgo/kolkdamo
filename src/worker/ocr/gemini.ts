import { z } from 'zod'
import { printedReceiptSchema, toDraft } from '../../shared/receipt-draft.ts'
import { ANSWER_SCHEMA, INSTRUCTIONS, REQUEST } from './prompt.ts'
import { OcrError, type OcrProvider, type OcrResult } from './provider.ts'

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const API_REVISION = '2026-05-20'
const TIMEOUT_MS = 60_000

export interface GeminiOptions {
  apiKey: string
  model: string
  timeoutMs?: number
  /** Replaced in tests. */
  fetch?: typeof fetch
}

/** Only the parts of the answer that are used. */
const answerSchema = z.object({
  status: z.string(),
  steps: z
    .array(
      z.object({
        type: z.string(),
        content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
      }),
    )
    .default([]),
})

export function createGemini(options: GeminiOptions): OcrProvider {
  const { apiKey, model, timeoutMs = TIMEOUT_MS } = options
  const name = `gemini:${model}`
  const send = options.fetch ?? ((input, init) => fetch(input, init))

  async function read(image: Uint8Array, mimeType: string): Promise<OcrResult> {
    let response: Response
    let body: string
    try {
      response = await send(ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Api-Revision': API_REVISION,
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model,
          system_instruction: INSTRUCTIONS,
          input: [
            { type: 'text', text: REQUEST },
            { type: 'image', data: toBase64(image), mime_type: mimeType, resolution: 'high' },
          ],
          response_format: { type: 'text', mime_type: 'application/json', schema: ANSWER_SCHEMA },
          generation_config: { thinking_level: 'low' },
          // Google must not keep the photo or the answer for later retrieval.
          store: false,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      body = await response.text()
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown'
      throw new OcrError('unavailable', `Gemini could not be reached (${reason})`)
    }
    if (!response.ok) throw httpError(response.status, body)

    const raw = answerText(body)
    const printed = printedReceiptSchema.safeParse(parseJson(raw))
    if (!printed.success) {
      const where = printed.error.issues[0]?.path.join('.') || 'the answer'
      throw new OcrError('bad_answer', `Gemini's answer has the wrong shape at ${where}`)
    }
    return { provider: name, draft: toDraft(printed.data), raw }
  }

  return { name, read }
}

function httpError(status: number, body: string): OcrError {
  const problem = status === 429 ? 'quota' : status >= 500 ? 'unavailable' : 'refused'
  const answer = z.object({ error: z.object({ message: z.string() }) }).safeParse(parseJson(body))
  const detail = answer.success ? `: ${answer.data.error.message.slice(0, 300)}` : ''
  return new OcrError(problem, `Gemini answered ${status}${detail}`, status)
}

/** The text of the answer, without the model's reasoning steps. */
function answerText(body: string): string {
  const answer = answerSchema.safeParse(parseJson(body))
  if (!answer.success) throw new OcrError('bad_answer', 'Gemini sent an unknown answer format')
  if (answer.data.status !== 'completed') {
    throw new OcrError('bad_answer', `Gemini did not finish reading (${answer.data.status})`)
  }
  const text = answer.data.steps
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? [])
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('')
  if (!text) throw new OcrError('bad_answer', 'Gemini sent an empty answer')
  return text
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** In pieces, because String.fromCharCode takes only so many arguments at once. */
function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}
