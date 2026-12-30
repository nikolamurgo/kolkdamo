import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { todayIso } from '../src/shared/dates'
import type {
  BalanceInfo,
  CreateReceiptInput,
  ReadReceiptResult,
  ReceiptDetail,
  ReceiptSummary,
} from '../src/shared/schemas'
import { BACKUP_MODEL, MAIN_MODEL } from '../src/worker/ocr/index'
import { api, createUser, login, ORIGIN } from './helpers'

let cookieA: string
let cookieB: string

/** Stands in for Gemini; it must be told what to answer. */
const gemini = vi.fn<(url: string, init: RequestInit) => Response>()

beforeEach(async () => {
  gemini.mockReset().mockImplementation(() => expect.fail('Gemini should not have been asked'))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => gemini(url, init))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookieA = await login('a@example.test', 'password-a')
  cookieB = await login('b@example.test', 'password-b')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const TODAY = todayIso()

async function upload(cookie = cookieA) {
  const res = await exports.default.fetch(`${ORIGIN}/api/uploads`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg', Cookie: cookie, Origin: ORIGIN },
    body: PHOTO,
  })
  expect(res.status).toBe(201)
  return (await res.json<{ photoKey: string }>()).photoKey
}

const line = (name: string, amount_cents: number) => ({
  name,
  quantity: 1,
  quantity_text: null,
  amount_cents,
  included_discount_cents: null,
})

const answers = (text: string) => () =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
  })
const PRINTED = JSON.stringify({
  store: 'Trgovina',
  date: TODAY,
  total_cents: 847,
  lines: [line('Mleko', 238), line('Šampon', 249), line('Jajca', 410), line('Popust', -50)],
  student_voucher_cents: [],
})
const failure = (status: number) => () => Response.json({ error: { message: 'No' } }, { status })

const read = (photoKey: unknown, cookie?: string) =>
  api('/ocr', { method: 'POST', body: { photoKey }, cookie })
const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

/** The reviewed receipt: milk shared, shampoo for B, eggs for A. */
function reviewed(photoKey: string | null, overrides: Partial<CreateReceiptInput> = {}) {
  return {
    source: 'photo',
    store: 'Trgovina',
    date: TODAY,
    payer: 'A',
    totalCents: 847,
    items: [
      { name: 'Mleko', quantityText: '2 x 1,19', priceCents: 238, owner: 'S' },
      { name: 'Šampon', priceCents: 249, owner: 'B' },
      { name: 'Jajca', priceCents: 360, discountCents: 50, owner: 'A' },
    ],
    photoKey,
    ocrProvider: `gemini:${MAIN_MODEL}`,
    ...overrides,
  } satisfies CreateReceiptInput
}
const save = (body: CreateReceiptInput, cookie = cookieA) =>
  api('/receipts', { method: 'POST', body, cookie })
async function saveOk(body: CreateReceiptInput, cookie = cookieA) {
  const res = await save(body, cookie)
  expect(res.status).toBe(201)
  return (await res.json<{ receipt: ReceiptSummary }>()).receipt
}
const detail = async (id: string) =>
  (await (await api(`/receipts/${id}`, { cookie: cookieA })).json<{ receipt: ReceiptDetail }>())
    .receipt
const update = (id: string, body: CreateReceiptInput, cookie = cookieA) =>
  api(`/receipts/${id}`, { method: 'PATCH', body, cookie })

describe('POST /api/ocr', () => {
  it('reads the uploaded photo into a draft and saves nothing', async () => {
    gemini.mockImplementation(answers(PRINTED))
    const res = await read(await upload(), cookieA)
    expect(res.status).toBe(200)
    const body = await res.json<ReadReceiptResult>()
    expect(body.provider).toBe(`gemini:${MAIN_MODEL}`)
    expect(body.draft).toMatchObject({ store: 'Trgovina', date: TODAY, totalCents: 847 })
    expect(body.draft.items.map((i) => i.priceCents)).toEqual([238, 249, 360])
    // Google's own answer stays on the server.
    expect(Object.keys(body).sort()).toEqual(['draft', 'provider'])

    const [, init] = gemini.mock.calls[0]!
    const sent = JSON.parse(init.body as string)
    expect(sent.input[1].data).toBe(btoa(String.fromCharCode(...PHOTO)))
    expect(await env.DB.prepare('SELECT count(*) AS n FROM receipts').first('n')).toBe(0)
  })

  it('uses the backup model when the main one is down', async () => {
    gemini.mockImplementation((_url, init) =>
      (init.body as string).includes(BACKUP_MODEL) ? answers(PRINTED)() : failure(503)(),
    )
    const res = await read(await upload(), cookieA)
    expect((await res.json<ReadReceiptResult>()).provider).toBe(`gemini:${BACKUP_MODEL}`)
  })

  it.each([
    ['both models are down', failure(503), 503, 'ocr_unavailable'],
    ['the free quota is used up', failure(429), 503, 'ocr_unavailable'],
    ['the key is refused', failure(403), 503, 'ocr_unavailable'],
    ['the answer makes no sense', answers('no receipt here'), 422, 'ocr_unreadable'],
  ])('says so when %s', async (_name, respond, status, code) => {
    gemini.mockImplementation(respond)
    const res = await read(await upload(), cookieA)
    expect(res.status).toBe(status)
    expect(await errorCode(res)).toBe(code)
  })

  it('never sends a photo that is not yours, already used or unknown', async () => {
    const key = await upload()
    expect((await read(key, cookieB)).status).toBe(404)
    await saveOk(reviewed(key))
    expect((await read(key, cookieA)).status).toBe(404)
    const unknown = 'receipts/11111111-2222-4333-8444-555555555555.jpg'
    expect((await read(unknown, cookieA)).status).toBe(404)
    expect(gemini).not.toHaveBeenCalled()
  })

  it('needs a session and a proper photo key', async () => {
    expect((await read(await upload())).status).toBe(401)
    for (const key of [undefined, '', '../secret', 5]) {
      const res = await read(key, cookieA)
      expect(res.status).toBe(400)
    }
    expect(gemini).not.toHaveBeenCalled()
  })
})

describe('a receipt read from a photo', () => {
  it('is saved with its items, photo and reader, split by owner', async () => {
    const key = await upload()
    const receipt = await saveOk(reviewed(key))
    // B owes the shampoo and half the milk.
    expect(receipt).toMatchObject({
      source: 'photo',
      totalCents: 847,
      aCents: 360,
      bCents: 249,
      sCents: 238,
      owedCents: 249 + 119,
    })
    const saved = await detail(receipt.id)
    expect(saved.photoKey).toBe(key)
    expect(
      saved.items.map((i) => [i.name, i.quantityText, i.priceCents, i.discountCents, i.owner]),
    ).toEqual([
      ['Mleko', '2 x 1,19', 238, 0, 'S'],
      ['Šampon', null, 249, 0, 'B'],
      ['Jajca', null, 360, 50, 'A'],
    ])
    const row = await env.DB.prepare('SELECT ocr_provider, ocr_raw FROM receipts').first()
    expect(row).toEqual({ ocr_provider: `gemini:${MAIN_MODEL}`, ocr_raw: null })
  })

  it('saves a receipt with 200 items', async () => {
    const items = Array.from({ length: 200 }, (_, i) => ({
      name: `Artikel ${i + 1}`,
      quantityText: '1 x 0,01',
      priceCents: 1,
      owner: 'S' as const,
    }))
    const receipt = await saveOk(reviewed(await upload(), { items, totalCents: 200 }))
    expect((await detail(receipt.id)).items).toHaveLength(200)
    const res = await update(
      receipt.id,
      reviewed(null, { items, totalCents: 200, photoKey: undefined }),
    )
    expect(res.status).toBe(200)
  })

  it.each<[string, Partial<CreateReceiptInput>, string]>([
    ['a total that is not the sum of the items', { totalCents: 846 }, 'invalid_input'],
    [
      'a negative total for one person',
      {
        totalCents: 100,
        items: [
          { name: 'Popust', priceCents: -100, owner: 'B' },
          { name: 'Mleko', priceCents: 200, owner: 'S' },
        ],
      },
      'invalid_receipt',
    ],
    [
      'items that add up to 0',
      { totalCents: 0, items: [{ name: 'Mleko', priceCents: 0, owner: 'S' }] },
      'invalid_receipt',
    ],
  ])('is refused with %s', async (_name, overrides, code) => {
    const res = await save(reviewed(await upload(), overrides))
    expect(res.status).toBe(400)
    expect(await errorCode(res)).toBe(code)
  })

  it('can be edited item by item by either person while it is open', async () => {
    const key = await upload()
    const receipt = await saveOk(reviewed(key))
    const changed = reviewed(null, {
      photoKey: undefined,
      totalCents: 487,
      items: [
        { name: 'Mleko', priceCents: 238, owner: 'A' },
        { name: 'Šampon', priceCents: 249, owner: 'S' },
      ],
    })
    expect((await update(receipt.id, changed, cookieB)).status).toBe(200)
    const after = await detail(receipt.id)
    expect(after).toMatchObject({
      source: 'photo',
      photoKey: key,
      aCents: 238,
      bCents: 0,
      sCents: 249,
      owedCents: 125,
      editedBy: 'B',
    })
    expect(after.items).toHaveLength(2)
  })

  it('keeps its photo and stays a photo receipt', async () => {
    const receipt = await saveOk(reviewed(await upload()))
    expect((await update(receipt.id, reviewed(null))).status).toBe(400)
    const manual = reviewed(null, {
      source: 'manual',
      photoKey: undefined,
      totalCents: 100,
      items: [{ name: 'Mleko', priceCents: 100, owner: 'S' }],
    })
    expect((await update(receipt.id, manual)).status).toBe(400)
    expect((await detail(receipt.id)).items).toHaveLength(3)
  })
})

describe('integration check #3', () => {
  it('goes from the photo to the balance, to settled, with the data for statistics', async () => {
    gemini.mockImplementation(answers(PRINTED))
    const key = await upload()
    const { draft, provider } = await (await read(key, cookieA)).json<ReadReceiptResult>()
    const owners = ['S', 'B', 'A'] as const
    const receipt = await saveOk({
      source: 'photo',
      store: draft.store!,
      date: draft.date!,
      payer: 'A',
      totalCents: draft.totalCents!,
      items: draft.items.map((item, i) => ({ ...item, owner: owners[i]! })),
      photoKey: key,
      ocrProvider: provider,
    })

    const balance = async (cookie: string) =>
      (await api('/balance', { cookie })).json<BalanceInfo>()
    expect(await balance(cookieA)).toMatchObject({ amountCents: 368, direction: 'owed_to_me' })
    expect(await balance(cookieB)).toMatchObject({ amountCents: 368, direction: 'i_owe' })

    const settled = await api(`/receipts/${receipt.id}/settle`, { method: 'POST', cookie: cookieA })
    expect(settled.status).toBe(200)
    expect(await balance(cookieA)).toMatchObject({ amountCents: 0, direction: 'even' })
    expect((await update(receipt.id, reviewed(null, { photoKey: undefined }))).status).toBe(409)

    // Statistics are worked out from these columns.
    const row = await env.DB.prepare(
      'SELECT date, payer, status, total_cents, a_cents, b_cents, s_cents, owed_cents FROM receipts',
    ).first()
    expect(row).toEqual({
      date: TODAY,
      payer: 'A',
      status: 'settled',
      total_cents: 847,
      a_cents: 360,
      b_cents: 249,
      s_cents: 238,
      owed_cents: 368,
    })
  })
})
