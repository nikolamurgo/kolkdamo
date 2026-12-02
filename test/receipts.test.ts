import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import type { BalanceInfo, CreateReceiptInput, ReceiptSummary } from '../src/shared/schemas'
import { api, createUser, login } from './helpers'

let cookieA: string
let cookieB: string

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookieA = await login('a@example.test', 'password-a')
  cookieB = await login('b@example.test', 'password-b')
})

const TODAY = todayIso()

/** A manual expense as the form sends it. */
function expense(
  overrides: Partial<CreateReceiptInput> & { amount?: number; owner?: 'A' | 'B' | 'S' } = {},
): CreateReceiptInput {
  const { amount = 1240, owner = 'S', ...rest } = overrides
  return {
    source: 'manual',
    store: 'Tržnica',
    description: 'Zelenjava in sadje',
    date: TODAY,
    payer: 'A',
    totalCents: amount,
    items: [{ name: 'Zelenjava in sadje', priceCents: amount, owner }],
    ...rest,
  }
}

async function create(body: unknown, cookie = cookieA) {
  return api('/receipts', { method: 'POST', body, cookie })
}

async function createOk(body: CreateReceiptInput, cookie = cookieA) {
  const res = await create(body, cookie)
  expect(res.status).toBe(201)
  return (await res.json<{ receipt: ReceiptSummary }>()).receipt
}

const balance = async (cookie: string) => (await api('/balance', { cookie })).json<BalanceInfo>()

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

describe('POST /api/receipts (manual expense)', () => {
  it('saves the expense with one item and the frozen split', async () => {
    const receipt = await createOk(expense({ amount: 1463 }))
    expect(receipt).toMatchObject({
      source: 'manual',
      store: 'Tržnica',
      description: 'Zelenjava in sadje',
      date: TODAY,
      payer: 'A',
      totalCents: 1463,
      aCents: 0,
      bCents: 0,
      sCents: 1463,
      owedCents: 732,
      status: 'open',
      settledAt: null,
      createdBy: 'A',
    })
    const items = await env.DB.prepare(
      'SELECT position, name, price_cents, discount_cents, owner FROM receipt_items WHERE receipt_id = ?',
    )
      .bind(receipt.id)
      .all()
    expect(items.results).toEqual([
      {
        position: 0,
        name: 'Zelenjava in sadje',
        price_cents: 1463,
        discount_cents: 0,
        owner: 'S',
      },
    ])
  })

  it.each([
    ['payer A, owner B: B owes all', 'A', 'B', 999],
    ['payer A, owner A: nothing owed', 'A', 'A', 0],
    ['payer B, owner A: A owes all', 'B', 'A', 999],
    ['payer B, shared odd: A owes the rounded-up half', 'B', 'S', 500],
  ] as const)('%s', async (_name, payer, owner, owed) => {
    const receipt = await createOk(expense({ amount: 999, payer, owner }))
    expect(receipt.owedCents).toBe(owed)
  })

  it('lets B record an expense that A paid', async () => {
    const receipt = await createOk(expense({ payer: 'A' }), cookieB)
    expect(receipt).toMatchObject({ payer: 'A', createdBy: 'B' })
  })

  it('trims text and stores an empty description as none', async () => {
    const receipt = await createOk(expense({ store: '  Lidl ', description: '   ' }))
    expect(receipt).toMatchObject({ store: 'Lidl', description: null })
  })

  it.each<[string, unknown]>([
    ['a zero amount', expense({ amount: 0 })],
    ['a negative amount', expense({ amount: -100 })],
    ['fractional cents', expense({ amount: 12.5 })],
    ['an amount over 100.000 €', expense({ amount: 10_000_001 })],
    ['no store', expense({ store: '  ' })],
    ['a store name over 60 characters', expense({ store: 'x'.repeat(61) })],
    ['a date in the future', expense({ date: '2999-01-01' })],
    ['a date that does not exist', expense({ date: '2026-02-30' })],
    ['a date before 2000', expense({ date: '1999-12-31' })],
    ['a date with a time', expense({ date: `${TODAY}T10:00` })],
    ['an unknown payer', { ...expense(), payer: 'C' }],
    ['an unknown owner', expense({ owner: 'N' as 'S' })],
    ['a photo source', { ...expense(), source: 'photo' }],
    ['no items', { ...expense(), items: [] }],
    [
      'two items',
      {
        ...expense(),
        items: [
          { name: 'a', priceCents: 620, owner: 'S' },
          { name: 'b', priceCents: 620, owner: 'S' },
        ],
      },
    ],
    ['a total that differs from the amount', { ...expense(), totalCents: 1000 }],
    ['no body', null],
    ['not JSON', 'oops'],
  ])('rejects %s', async (_name, body) => {
    const res = await create(body)
    expect(res.status).toBe(400)
    expect(await errorCode(res)).toBe('invalid_input')
    const { results } = await env.DB.prepare('SELECT id FROM receipts').all()
    expect(results).toEqual([])
  })

  it('requires a session', async () => {
    const res = await api('/receipts', { method: 'POST', body: expense() })
    expect(res.status).toBe(401)
  })

  it('rejects requests from another site', async () => {
    const res = await api('/receipts', {
      method: 'POST',
      body: expense(),
      cookie: cookieA,
      origin: 'https://evil.example',
    })
    expect(res.status).toBe(403)
  })
})

describe('GET /api/receipts', () => {
  it('lists open receipts, newest date first, for both people', async () => {
    const older = await createOk(expense({ store: 'Hofer', date: '2026-11-20' }))
    const newer = await createOk(expense({ store: 'Lidl', date: '2026-11-27' }), cookieB)
    const sameDayLater = await createOk(expense({ store: 'Spar', date: '2026-11-27' }))
    for (const cookie of [cookieA, cookieB]) {
      const res = await api('/receipts?status=open', { cookie })
      expect(res.status).toBe(200)
      const { receipts } = await res.json<{ receipts: ReceiptSummary[] }>()
      expect(receipts.map((r) => r.id)).toEqual([sameDayLater.id, newer.id, older.id])
    }
  })

  it('defaults to open and leaves settled receipts out', async () => {
    const open = await createOk(expense())
    const settled = await createOk(expense({ store: 'Hofer' }))
    await env.DB.prepare(
      "UPDATE receipts SET status = 'settled', settled_at = '2026-11-30T10:00:00.000Z' WHERE id = ?",
    )
      .bind(settled.id)
      .run()

    const openList = await (
      await api('/receipts', { cookie: cookieA })
    ).json<{
      receipts: ReceiptSummary[]
    }>()
    expect(openList.receipts.map((r) => r.id)).toEqual([open.id])

    const settledList = await (
      await api('/receipts?status=settled', { cookie: cookieA })
    ).json<{
      receipts: ReceiptSummary[]
    }>()
    expect(settledList.receipts.map((r) => r.id)).toEqual([settled.id])
  })

  it('rejects an unknown status', async () => {
    const res = await api('/receipts?status=all', { cookie: cookieA })
    expect(res.status).toBe(400)
  })

  it('requires a session', async () => {
    expect((await api('/receipts')).status).toBe(401)
  })
})

describe('GET /api/balance', () => {
  it('is even with no receipts', async () => {
    expect(await balance(cookieA)).toEqual({
      amountCents: 0,
      direction: 'even',
      openCount: 0,
      paidByMeCents: 0,
      paidByOtherCents: 0,
    })
  })

  it('shows the same debt from both sides', async () => {
    await createOk(expense({ amount: 4280, payer: 'A', owner: 'S' })) // B owes 2140
    await createOk(expense({ amount: 1960, payer: 'B', owner: 'A' }), cookieB) // A owes 1960
    await createOk(expense({ amount: 3150, payer: 'A', owner: 'B' })) // B owes 3150

    expect(await balance(cookieA)).toEqual({
      amountCents: 2140 + 3150 - 1960,
      direction: 'owed_to_me',
      openCount: 3,
      paidByMeCents: 4280 + 3150,
      paidByOtherCents: 1960,
    })
    expect(await balance(cookieB)).toEqual({
      amountCents: 2140 + 3150 - 1960,
      direction: 'i_owe',
      openCount: 3,
      paidByMeCents: 1960,
      paidByOtherCents: 4280 + 3150,
    })
  })

  it('ignores settled receipts', async () => {
    const receipt = await createOk(expense({ amount: 1000, owner: 'B' }))
    await env.DB.prepare(
      "UPDATE receipts SET status = 'settled', settled_at = '2026-11-30T10:00:00.000Z' WHERE id = ?",
    )
      .bind(receipt.id)
      .run()
    expect(await balance(cookieA)).toMatchObject({
      amountCents: 0,
      direction: 'even',
      openCount: 0,
    })
  })

  it('requires a session', async () => {
    expect((await api('/balance')).status).toBe(401)
  })
})

describe('GET /api/stores/recent', () => {
  const recent = async () =>
    (await (await api('/stores/recent', { cookie: cookieA })).json<{ stores: string[] }>()).stores

  it('suggests common stores before any are used', async () => {
    expect(await recent()).toEqual(['Lidl', 'Hofer', 'Mercator', 'Müller'])
  })

  it('puts the most used stores first, ignoring case, in the latest spelling', async () => {
    for (const store of ['Tržnica', 'spar', 'Spar', 'SPAR', 'Tržnica', 'Petrol', 'dm', 'Lidl']) {
      await createOk(expense({ store }))
    }
    const stores = await recent()
    expect(stores.slice(0, 2)).toEqual(['SPAR', 'Tržnica'])
    expect(stores).toHaveLength(4)
  })

  it('fills up with common stores without repeating one', async () => {
    await createOk(expense({ store: 'lidl' }))
    expect(await recent()).toEqual(['lidl', 'Hofer', 'Mercator', 'Müller'])
  })

  it('requires a session', async () => {
    expect((await api('/stores/recent')).status).toBe(401)
  })
})
