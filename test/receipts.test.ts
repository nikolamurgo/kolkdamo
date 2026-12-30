import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import type {
  BalanceInfo,
  CreateReceiptInput,
  ListDetail,
  ListSummary,
  ReceiptDetail,
  ReceiptPage,
  ReceiptSummary,
} from '../src/shared/schemas'
import { SETTLED_PAGE_SIZE } from '../src/worker/routes/receipts'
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
    ['a photo receipt without a photo', { ...expense(), source: 'photo' }],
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
      settledCount: 0,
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
      settledCount: 0,
    })
    expect(await balance(cookieB)).toEqual({
      amountCents: 2140 + 3150 - 1960,
      direction: 'i_owe',
      openCount: 3,
      paidByMeCents: 1960,
      paidByOtherCents: 4280 + 3150,
      settledCount: 0,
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
      settledCount: 1,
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

const settle = (id: string, cookie: string) =>
  api(`/receipts/${id}/settle`, { method: 'POST', cookie })

const edit = (id: string, body: unknown, cookie: string) =>
  api(`/receipts/${id}`, { method: 'PATCH', body, cookie })

const remove = (id: string, cookie: string) => api(`/receipts/${id}`, { method: 'DELETE', cookie })

async function detail(id: string, cookie = cookieA) {
  const res = await api(`/receipts/${id}`, { cookie })
  expect(res.status).toBe(200)
  return (await res.json<{ receipt: ReceiptDetail }>()).receipt
}

const countRows = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n

describe('GET /api/receipts/:id', () => {
  it('returns the receipt with its items to both people', async () => {
    const receipt = await createOk(expense({ amount: 1463 }))
    for (const cookie of [cookieA, cookieB]) {
      expect(await detail(receipt.id, cookie)).toEqual({
        ...receipt,
        archived: false,
        listTitle: null,
        photoKey: null,
        items: [
          {
            id: expect.any(String),
            position: 0,
            name: 'Zelenjava in sadje',
            quantityText: null,
            priceCents: 1463,
            discountCents: 0,
            owner: 'S',
          },
        ],
      })
    }
  })

  it('is 404 for an unknown receipt', async () => {
    const res = await api('/receipts/nope', { cookie: cookieA })
    expect(res.status).toBe(404)
    expect(await errorCode(res)).toBe('not_found')
  })

  it('requires a session', async () => {
    const receipt = await createOk(expense())
    expect((await api(`/receipts/${receipt.id}`)).status).toBe(401)
  })
})

describe('PATCH /api/receipts/:id', () => {
  it('replaces the receipt and recomputes the split', async () => {
    const receipt = await createOk(expense({ amount: 1000, owner: 'S' }))
    const res = await edit(
      receipt.id,
      expense({ amount: 2500, owner: 'B', store: 'Hofer', description: null }),
      cookieA,
    )
    expect(res.status).toBe(200)
    const { receipt: updated } = await res.json<{ receipt: ReceiptSummary }>()
    expect(updated).toMatchObject({
      id: receipt.id,
      store: 'Hofer',
      description: null,
      totalCents: 2500,
      bCents: 2500,
      sCents: 0,
      owedCents: 2500,
      createdBy: 'A',
      createdAt: receipt.createdAt,
    })
    const { items } = await detail(receipt.id)
    expect(items).toMatchObject([{ position: 0, priceCents: 2500, owner: 'B' }])
    expect(await countRows('receipt_items')).toBe(1)
  })

  it('does not mark an edit by the creator', async () => {
    const receipt = await createOk(expense())
    const res = await edit(receipt.id, expense({ amount: 999 }), cookieA)
    expect(await res.json()).toMatchObject({ receipt: { editedBy: null, editedAt: null } })
  })

  it('marks an edit by the other person, and the mark stays', async () => {
    const receipt = await createOk(expense())
    const first = await (
      await edit(receipt.id, expense({ amount: 999 }), cookieB)
    ).json<{
      receipt: ReceiptSummary
    }>()
    expect(first.receipt).toMatchObject({ editedBy: 'B', editedAt: expect.any(String) })

    const second = await (
      await edit(receipt.id, expense({ amount: 888 }), cookieA)
    ).json<{
      receipt: ReceiptSummary
    }>()
    expect(second.receipt).toMatchObject({ editedBy: 'B', editedAt: first.receipt.editedAt })
    expect(second.receipt.totalCents).toBe(888)
  })

  it('lets the payer be changed', async () => {
    const receipt = await createOk(expense({ amount: 1000, owner: 'S', payer: 'A' }))
    const res = await edit(receipt.id, expense({ amount: 1000, owner: 'A', payer: 'B' }), cookieA)
    expect(await res.json()).toMatchObject({ receipt: { payer: 'B', owedCents: 1000 } })
  })

  it('refuses a settled receipt and leaves it unchanged', async () => {
    const receipt = await createOk(expense({ amount: 1000 }))
    expect((await settle(receipt.id, cookieA)).status).toBe(200)
    const res = await edit(receipt.id, expense({ amount: 5000 }), cookieA)
    expect(res.status).toBe(409)
    expect(await errorCode(res)).toBe('receipt_settled')
    const after = await detail(receipt.id)
    expect(after.totalCents).toBe(1000)
    expect(after.items).toMatchObject([{ priceCents: 1000 }])
  })

  it('rejects an invalid body and keeps the old items', async () => {
    const receipt = await createOk(expense({ amount: 1000 }))
    const res = await edit(receipt.id, expense({ amount: 0 }), cookieA)
    expect(res.status).toBe(400)
    expect((await detail(receipt.id)).items).toMatchObject([{ priceCents: 1000 }])
  })

  it('is 404 for an unknown receipt', async () => {
    expect((await edit('nope', expense(), cookieA)).status).toBe(404)
  })
})

describe('DELETE /api/receipts/:id', () => {
  it('lets the creator delete an open receipt with its items', async () => {
    const receipt = await createOk(expense(), cookieB)
    const res = await remove(receipt.id, cookieB)
    expect(res.status).toBe(204)
    expect(await countRows('receipts')).toBe(0)
    expect(await countRows('receipt_items')).toBe(0)
  })

  it('does not let the other person delete it', async () => {
    const receipt = await createOk(expense({ payer: 'B' }))
    const res = await remove(receipt.id, cookieB)
    expect(res.status).toBe(403)
    expect(await errorCode(res)).toBe('forbidden')
    expect(await countRows('receipts')).toBe(1)
  })

  it('refuses a settled receipt', async () => {
    const receipt = await createOk(expense())
    await settle(receipt.id, cookieA)
    const res = await remove(receipt.id, cookieA)
    expect(res.status).toBe(409)
    expect(await countRows('receipts')).toBe(1)
  })

  it('is 404 for an unknown receipt', async () => {
    expect((await remove('nope', cookieA)).status).toBe(404)
  })
})

describe('POST /api/receipts/:id/settle', () => {
  it('lets the payer confirm, which moves it to settled and out of the balance', async () => {
    const receipt = await createOk(expense({ amount: 1000, owner: 'B' }), cookieB)
    const res = await settle(receipt.id, cookieA)
    expect(res.status).toBe(200)
    const { receipt: settled } = await res.json<{ receipt: ReceiptSummary }>()
    expect(settled).toMatchObject({ status: 'settled', settledAt: expect.any(String) })
    expect(await balance(cookieB)).toMatchObject({
      amountCents: 0,
      direction: 'even',
      openCount: 0,
      settledCount: 1,
    })
  })

  it('closes a receipt where nothing is owed', async () => {
    const receipt = await createOk(expense({ owner: 'A' }))
    expect(receipt.owedCents).toBe(0)
    expect((await settle(receipt.id, cookieA)).status).toBe(200)
  })

  it('does not let the person who owes confirm', async () => {
    const receipt = await createOk(expense())
    const res = await settle(receipt.id, cookieB)
    expect(res.status).toBe(403)
    expect(await errorCode(res)).toBe('forbidden')
    expect((await detail(receipt.id)).status).toBe('open')
  })

  it('cannot settle twice', async () => {
    const receipt = await createOk(expense())
    await settle(receipt.id, cookieA)
    const res = await settle(receipt.id, cookieA)
    expect(res.status).toBe(409)
    expect(await errorCode(res)).toBe('receipt_settled')
  })

  it('is 404 for an unknown receipt', async () => {
    expect((await settle('nope', cookieA)).status).toBe(404)
  })

  it('rejects requests from another site', async () => {
    const receipt = await createOk(expense())
    const res = await api(`/receipts/${receipt.id}/settle`, {
      method: 'POST',
      cookie: cookieA,
      origin: 'https://evil.example',
    })
    expect(res.status).toBe(403)
    expect((await detail(receipt.id)).status).toBe('open')
  })
})

describe('GET /api/receipts?status=settled (pages)', () => {
  async function seedSettled(count: number) {
    const statements = []
    for (let i = 0; i < count; i++) {
      const id = `r${String(i).padStart(3, '0')}`
      // Two receipts share each settled time, so the id breaks the tie.
      const settledAt = new Date(Date.UTC(2026, 10, 1, 0, Math.floor(i / 2))).toISOString()
      statements.push(
        env.DB.prepare(
          `INSERT INTO receipts (id, source, store, date, payer, total_cents, a_cents, b_cents,
             s_cents, owed_cents, status, settled_at, created_by, created_at, updated_at)
           VALUES (?, 'manual', 'Lidl', '2026-11-01', 'A', 100, 0, 0, 100, 50, 'settled', ?, 'A', ?, ?)`,
        ).bind(id, settledAt, settledAt, settledAt),
      )
    }
    await env.DB.batch(statements)
  }

  const page = async (cursor?: string) => {
    const query = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
    const res = await api(`/receipts?status=settled${query}`, { cookie: cookieA })
    expect(res.status).toBe(200)
    return res.json<ReceiptPage>()
  }

  it('returns every settled receipt once, newest settlement first', async () => {
    const total = SETTLED_PAGE_SIZE * 2 + 5
    await seedSettled(total)
    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const result = await page(cursor)
      seen.push(...result.receipts.map((r) => r.id))
      cursor = result.nextCursor ?? undefined
      pages++
    } while (cursor)
    expect(pages).toBe(3)
    expect(seen).toHaveLength(total)
    const expected = Array.from({ length: total }, (_, i) => `r${String(i).padStart(3, '0')}`)
    expect(seen).toEqual(expected.reverse())
  })

  it('has no next page when everything fits', async () => {
    await seedSettled(SETTLED_PAGE_SIZE)
    const result = await page()
    expect(result.receipts).toHaveLength(SETTLED_PAGE_SIZE)
    expect(result.nextCursor).toBeNull()
  })

  it('rejects a broken cursor', async () => {
    const res = await api('/receipts?status=settled&cursor=%%%', { cookie: cookieA })
    expect(res.status).toBe(400)
  })
})

describe('receipts for a finished shopping list', () => {
  async function finishedList(title = 'Lidl nakup') {
    const res = await api('/lists', { method: 'POST', body: { title }, cookie: cookieA })
    const { list } = await res.json<{ list: ListSummary }>()
    const done = await api(`/lists/${list.id}/finish`, { method: 'POST', cookie: cookieA })
    expect(done.status).toBe(200)
    return list
  }
  const listOf = async (id: string, cookie = cookieA) =>
    (await (await api(`/lists/${id}`, { cookie })).json<{ list: ListDetail }>()).list

  it('links the receipt to the list both ways', async () => {
    const list = await finishedList()
    const receipt = await createOk(expense({ listId: list.id }), cookieB)
    expect(receipt.listId).toBe(list.id)
    expect((await listOf(list.id)).receiptId).toBe(receipt.id)
    const res = await api('/lists?status=done', { cookie: cookieA })
    const [card] = (await res.json<{ lists: ListSummary[] }>()).lists
    expect(card!.receiptId).toBe(receipt.id)
    expect(await detail(receipt.id)).toMatchObject({ listId: list.id, listTitle: 'Lidl nakup' })
  })

  it('leaves a receipt without a list unlinked', async () => {
    const receipt = await createOk(expense())
    expect(receipt.listId).toBeNull()
    expect(await detail(receipt.id)).toMatchObject({ listId: null, listTitle: null })
  })

  it('refuses an active or unknown list', async () => {
    const res = await api('/lists', { method: 'POST', body: { title: 'Aktiven' }, cookie: cookieA })
    const { list } = await res.json<{ list: ListSummary }>()
    for (const listId of [list.id, 'missing']) {
      const answer = await create(expense({ listId }))
      expect(answer.status).toBe(400)
      expect(await errorCode(answer)).toBe('invalid_input')
    }
    expect(await countRows('receipts')).toBe(0)
  })

  it('allows one receipt per list', async () => {
    const list = await finishedList()
    const first = await createOk(expense({ listId: list.id }))
    const second = await create(expense({ listId: list.id, amount: 500 }), cookieB)
    expect(second.status).toBe(409)
    expect(await errorCode(second)).toBe('list_has_receipt')
    expect((await listOf(list.id)).receiptId).toBe(first.id)
    expect(await countRows('receipts')).toBe(1)
    expect(await countRows('receipt_items')).toBe(1)
  })

  it('saves only one when both phones add a receipt at the same time', async () => {
    const list = await finishedList()
    const answers = await Promise.all([
      create(expense({ listId: list.id })),
      create(expense({ listId: list.id, payer: 'B' }), cookieB),
    ])
    expect(answers.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await countRows('receipts')).toBe(1)
    expect(await countRows('receipt_items')).toBe(1)
  })

  it('frees the list again when its receipt is deleted', async () => {
    const list = await finishedList()
    const receipt = await createOk(expense({ listId: list.id }))
    expect((await remove(receipt.id, cookieA)).status).toBe(204)
    expect((await listOf(list.id)).receiptId).toBeNull()
    const again = await createOk(expense({ listId: list.id }), cookieB)
    expect((await listOf(list.id)).receiptId).toBe(again.id)
  })

  it('keeps the link when the receipt is edited', async () => {
    const list = await finishedList()
    const other = await finishedList('Hofer')
    const receipt = await createOk(expense({ listId: list.id }))
    const res = await edit(receipt.id, expense({ amount: 999, listId: other.id }), cookieB)
    expect(res.status).toBe(200)
    expect(await detail(receipt.id)).toMatchObject({ listId: list.id, totalCents: 999 })
    expect((await listOf(other.id)).receiptId).toBeNull()
  })
})
