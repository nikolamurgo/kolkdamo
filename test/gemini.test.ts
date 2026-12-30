import { describe, expect, it, vi } from 'vitest'
import { createGemini } from '../src/worker/ocr/gemini'
import type { OcrError } from '../src/worker/ocr/provider'

const RECEIPT = {
  store: 'Trgovina',
  date: '2026-12-21',
  total_cents: 160,
  lines: [
    {
      name: 'Kumare',
      quantity: 2,
      quantity_text: '2 x 0,89',
      amount_cents: 178,
      included_discount_cents: null,
    },
    {
      name: 'Popust',
      quantity: null,
      quantity_text: null,
      amount_cents: -18,
      included_discount_cents: null,
    },
  ],
  student_voucher_cents: [],
}

function answer(text: string, status = 'completed') {
  return Response.json({
    status,
    steps: [
      { type: 'thought', content: [{ type: 'text', text: 'Thinking about it' }] },
      { type: 'model_output', content: [{ type: 'text', text }] },
    ],
  })
}

function gemini(respond: () => Response | Promise<Response>, timeoutMs?: number) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => respond())
  const provider = createGemini({ apiKey: 'test-key', model: 'test-model', fetch, timeoutMs })
  return { fetch, read: (image = new Uint8Array([1, 2, 3])) => provider.read(image, 'image/jpeg') }
}

const failure = (read: Promise<unknown>) =>
  read.then(
    () => expect.fail('should have failed'),
    (error: OcrError) => error,
  )

describe('createGemini', () => {
  it('returns the draft and the answer as it came', async () => {
    const text = JSON.stringify(RECEIPT)
    const { provider, draft, raw } = await gemini(() => answer(text)).read()
    expect(provider).toBe('gemini:test-model')
    expect(raw).toBe(text)
    expect(draft).toEqual({
      store: 'Trgovina',
      date: '2026-12-21',
      totalCents: 160,
      items: [{ name: 'Kumare', quantityText: '2 x 0,89', priceCents: 160, discountCents: 18 }],
      skippedDiscounts: [],
      warnings: [],
    })
  })

  it('sends the photo, asks for JSON and tells Google not to store anything', async () => {
    const { fetch, read } = gemini(() => answer(JSON.stringify(RECEIPT)))
    // Larger than one piece of the base64 conversion.
    const image = new Uint8Array(100_000).map((_, i) => i % 256)
    await read(image)

    const [url, init] = fetch.mock.calls[0]!
    expect(url).not.toContain('test-key')
    expect(new Headers(init!.headers).get('x-goog-api-key')).toBe('test-key')
    const body = JSON.parse(init!.body as string)
    expect(body.model).toBe('test-model')
    expect(body.store).toBe(false)
    expect(body.response_format).toMatchObject({ mime_type: 'application/json' })
    // Gemini refuses a schema with many limits.
    expect(JSON.stringify(body.response_format.schema)).not.toMatch(/minimum|maximum|maxItems/i)
    expect(body.response_format.schema.required).toContain('student_voucher_cents')
    const photo = body.input[1]
    expect(photo.mime_type).toBe('image/jpeg')
    expect(Uint8Array.from(atob(photo.data), (c) => c.charCodeAt(0))).toEqual(image)
  })

  it.each([
    [400, 'refused'],
    [403, 'refused'],
    [429, 'quota'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('reports status %i as "%s"', async (status, problem) => {
    const error = await failure(
      gemini(() => Response.json({ error: { message: 'Why it failed' } }, { status })).read(),
    )
    expect(error).toMatchObject({ problem, status })
    expect(error.message).toContain('Why it failed')
    expect(error.message).not.toContain('test-key')
  })

  it('copes with an error that is not JSON', async () => {
    const error = await failure(gemini(() => new Response('<html>', { status: 502 })).read())
    expect(error).toMatchObject({ problem: 'unavailable', status: 502 })
  })

  it('reports a lost connection', async () => {
    const error = await failure(
      gemini(() => {
        throw new TypeError('fetch failed')
      }).read(),
    )
    expect(error).toMatchObject({ problem: 'unavailable', status: null })
  })

  it('gives up after the time limit', async () => {
    const provider = createGemini({
      apiKey: 'test-key',
      model: 'test-model',
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          const signal = init!.signal!
          signal.addEventListener('abort', () => reject(signal.reason as Error))
        }),
    })
    const error = await failure(provider.read(new Uint8Array(3), 'image/jpeg'))
    expect(error).toMatchObject({ problem: 'unavailable' })
  })

  it.each([
    ['text that is not JSON', () => answer('Here is your receipt')],
    ['a missing field', () => answer(JSON.stringify({ ...RECEIPT, lines: undefined }))],
    ['amounts in euros', () => answer(JSON.stringify({ ...RECEIPT, total_cents: 1.6 }))],
    ['an unfinished answer', () => answer(JSON.stringify(RECEIPT), 'incomplete')],
    ['an empty answer', () => Response.json({ status: 'completed', steps: [] })],
    ['an unknown format', () => Response.json({ hello: 1 })],
  ])('refuses %s', async (_name, respond) => {
    expect(await failure(gemini(respond).read())).toMatchObject({ problem: 'bad_answer' })
  })
})
