import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import { balanceFor, MAX_AMOUNT_CENTS, netSettlement, splitReceipt } from '../src/shared/money'
import type {
  BalanceInfo,
  CreateReceiptInput,
  ReceiptDetail,
  ReceiptPage,
  ReceiptSummary,
} from '../src/shared/schemas'
import type { UserId } from '../src/shared/users'
import { SETTLED_PAGE_SIZE } from '../src/worker/routes/receipts'
import { api, createUser, login, ORIGIN } from './helpers'

let cookie: Record<UserId, string>

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookie = {
    A: await login('a@example.test', 'password-a'),
    B: await login('b@example.test', 'password-b'),
  }
})

const TODAY = todayIso()

function expense(
  overrides: Partial<CreateReceiptInput> & { amount?: number; owner?: 'A' | 'B' | 'S' } = {},
) {
  const { amount = 1000, owner = 'S', ...rest } = overrides
  return {
    source: 'manual',
    store: 'Lidl',
    date: TODAY,
    payer: 'A',
    totalCents: amount,
    items: [{ name: rest.store ?? 'Lidl', priceCents: amount, owner }],
    ...rest,
  } satisfies CreateReceiptInput
}

async function add(body: CreateReceiptInput, who: UserId = 'A'): Promise<ReceiptSummary> {
  const res = await api('/receipts', { method: 'POST', body, cookie: cookie[who] })
  expect(res.status).toBe(201)
  return (await res.json<{ receipt: ReceiptSummary }>()).receipt
}

const balance = async (who: UserId) =>
  (await api('/balance', { cookie: cookie[who] })).json<BalanceInfo>()

const settleUp = (
  who: UserId,
  ids: string[],
  expectedAmountCents: number,
  expectedTo: UserId | null,
) =>
  api('/settlements', {
    method: 'POST',
    cookie: cookie[who],
    body: { receiptIds: ids, expectedAmountCents, expectedTo },
  })

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

const count = async (table: string, where = '1 = 1') =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${where}`).first<{
    n: number
  }>())!.n

/** The calendar day after `date` (YYYY-MM-DD). */
function nextDay(date: string): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

describe('receipt input at its limits', () => {
  it('accepts exactly 100.000 € and splits it to the cent', async () => {
    const receipt = await add(expense({ amount: MAX_AMOUNT_CENTS }))
    expect(receipt).toMatchObject({ totalCents: MAX_AMOUNT_CENTS, owedCents: 5_000_000 })
  })

  it('splits a shared 1 cent so the person who did not pay owes it', async () => {
    expect((await add(expense({ amount: 1 }))).owedCents).toBe(1)
    expect(await balance('A')).toMatchObject({ amountCents: 1, direction: 'owed_to_me' })
  })

  it('evens out two shared odd cents paid by each person', async () => {
    await add(expense({ amount: 1, payer: 'A' }))
    await add(expense({ amount: 1, payer: 'B' }), 'B')
    expect(await balance('A')).toMatchObject({ amountCents: 0, direction: 'even' })
    expect(await balance('B')).toMatchObject({ amountCents: 0, direction: 'even' })
  })

  it('accepts the oldest allowed date and today, but not tomorrow in Ljubljana', async () => {
    await add(expense({ date: '2000-01-01' }))
    await add(expense({ date: TODAY }))
    const res = await api('/receipts', {
      method: 'POST',
      cookie: cookie.A,
      body: expense({ date: nextDay(TODAY) }),
    })
    expect(res.status).toBe(400)
  })

  it('accepts a leap day', async () => {
    expect((await add(expense({ date: '2024-02-29' }))).date).toBe('2024-02-29')
  })

  it('takes a store name of exactly 60 characters and a description of 200', async () => {
    const receipt = await add(expense({ store: 'S'.repeat(60), description: 'd'.repeat(200) }))
    expect(receipt.store).toHaveLength(60)
    expect(receipt.description).toHaveLength(200)
    const res = await api('/receipts', {
      method: 'POST',
      cookie: cookie.A,
      body: expense({ description: 'd'.repeat(201) }),
    })
    expect(res.status).toBe(400)
  })

  it('stores accents, emoji and quotes exactly as typed', async () => {
    const store = `Tuš 'Šiška' "č" 🛒`
    const description = "Robert'); DROP TABLE receipts;--"
    const receipt = await add(expense({ store, description }))
    const res = await api(`/receipts/${receipt.id}`, { cookie: cookie.B })
    const { receipt: detail } = await res.json<{ receipt: ReceiptDetail }>()
    expect(detail.store).toBe(store)
    expect(detail.description).toBe(description)
    expect(await count('receipts')).toBe(1)
  })

  it('ignores fields the form does not send, like a forged creator or status', async () => {
    const receipt = await add({
      ...expense(),
      createdBy: 'B',
      status: 'settled',
      owedCents: 1,
    } as CreateReceiptInput)
    expect(receipt).toMatchObject({ createdBy: 'A', status: 'open', owedCents: 500 })
  })

  it('keeps sums exact over many maximum amounts', async () => {
    for (let i = 0; i < 20; i++) await add(expense({ amount: MAX_AMOUNT_CENTS - 1 }))
    // half(9_999_999) = 5_000_000, twenty times.
    expect(await balance('B')).toMatchObject({
      amountCents: 100_000_000,
      direction: 'i_owe',
      paidByOtherCents: 20 * (MAX_AMOUNT_CENTS - 1),
    })
  })
})

describe('malformed requests', () => {
  const raw = (path: string, init: RequestInit) =>
    exports.default.fetch(`${ORIGIN}/api${path}`, {
      ...init,
      headers: {
        Origin: ORIGIN,
        Cookie: cookie.A,
        'Content-Type': 'application/json',
        ...init.headers,
      },
    })

  it.each(['{', '{"source": "manual",', '', 'null', '[]', '"text"', '12'])(
    'answers 400 to the body %j',
    async (body) => {
      const res = await raw('/receipts', { method: 'POST', body })
      expect(res.status).toBe(400)
      expect(await errorCode(res)).toBe('invalid_input')
    },
  )

  it('answers 400, not 500, to a broken settle-up body', async () => {
    const res = await raw('/settlements', { method: 'POST', body: '{"receiptIds": ' })
    expect(res.status).toBe(400)
  })

  it.each([
    ['PUT', '/receipts'],
    ['DELETE', '/receipts'],
    ['POST', '/balance'],
    ['GET', '/settlements'],
  ])('answers %s %s with a JSON 404', async (method, path) => {
    const res = await raw(path, { method })
    expect(res.status).toBe(404)
    expect(await errorCode(res)).toBe('not_found')
  })

  it.each(["' OR 1=1 --", '%00', '..%2F..%2Fetc', 'x'.repeat(500)])(
    'treats the odd receipt id %j as unknown',
    async (id) => {
      const res = await api(`/receipts/${encodeURIComponent(id)}`, { cookie: cookie.A })
      expect(res.status).toBe(404)
    },
  )

  it('rejects a cursor that decodes to the wrong shape', async () => {
    for (const cursor of [btoa('no-separator'), btoa('|'), 'not base64 !!']) {
      const res = await api(`/receipts?status=settled&cursor=${encodeURIComponent(cursor)}`, {
        cookie: cookie.A,
      })
      expect(res.status).toBe(400)
    }
  })
})

describe('sessions at the edges', () => {
  it('refuses a cookie after sign-out, on every route', async () => {
    await api('/auth/logout', { method: 'POST', cookie: cookie.A })
    for (const path of ['/auth/me', '/receipts', '/balance', '/stores/recent']) {
      expect((await api(path, { cookie: cookie.A })).status).toBe(401)
    }
    const res = await api('/receipts', { method: 'POST', cookie: cookie.A, body: expense() })
    expect(res.status).toBe(401)
    expect(await count('receipts')).toBe(0)
  })

  it('keeps the other person signed in when one signs out', async () => {
    await api('/auth/logout', { method: 'POST', cookie: cookie.A })
    expect((await api('/auth/me', { cookie: cookie.B })).status).toBe(200)
  })

  it('rejects an overlong password without checking it', async () => {
    const res = await api('/auth/login', {
      method: 'POST',
      body: { email: 'a@example.test', password: 'x'.repeat(201) },
    })
    expect(res.status).toBe(400)
  })

  it('does not accept a cookie value that only looks like a session', async () => {
    const res = await api('/auth/me', { cookie: 'kd_session=' + 'A'.repeat(43) })
    expect(res.status).toBe(401)
  })
})

describe('settled receipts are locked, however they were settled', () => {
  it('refuses edit, delete and settle on a receipt closed by Poravnaj vse', async () => {
    const r = await add(expense({ amount: 2000 }))
    expect((await settleUp('A', [r.id], 1000, 'A')).status).toBe(201)

    const patch = await api(`/receipts/${r.id}`, {
      method: 'PATCH',
      cookie: cookie.A,
      body: expense({ amount: 1 }),
    })
    expect(patch.status).toBe(409)
    expect((await api(`/receipts/${r.id}`, { method: 'DELETE', cookie: cookie.A })).status).toBe(
      409,
    )
    expect(
      (await api(`/receipts/${r.id}/settle`, { method: 'POST', cookie: cookie.A })).status,
    ).toBe(409)

    const { receipt } = await (
      await api(`/receipts/${r.id}`, { cookie: cookie.B })
    ).json<{
      receipt: ReceiptDetail
    }>()
    expect(receipt).toMatchObject({ status: 'settled', totalCents: 2000 })
    expect(receipt.settledAt).not.toBeNull()
  })

  it('pages through a big settle-up where every receipt has the same settled time', async () => {
    const ids: string[] = []
    for (let i = 0; i < SETTLED_PAGE_SIZE + 5; i++)
      ids.push((await add(expense({ amount: 200 }))).id)
    const net = netSettlement(ids.map(() => ({ payer: 'A' as const, owedCents: 100 })))
    expect((await settleUp('A', ids, net.amountCents, net.to)).status).toBe(201)

    const seen: string[] = []
    let cursor: string | null = null
    do {
      const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      const page: ReceiptPage = await (
        await api(`/receipts?status=settled${query}`, { cookie: cookie.B })
      ).json<ReceiptPage>()
      seen.push(...page.receipts.map((r) => r.id))
      cursor = page.nextCursor
    } while (cursor)
    expect(seen).toHaveLength(ids.length)
    expect(new Set(seen)).toEqual(new Set(ids))
  })
})

describe('two phones at the same moment', () => {
  it('settles the same receipts only once when both confirm at once', async () => {
    const a = await add(expense({ amount: 1000 }))
    const b = await add(expense({ amount: 3000, payer: 'B' }), 'B')
    // B is owed 1500 − 500 = 1000. Two taps (or two phones of B) race.
    const results = await Promise.all([
      settleUp('B', [a.id, b.id], 1000, 'B'),
      settleUp('B', [a.id, b.id], 1000, 'B'),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await count('settlements')).toBe(1)
    expect(await count('receipts', "status = 'settled' AND settlement_id IS NOT NULL")).toBe(2)
  })

  it('keeps a settle-up whole when a single settle of one of its receipts races it', async () => {
    const a = await add(expense({ amount: 1000 }))
    const b = await add(expense({ amount: 600 }))
    const [up, one] = await Promise.all([
      settleUp('A', [a.id, b.id], 800, 'A'),
      api(`/receipts/${a.id}/settle`, { method: 'POST', cookie: cookie.A }),
    ])
    expect([201, 409]).toContain(up.status)
    expect([200, 409]).toContain(one.status)
    expect(up.status === 201 && one.status === 200).toBe(false)
    // Either the settle-up won (both receipts linked to it) or it was refused (none linked).
    const linked = await count('receipts', 'settlement_id IS NOT NULL')
    expect({ settlements: await count('settlements'), linked }).toEqual(
      up.status === 201 ? { settlements: 1, linked: 2 } : { settlements: 0, linked: 0 },
    )
    expect(await count('receipts', "status = 'open'")).toBe(up.status === 201 ? 0 : 1)
  })

  it('never leaves a half-edited receipt when an edit races a settle', async () => {
    const r = await add(expense({ amount: 1000 }))
    const [patch, settle] = await Promise.all([
      api(`/receipts/${r.id}`, {
        method: 'PATCH',
        cookie: cookie.B,
        body: expense({ amount: 4000 }),
      }),
      api(`/receipts/${r.id}/settle`, { method: 'POST', cookie: cookie.A }),
    ])
    expect([200, 409]).toContain(patch.status)
    expect(settle.status).toBe(200)
    const row = (await env.DB.prepare(
      'SELECT total_cents, owed_cents, status FROM receipts',
    ).first<{
      total_cents: number
      owed_cents: number
      status: string
    }>())!
    expect(row.status).toBe('settled')
    expect(row.owed_cents).toBe(
      splitReceipt('A', [{ owner: 'S', priceCents: row.total_cents }]).owed,
    )
    expect(await count('receipt_items')).toBe(1)
  })

  it('creates two receipts when both phones add the same expense (no silent merging)', async () => {
    await Promise.all([add(expense()), add(expense(), 'B')])
    expect(await count('receipts')).toBe(2)
  })
})

describe('the balance stays right through any sequence of actions', () => {
  /** A small deterministic random generator, so a failure can be replayed. */
  function random(seed: number) {
    return () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31
      return seed / 2 ** 31
    }
  }

  it.each([1, 7, 42])('seed %i', async (seed) => {
    const rnd = random(seed)
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!
    const people = ['A', 'B'] as const

    for (let step = 0; step < 40; step++) {
      const action = rnd()
      const open = (
        await (await api('/receipts', { cookie: cookie.A })).json<{ receipts: ReceiptSummary[] }>()
      ).receipts

      if (action < 0.55 || open.length === 0) {
        await add(
          expense({
            amount: 1 + Math.floor(rnd() * 20_000),
            payer: pick(people),
            owner: pick(['A', 'B', 'S'] as const),
          }),
          pick(people),
        )
      } else if (action < 0.7) {
        const r = pick(open)
        await api(`/receipts/${r.id}`, {
          method: 'PATCH',
          cookie: cookie[pick(people)],
          body: expense({
            amount: 1 + Math.floor(rnd() * 20_000),
            payer: pick(people),
            owner: pick(['A', 'B', 'S'] as const),
          }),
        })
      } else if (action < 0.8) {
        const r = pick(open)
        expect(
          (await api(`/receipts/${r.id}`, { method: 'DELETE', cookie: cookie[r.createdBy] }))
            .status,
        ).toBe(204)
      } else if (action < 0.9) {
        const r = pick(open)
        expect(
          (await api(`/receipts/${r.id}/settle`, { method: 'POST', cookie: cookie[r.payer] }))
            .status,
        ).toBe(200)
      } else {
        const chosen = open.filter(() => rnd() < 0.6)
        if (chosen.length > 0) {
          const net = netSettlement(chosen)
          const who = net.to ?? pick(people)
          expect(
            (
              await settleUp(
                who,
                chosen.map((r) => r.id),
                net.amountCents,
                net.to,
              )
            ).status,
          ).toBe(201)
        }
      }

      // After every step: both views agree with each other and with the open receipts.
      const now = (
        await (await api('/receipts', { cookie: cookie.B })).json<{ receipts: ReceiptSummary[] }>()
      ).receipts
      const [ba, bb] = [await balance('A'), await balance('B')]
      expect(ba).toMatchObject(balanceFor('A', now))
      expect(bb).toMatchObject(balanceFor('B', now))
      expect(ba.openCount).toBe(now.length)
      expect(ba.paidByMeCents).toBe(bb.paidByOtherCents)
      expect(ba.settledCount).toBe(await count('receipts', "status = 'settled'"))
      for (const r of now) {
        expect(r.owedCents).toBe(
          splitReceipt(r.payer, [
            { owner: 'A', priceCents: r.aCents },
            { owner: 'B', priceCents: r.bCents },
            { owner: 'S', priceCents: r.sCents },
          ]).owed,
        )
      }
    }
    // Every settlement's receipts add up to its amount.
    const { results } = await env.DB.prepare(
      `SELECT s.amount_cents AS amount, s.to_user AS toUser,
              sum(CASE WHEN r.payer = 'A' THEN r.owed_cents ELSE -r.owed_cents END) AS netForA
       FROM settlements s JOIN receipts r ON r.settlement_id = s.id GROUP BY s.id`,
    ).all<{ amount: number; toUser: UserId | null; netForA: number }>()
    for (const s of results) {
      expect(Math.abs(s.netForA)).toBe(s.amount)
      expect(s.toUser).toBe(s.netForA > 0 ? 'A' : s.netForA < 0 ? 'B' : null)
    }
  })
})
