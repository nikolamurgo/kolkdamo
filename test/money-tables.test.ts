import { eq } from 'drizzle-orm'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { splitReceipt } from '../src/shared/money'
import { getDb, schema } from '../src/worker/db'
import { createUser } from './helpers'

const db = () => getDb(env.DB)

/** Drizzle wraps D1 errors; the database's own message is the cause. */
const rejectsWith = (promise: Promise<unknown>, pattern: RegExp) =>
  expect(promise).rejects.toHaveProperty('cause.message', expect.stringMatching(pattern))

type ReceiptRow = typeof schema.receipts.$inferInsert

function receipt(overrides: Partial<ReceiptRow> = {}): ReceiptRow {
  return {
    id: crypto.randomUUID(),
    source: 'manual',
    store: 'Lidl',
    date: '2026-12-01',
    payer: 'A',
    totalCents: 1811,
    aCents: 0,
    bCents: 348,
    sCents: 1463,
    owedCents: 1080,
    createdBy: 'A',
    ...overrides,
  }
}

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password')
  await createUser('B', 'b@example.test', 'password')
})

describe('receipts', () => {
  it('stores a receipt with its items and the frozen split', async () => {
    const items = [
      { owner: 'B' as const, priceCents: 348 },
      { owner: 'S' as const, priceCents: 1463 },
    ]
    const split = splitReceipt('A', items)
    const row = receipt({
      aCents: split.a,
      bCents: split.b,
      sCents: split.s,
      owedCents: split.owed,
    })
    await db().batch([
      db().insert(schema.receipts).values(row),
      db()
        .insert(schema.receiptItems)
        .values(
          items.map((it, position) => ({
            id: crypto.randomUUID(),
            receiptId: row.id,
            position,
            name: `Item ${position}`,
            ...it,
          })),
        ),
    ])

    const saved = await db().query.receipts.findFirst({ where: eq(schema.receipts.id, row.id) })
    expect(saved).toMatchObject({ status: 'open', archived: false, owedCents: 1080 })
    expect(saved!.settledAt).toBeNull()
    const savedItems = await db()
      .select()
      .from(schema.receiptItems)
      .where(eq(schema.receiptItems.receiptId, row.id))
    expect(savedItems).toHaveLength(2)
    expect(savedItems[0]).toMatchObject({ discountCents: 0, quantityText: null })
  })

  it('defaults an item to shared', async () => {
    const row = receipt()
    await db().insert(schema.receipts).values(row)
    await db()
      .insert(schema.receiptItems)
      .values({ id: 'i1', receiptId: row.id, position: 0, name: 'Kruh', priceCents: 249 })
    const [saved] = await db().select().from(schema.receiptItems)
    expect(saved!.owner).toBe('S')
  })

  it.each<[string, Partial<ReceiptRow>]>([
    ['an unknown source', { source: 'scan' as 'manual' }],
    ['a payer that is not a user', { payer: 'C' as 'A' }],
    ['a date with a time', { date: '2026-12-01T10:00' }],
    ['a date in another format', { date: '1.12.2026' }],
    ['negative shared cents', { sCents: -1 }],
    ['negative owed cents', { owedCents: -5 }],
    ['settled without a time', { status: 'settled' }],
    ['open with a settled time', { settledAt: '2026-12-01T10:00:00.000Z' }],
    ['archived while open', { archived: true }],
  ])('rejects %s', async (_name, overrides) => {
    await rejectsWith(db().insert(schema.receipts).values(receipt(overrides)), /constraint failed/)
  })

  it('rejects an item with an unknown owner or a negative discount', async () => {
    const row = receipt()
    await db().insert(schema.receipts).values(row)
    const base = { receiptId: row.id, name: 'x', priceCents: 100 }
    await rejectsWith(
      db()
        .insert(schema.receiptItems)
        .values({ ...base, id: 'i1', position: 0, owner: 'N' as 'S' }),
      /CHECK constraint failed/,
    )
    await rejectsWith(
      db()
        .insert(schema.receiptItems)
        .values({ ...base, id: 'i2', position: 1, discountCents: -10 }),
      /CHECK constraint failed/,
    )
  })

  it('keeps item positions unique per receipt', async () => {
    const row = receipt()
    await db().insert(schema.receipts).values(row)
    const base = { receiptId: row.id, name: 'x', priceCents: 100, position: 0 }
    await db()
      .insert(schema.receiptItems)
      .values({ ...base, id: 'i1' })
    await rejectsWith(
      db()
        .insert(schema.receiptItems)
        .values({ ...base, id: 'i2' }),
      /UNIQUE/,
    )
  })

  it('deletes the items with their receipt', async () => {
    const row = receipt()
    await db().insert(schema.receipts).values(row)
    await db()
      .insert(schema.receiptItems)
      .values({ id: 'i1', receiptId: row.id, position: 0, name: 'x', priceCents: 1 })
    await db().delete(schema.receipts).where(eq(schema.receipts.id, row.id))
    expect(await db().select().from(schema.receiptItems)).toEqual([])
  })

  it('can be archived once settled, keeping only the summary', async () => {
    const row = receipt({ status: 'settled', settledAt: '2026-10-01T10:00:00.000Z' })
    await db().insert(schema.receipts).values(row)
    await db()
      .update(schema.receipts)
      .set({ archived: true, description: null, photoKey: null, ocrRaw: null })
      .where(eq(schema.receipts.id, row.id))
    const saved = await db().query.receipts.findFirst({ where: eq(schema.receipts.id, row.id) })
    expect(saved).toMatchObject({ archived: true, aCents: 0, bCents: 348, sCents: 1463 })
  })
})

describe('settlements', () => {
  type SettlementRow = typeof schema.settlements.$inferInsert
  const settlement = (overrides: Partial<SettlementRow>): SettlementRow => ({
    id: crypto.randomUUID(),
    fromUser: 'B',
    toUser: 'A',
    amountCents: 1080,
    confirmedBy: 'A',
    ...overrides,
  })

  it('links settled receipts to their settlement', async () => {
    const s = settlement({})
    await db().insert(schema.settlements).values(s)
    const row = receipt({
      status: 'settled',
      settledAt: '2026-12-01T10:00:00.000Z',
      settlementId: s.id,
    })
    await db().insert(schema.receipts).values(row)
    const saved = await db().query.receipts.findFirst({ where: eq(schema.receipts.id, row.id) })
    expect(saved?.settlementId).toBe(s.id)
  })

  it('allows a 0 € settlement confirmed by either person', async () => {
    for (const confirmedBy of ['A', 'B'] as const) {
      await db()
        .insert(schema.settlements)
        .values(settlement({ fromUser: null, toUser: null, amountCents: 0, confirmedBy }))
    }
    expect(await db().select().from(schema.settlements)).toHaveLength(2)
  })

  it.each<[string, Partial<SettlementRow>]>([
    ['confirmed by the person who pays', { confirmedBy: 'B' }],
    ['to yourself', { fromUser: 'A', toUser: 'A' }],
    ['a negative amount', { amountCents: -1 }],
    ['an amount with no parties', { fromUser: null, toUser: null }],
    ['0 € with parties', { amountCents: 0 }],
  ])('rejects one %s', async (_name, overrides) => {
    await rejectsWith(
      db().insert(schema.settlements).values(settlement(overrides)),
      /CHECK constraint failed/,
    )
  })

  it('rejects a receipt pointing at a missing settlement', async () => {
    await rejectsWith(
      db()
        .insert(schema.receipts)
        .values(
          receipt({ status: 'settled', settledAt: '2026-12-01T10:00:00.000Z', settlementId: 'x' }),
        ),
      /FOREIGN KEY constraint failed/,
    )
  })
})

describe('lists', () => {
  it('stores a list with items and defaults', async () => {
    await db().insert(schema.lists).values({ id: 'l1', title: 'Lidl nakup', createdBy: 'B' })
    await db()
      .insert(schema.listItems)
      .values({ id: 'li1', listId: 'l1', name: 'Mleko', addedBy: 'B', position: 0 })
    const [list] = await db().select().from(schema.lists)
    const [listItem] = await db().select().from(schema.listItems)
    expect(list).toMatchObject({ status: 'active', dueDate: null, finishedAt: null })
    expect(listItem).toMatchObject({ quantity: 1, unit: 'kos', checkedBy: null })
  })

  it('unlinks receipts when their list is deleted and removes the items', async () => {
    await db().insert(schema.lists).values({ id: 'l1', title: 'Nakup', createdBy: 'A' })
    await db()
      .insert(schema.listItems)
      .values({ id: 'li1', listId: 'l1', name: 'Kruh', addedBy: 'A', position: 0 })
    const row = receipt({ listId: 'l1' })
    await db().insert(schema.receipts).values(row)
    await db().delete(schema.lists).where(eq(schema.lists.id, 'l1'))
    const saved = await db().query.receipts.findFirst({ where: eq(schema.receipts.id, row.id) })
    expect(saved?.listId).toBeNull()
    expect(await db().select().from(schema.listItems)).toEqual([])
  })

  it('allows one receipt per list, and any number without a list', async () => {
    await db().insert(schema.lists).values({ id: 'l1', title: 'Nakup', createdBy: 'A' })
    await db()
      .insert(schema.receipts)
      .values(receipt({ listId: 'l1' }))
    await expect(
      db()
        .insert(schema.receipts)
        .values(receipt({ listId: 'l1' })),
    ).rejects.toThrow()
    await db().insert(schema.receipts).values(receipt())
    await db().insert(schema.receipts).values(receipt())
    expect(await db().$count(schema.receipts)).toBe(3)
  })

  it.each([
    ['a done list without a finish time', { status: 'done' as const }],
    ['a bad due date', { dueDate: 'jutri' }],
  ])('rejects %s', async (_name, overrides) => {
    await rejectsWith(
      db()
        .insert(schema.lists)
        .values({ id: 'l1', title: 'x', createdBy: 'A', ...overrides }),
      /CHECK constraint failed/,
    )
  })

  it.each([
    ['an unknown unit', { unit: 'box' as 'kos' }],
    ['a zero quantity', { quantity: 0 }],
    ['checked without a time', { checkedBy: 'A' as const }],
  ])('rejects an item with %s', async (_name, overrides) => {
    await db().insert(schema.lists).values({ id: 'l1', title: 'x', createdBy: 'A' })
    await rejectsWith(
      db()
        .insert(schema.listItems)
        .values({ id: 'li1', listId: 'l1', name: 'x', addedBy: 'A', position: 0, ...overrides }),
      /CHECK constraint failed/,
    )
  })
})

describe('uploads', () => {
  it('starts unused', async () => {
    await db().insert(schema.uploads).values({ key: 'receipts/x.jpg', createdBy: 'A' })
    const [upload] = await db().select().from(schema.uploads)
    expect(upload).toMatchObject({ used: false, createdBy: 'A' })
  })
})
