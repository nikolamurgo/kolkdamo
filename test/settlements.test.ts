import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import type {
  BalanceInfo,
  CreateReceiptInput,
  ReceiptPage,
  ReceiptSummary,
  Settlement,
} from '../src/shared/schemas'
import type { UserId } from '../src/shared/users'
import { settleReceipts } from '../src/worker/routes/settlements'
import { api, createUser, login } from './helpers'

let cookie: Record<UserId, string>

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookie = {
    A: await login('a@example.test', 'password-a'),
    B: await login('b@example.test', 'password-b'),
  }
})

/** A manual expense: `who` records it, `payer` paid, `owner` owns it. */
async function add(
  who: UserId,
  store: string,
  amount: number,
  payer: UserId,
  owner: 'A' | 'B' | 'S',
): Promise<ReceiptSummary> {
  const body: CreateReceiptInput = {
    source: 'manual',
    store,
    date: todayIso(),
    payer,
    totalCents: amount,
    items: [{ name: store, priceCents: amount, owner }],
  }
  const res = await api('/receipts', { method: 'POST', body, cookie: cookie[who] })
  expect(res.status).toBe(201)
  return (await res.json<{ receipt: ReceiptSummary }>()).receipt
}

const settleUp = (
  who: UserId,
  receipts: { id: string }[],
  expectedAmountCents: number,
  expectedTo: UserId | null,
) =>
  api('/settlements', {
    method: 'POST',
    cookie: cookie[who],
    body: { receiptIds: receipts.map((r) => r.id), expectedAmountCents, expectedTo },
  })

const balance = async (who: UserId) =>
  (await api('/balance', { cookie: cookie[who] })).json<BalanceInfo>()

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

const statuses = async () =>
  (
    await env.DB.prepare('SELECT store, status, settlement_id FROM receipts ORDER BY store').all<{
      store: string
      status: string
      settlement_id: string | null
    }>()
  ).results

const settlementCount = async () =>
  (await env.DB.prepare('SELECT count(*) AS n FROM settlements').first<{ n: number }>())!.n

describe('POST /api/settlements (Poravnaj vse)', () => {
  it('lets the receiver settle the selected receipts as one settlement', async () => {
    const lidl = await add('A', 'Lidl', 3790, 'A', 'S') // B owes 1895
    const muller = await add('B', 'Müller', 1260, 'B', 'S') // A owes 630
    const merc = await add('A', 'Mercator', 1575, 'A', 'B') // B owes 1575

    const res = await settleUp('A', [lidl, muller, merc], 1895 - 630 + 1575, 'A')
    expect(res.status).toBe(201)
    const { settlement } = await res.json<{ settlement: Settlement }>()
    expect(settlement).toMatchObject({
      fromUser: 'B',
      toUser: 'A',
      amountCents: 2840,
      confirmedBy: 'A',
      receiptCount: 3,
    })

    const row = await env.DB.prepare('SELECT * FROM settlements').first()
    expect(row).toMatchObject({
      id: settlement.id,
      from_user: 'B',
      to_user: 'A',
      amount_cents: 2840,
      confirmed_by: 'A',
    })
    expect(await statuses()).toEqual(
      ['Lidl', 'Mercator', 'Müller'].map((store) => ({
        store,
        status: 'settled',
        settlement_id: settlement.id,
      })),
    )
    for (const who of ['A', 'B'] as const) {
      expect(await balance(who)).toMatchObject({
        amountCents: 0,
        direction: 'even',
        openCount: 0,
        settledCount: 3,
      })
    }
  })

  it('settles only the selected receipts', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    await add('A', 'Hofer', 2000, 'A', 'B')
    expect((await settleUp('A', [lidl], 1000, 'A')).status).toBe(201)
    expect(await statuses()).toEqual([
      { store: 'Hofer', status: 'open', settlement_id: null },
      { store: 'Lidl', status: 'settled', settlement_id: expect.any(String) },
    ])
    expect(await balance('B')).toMatchObject({ amountCents: 2000, direction: 'i_owe' })
  })

  it('does not let the person who pays confirm', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B') // B owes A
    const res = await settleUp('B', [lidl], 1000, 'A')
    expect(res.status).toBe(403)
    expect(await errorCode(res)).toBe('forbidden')
    expect(await settlementCount()).toBe(0)
    expect((await statuses())[0]!.status).toBe('open')
  })

  it('lets either person confirm when the selection nets to 0 €', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'S') // B owes 500
    const hofer = await add('B', 'Hofer', 1000, 'B', 'S') // A owes 500
    const res = await settleUp('B', [lidl, hofer], 0, null)
    expect(res.status).toBe(201)
    expect((await res.json<{ settlement: Settlement }>()).settlement).toMatchObject({
      fromUser: null,
      toUser: null,
      amountCents: 0,
      confirmedBy: 'B',
    })
    expect(await env.DB.prepare('SELECT * FROM settlements').first()).toMatchObject({
      from_user: null,
      to_user: null,
      amount_cents: 0,
    })
  })

  it('closes receipts where nothing is owed', async () => {
    const own = await add('A', 'Petrol', 5000, 'A', 'A')
    expect((await settleUp('A', [own], 0, null)).status).toBe(201)
    expect((await statuses())[0]!.status).toBe('settled')
  })

  it.each([
    ['a different amount', 999, 'A'],
    ['the other direction', 1000, 'B'],
    ['zero', 0, null],
  ] as const)('refuses when the shown net was %s', async (_name, amount, to) => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    const res = await settleUp('A', [lidl], amount, to)
    expect(res.status).toBe(409)
    expect(await errorCode(res)).toBe('receipts_changed')
    expect(await settlementCount()).toBe(0)
  })

  it('refuses when a receipt was edited after the sheet opened', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    // Bor changes the amount while Ana looks at 10,00 €.
    await api(`/receipts/${lidl.id}`, {
      method: 'PATCH',
      cookie: cookie.B,
      body: {
        source: 'manual',
        store: 'Lidl',
        date: todayIso(),
        payer: 'A',
        totalCents: 400,
        items: [{ name: 'Lidl', priceCents: 400, owner: 'B' }],
      },
    })
    const res = await settleUp('A', [lidl], 1000, 'A')
    expect(res.status).toBe(409)
    expect((await statuses())[0]!.status).toBe('open')
  })

  it('refuses when a selected receipt is already settled or gone, and settles none', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    const hofer = await add('A', 'Hofer', 2000, 'A', 'B')
    await api(`/receipts/${hofer.id}/settle`, { method: 'POST', cookie: cookie.A })

    const settled = await settleUp('A', [lidl, hofer], 3000, 'A')
    expect(settled.status).toBe(409)
    expect(await errorCode(settled)).toBe('receipts_changed')

    const gone = await settleUp('A', [lidl, { id: 'nope' }], 1000, 'A')
    expect(gone.status).toBe(409)

    expect(await settlementCount()).toBe(0)
    expect((await statuses()).find((r) => r.store === 'Lidl')!.status).toBe('open')
  })

  it.each<[string, unknown]>([
    ['no receipts', { receiptIds: [], expectedAmountCents: 0, expectedTo: null }],
    ['a repeated receipt', { receiptIds: ['x', 'x'], expectedAmountCents: 0, expectedTo: null }],
    ['a negative amount', { receiptIds: ['x'], expectedAmountCents: -1, expectedTo: 'A' }],
    ['an unknown person', { receiptIds: ['x'], expectedAmountCents: 1, expectedTo: 'C' }],
    ['no body', null],
  ])('rejects %s', async (_name, body) => {
    const res = await api('/settlements', { method: 'POST', cookie: cookie.A, body })
    expect(res.status).toBe(400)
  })

  it('requires a session and the same site', async () => {
    const body = { receiptIds: ['x'], expectedAmountCents: 0, expectedTo: null }
    expect((await api('/settlements', { method: 'POST', body })).status).toBe(401)
    const foreign = await api('/settlements', {
      method: 'POST',
      body,
      cookie: cookie.A,
      origin: 'https://evil.example',
    })
    expect(foreign.status).toBe(403)
  })

  it('settles more receipts than D1 allows bound parameters', async () => {
    const statements = Array.from({ length: 150 }, (_, i) =>
      env.DB.prepare(
        `INSERT INTO receipts (id, source, store, date, payer, total_cents, a_cents, b_cents,
           s_cents, owed_cents, created_by, created_at, updated_at)
         VALUES (?, 'manual', 'Lidl', '2026-11-01', 'A', 100, 0, 100, 0, 100, 'A', ?, ?)`,
      ).bind(`r${i}`, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z'),
    )
    await env.DB.batch(statements)
    const ids = Array.from({ length: 150 }, (_, i) => ({ id: `r${i}` }))
    expect((await settleUp('A', ids, 15000, 'A')).status).toBe(201)
    expect(await balance('A')).toMatchObject({ openCount: 0, settledCount: 150 })
  })
})

describe('settleReceipts (the all-or-nothing batch)', () => {
  // These run the batch with a net that no longer matches, as if something changed
  // between the check and the write.
  it('writes nothing when the net changed in the meantime', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    const ok = await settleReceipts(env.DB, {
      id: 'stale',
      receiptIds: [lidl.id],
      net: { from: 'B', to: 'A', amountCents: 999 },
      confirmedBy: 'A',
      now: new Date().toISOString(),
    })
    expect(ok).toBe(false)
    expect(await settlementCount()).toBe(0)
    expect((await statuses())[0]).toMatchObject({ status: 'open', settlement_id: null })
  })

  it('rolls back when one receipt was settled in the meantime', async () => {
    const lidl = await add('A', 'Lidl', 1000, 'A', 'B')
    const hofer = await add('A', 'Hofer', 2000, 'A', 'B')
    await api(`/receipts/${hofer.id}/settle`, { method: 'POST', cookie: cookie.A })
    const ok = await settleReceipts(env.DB, {
      id: 'stale',
      receiptIds: [lidl.id, hofer.id],
      net: { from: 'B', to: 'A', amountCents: 3000 },
      confirmedBy: 'A',
      now: new Date().toISOString(),
    })
    expect(ok).toBe(false)
    expect(await settlementCount()).toBe(0)
    expect((await statuses()).find((r) => r.store === 'Lidl')).toMatchObject({
      status: 'open',
      settlement_id: null,
    })
  })
})

describe('integration check #1: the whole money flow for both people', () => {
  it('adds, balances, settles one, settles up the rest, and ends at zero', async () => {
    // 1. Both add receipts.
    const lidl = await add('A', 'Lidl', 4280, 'A', 'S') // B owes 2140
    const petrol = await add('A', 'Petrol', 5000, 'A', 'A') // nobody owes
    const muller = await add('B', 'Müller', 1960, 'B', 'A') // A owes 1960
    const hofer = await add('B', 'Hofer', 3151, 'B', 'S') // A owes 1576 (rounded up)
    const spar = await add('B', 'Spar', 2500, 'A', 'B') // B recorded it, A paid: B owes 2500

    // 2. The balance is the same debt from both sides.
    const net = 2140 + 2500 - 1960 - 1576 // 1104: B owes A
    expect(await balance('A')).toMatchObject({
      amountCents: net,
      direction: 'owed_to_me',
      openCount: 5,
      paidByMeCents: 4280 + 5000 + 2500,
      paidByOtherCents: 1960 + 3151,
    })
    expect(await balance('B')).toMatchObject({
      amountCents: net,
      direction: 'i_owe',
      openCount: 5,
      paidByMeCents: 1960 + 3151,
      paidByOtherCents: 4280 + 5000 + 2500,
    })

    // 3a. Settle one receipt: only its payer can.
    expect(
      (await api(`/receipts/${muller.id}/settle`, { method: 'POST', cookie: cookie.A })).status,
    ).toBe(403)
    expect(
      (await api(`/receipts/${muller.id}/settle`, { method: 'POST', cookie: cookie.B })).status,
    ).toBe(200)
    const afterOne = net + 1960 // A no longer owes the Müller amount
    expect(await balance('B')).toMatchObject({
      amountCents: afterOne,
      direction: 'i_owe',
      openCount: 4,
    })

    // 3b. Settle up the rest: B owes, so B cannot confirm; A receives and confirms.
    const rest = [lidl, petrol, hofer, spar]
    expect((await settleUp('B', rest, afterOne, 'A')).status).toBe(403)
    const res = await settleUp('A', rest, afterOne, 'A')
    expect(res.status).toBe(201)
    expect((await res.json<{ settlement: Settlement }>()).settlement).toMatchObject({
      fromUser: 'B',
      toUser: 'A',
      amountCents: afterOne,
      receiptCount: 4,
    })

    // 4. Both see zero, and every receipt is in Poravnani.
    for (const who of ['A', 'B'] as const) {
      expect(await balance(who)).toMatchObject({
        amountCents: 0,
        direction: 'even',
        openCount: 0,
        settledCount: 5,
      })
      const open = await (
        await api('/receipts?status=open', { cookie: cookie[who] })
      ).json<{
        receipts: ReceiptSummary[]
      }>()
      expect(open.receipts).toEqual([])
      const settled = await (
        await api('/receipts?status=settled', { cookie: cookie[who] })
      ).json<ReceiptPage>()
      expect(settled.receipts.map((r) => r.store).sort()).toEqual([
        'Hofer',
        'Lidl',
        'Müller',
        'Petrol',
        'Spar',
      ])
    }
  })
})
