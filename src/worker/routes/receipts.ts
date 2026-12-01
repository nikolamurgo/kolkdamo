import { desc, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { balanceFor, splitReceipt } from '../../shared/money'
import {
  createReceiptSchema,
  receiptStatusSchema,
  type BalanceInfo,
  type ReceiptSummary,
} from '../../shared/schemas'
import { receiptItems, receipts } from '../db/schema'
import { apiError, type AppEnv } from '../http'

/** The columns of a receipt card. */
const summaryColumns = {
  id: receipts.id,
  source: receipts.source,
  store: receipts.store,
  description: receipts.description,
  date: receipts.date,
  payer: receipts.payer,
  totalCents: receipts.totalCents,
  aCents: receipts.aCents,
  bCents: receipts.bCents,
  sCents: receipts.sCents,
  owedCents: receipts.owedCents,
  status: receipts.status,
  settledAt: receipts.settledAt,
  createdBy: receipts.createdBy,
  createdAt: receipts.createdAt,
}

/** How many settled receipts the list shows until paging arrives with the Poravnani tab. */
const SETTLED_LIMIT = 50

export const receiptsApi = new Hono<AppEnv>()

receiptsApi.post('/', async (c) => {
  const parsed = createReceiptSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const input = parsed.data

  // A manual expense is one positive item whose price is the amount.
  const [only] = input.items
  if (input.items.length !== 1 || only!.priceCents <= 0 || input.totalCents !== only!.priceCents) {
    return apiError(c, 400, 'invalid_input')
  }

  const split = splitReceipt(input.payer, input.items)
  if (split.problems.length > 0) return apiError(c, 400, 'invalid_receipt')

  const db = c.var.db
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await db.batch([
    db.insert(receipts).values({
      id,
      source: input.source,
      store: input.store,
      description: input.description,
      date: input.date,
      payer: input.payer,
      totalCents: input.totalCents,
      aCents: split.a,
      bCents: split.b,
      sCents: split.s,
      owedCents: split.owed,
      createdBy: c.var.user.id,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(receiptItems).values(
      input.items.map((item, position) => ({
        id: crypto.randomUUID(),
        receiptId: id,
        position,
        ...item,
      })),
    ),
  ])

  const [receipt] = await db.select(summaryColumns).from(receipts).where(eq(receipts.id, id))
  return c.json({ receipt: receipt as ReceiptSummary }, 201)
})

receiptsApi.get('/', async (c) => {
  const status = receiptStatusSchema.safeParse(c.req.query('status') ?? 'open')
  if (!status.success) return apiError(c, 400, 'invalid_input')

  const query = c.var.db.select(summaryColumns).from(receipts)
  const rows =
    status.data === 'open'
      ? await query
          .where(eq(receipts.status, 'open'))
          .orderBy(desc(receipts.date), desc(receipts.createdAt))
      : await query
          .where(eq(receipts.status, 'settled'))
          .orderBy(desc(receipts.settledAt), desc(receipts.date))
          .limit(SETTLED_LIMIT)
  return c.json({ receipts: rows as ReceiptSummary[] })
})

export const balanceApi = new Hono<AppEnv>()

balanceApi.get('/', async (c) => {
  const me = c.var.user.id
  const open = await c.var.db
    .select({
      payer: receipts.payer,
      owedCents: receipts.owedCents,
      totalCents: receipts.totalCents,
    })
    .from(receipts)
    .where(eq(receipts.status, 'open'))

  const { amountCents, direction } = balanceFor(me, open)
  const paidBy = (mine: boolean) =>
    open.filter((r) => (r.payer === me) === mine).reduce((sum, r) => sum + r.totalCents, 0)
  const body: BalanceInfo = {
    amountCents,
    direction,
    openCount: open.length,
    paidByMeCents: paidBy(true),
    paidByOtherCents: paidBy(false),
  }
  return c.json(body)
})

/** Shown as quick picks until the household has used four stores of its own. */
const DEFAULT_STORES = ['Lidl', 'Hofer', 'Mercator', 'Müller']

/** How many recent receipts the store suggestions look at. */
const STORE_HISTORY = 500

export const storesApi = new Hono<AppEnv>()

storesApi.get('/recent', async (c) => {
  // Counted over the latest receipts: the most used stores (ignoring case), each in the
  // spelling it was last entered with. A household's history is small enough for this.
  const rows = await c.var.db
    .select({ store: receipts.store })
    .from(receipts)
    .orderBy(desc(receipts.createdAt), desc(sql`rowid`))
    .limit(STORE_HISTORY)

  const counts = new Map<string, { store: string; uses: number; latest: number }>()
  rows.forEach(({ store }, index) => {
    const key = store.toLocaleLowerCase('sl')
    const entry = counts.get(key)
    if (entry) entry.uses++
    else counts.set(key, { store, uses: 1, latest: index })
  })
  const stores = [...counts.values()]
    .sort((a, b) => b.uses - a.uses || a.latest - b.latest)
    .slice(0, 4)
    .map((entry) => entry.store)

  for (const fallback of DEFAULT_STORES) {
    if (stores.length >= 4) break
    if (!counts.has(fallback.toLocaleLowerCase('sl'))) stores.push(fallback)
  }
  return c.json({ stores })
})
