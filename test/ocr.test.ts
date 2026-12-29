import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BACKUP_MODEL, createOcr, MAIN_MODEL, withBackup } from '../src/worker/ocr/index'

const RECEIPT = JSON.stringify({
  store: 'Trgovina',
  date: '2026-12-21',
  total_cents: 100,
  lines: [
    {
      name: 'Mleko',
      quantity: 1,
      quantity_text: null,
      amount_cents: 100,
      included_discount_cents: null,
    },
  ],
  student_voucher_cents: [],
})

const answer = (text: string) =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
  })
const failure = (status: number) =>
  Response.json({ error: { message: `Status ${status}` } }, { status })

/** The reader with a stand-in for Gemini that answers per model, and the models it asked. */
function ocr(respond: (model: string) => Response) {
  const asked: string[] = []
  const reader = createOcr({
    apiKey: 'test-key',
    fetch: async (_url, init) => {
      const { model } = JSON.parse(init!.body as string) as { model: string }
      asked.push(model)
      return respond(model)
    },
  })
  return { asked, read: () => reader.read(new Uint8Array([1, 2, 3]), 'image/jpeg') }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('createOcr', () => {
  it('asks only the main model when it answers', async () => {
    const { asked, read } = ocr(() => answer(RECEIPT))
    expect((await read()).provider).toBe(`gemini:${MAIN_MODEL}`)
    expect(asked).toEqual([MAIN_MODEL])
  })

  it.each([
    ['is overloaded', () => failure(503)],
    ['has no free quota left', () => failure(429)],
    ['no longer exists', () => failure(404)],
    ['gives an unusable answer', () => answer('Here is your receipt')],
  ])('asks the backup when the main model %s', async (_name, respond) => {
    const { asked, read } = ocr((model) => (model === MAIN_MODEL ? respond() : answer(RECEIPT)))
    const { provider, draft } = await read()
    expect(asked).toEqual([MAIN_MODEL, BACKUP_MODEL])
    expect(provider).toBe(`gemini:${BACKUP_MODEL}`)
    expect(draft.totalCents).toBe(100)
  })

  it('fails when both models fail', async () => {
    const { asked, read } = ocr((model) => failure(model === MAIN_MODEL ? 503 : 429))
    await expect(read()).rejects.toMatchObject({ problem: 'quota', status: 429 })
    expect(asked).toEqual([MAIN_MODEL, BACKUP_MODEL])
  })
})

describe('withBackup', () => {
  it('does not hide a mistake in our own code', async () => {
    const backup = { name: 'backup', read: vi.fn() }
    const main = { name: 'main', read: () => Promise.reject(new TypeError('a bug')) }
    await expect(withBackup(main, backup).read(new Uint8Array(1), 'image/jpeg')).rejects.toThrow(
      'a bug',
    )
    expect(backup.read).not.toHaveBeenCalled()
  })
})
