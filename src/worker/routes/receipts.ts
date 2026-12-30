import { and, asc, desc, eq, lt, or, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'
import { balanceFor, splitReceipt } from '../../shared/money'
import {
  createReceiptSchema,
  receiptStatusSchema,
  type BalanceInfo,
  type ReceiptDetail,
  type ReceiptPage,
  type ReceiptSummary,
} from '../../shared/schemas'
import type { Db } from '../db'
import { lists, receiptItems, receipts, uploads } from '../db/schema'
import { apiError, type AppEnv } from '../http'
import { notifyListChanged } from '../live'
import { discardPhoto, isFreeUpload } from './uploads'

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
  editedBy: receipts.editedBy,
  editedAt: receipts.editedAt,
  listId: receipts.listId,
}

/** Settled receipts per page of the Poravnani tab. */
export const SETTLED_PAGE_SIZE = 30

/** The receipt as the form sends it, checked and split. Null when it is not valid. */
async function readReceiptBody(c: Context<AppEnv>) {
  const parsed = createReceiptSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return { error: 'invalid_input' as const }
  const input = parsed.data
  // A manual expense is one positive item whose price is the amount.
  const [only] = input.items
  if (input.source === 'manual' && (input.items.length !== 1 || only!.priceCents <= 0)) {
    return { error: 'invalid_input' as const }
  }
  const split = splitReceipt(input.payer, input.items)
  // The total is always what the items add up to, also when the photo said something else.
  if (input.totalCents !== split.total) return { error: 'invalid_input' as const }
  if (split.problems.length > 0) return { error: 'invalid_receipt' as const }
  return { input, split }
}

/** D1 takes at most 100 values per statement, and an item has 8. */
const ITEMS_PER_INSERT = 12

/** The statements that insert a receipt's items, for the same batch as the receipt. */
function insertItems(
  db: Db,
  receiptId: string,
  items: ReturnType<typeof createReceiptSchema.parse>['items'],
) {
  const rows = items.map((item, position) => ({
    id: crypto.randomUUID(),
    receiptId,
    position,
    ...item,
  }))
  const inserts = []
  for (let i = 0; i < rows.length; i += ITEMS_PER_INSERT) {
    inserts.push(db.insert(receiptItems).values(rows.slice(i, i + ITEMS_PER_INSERT)))
  }
  return inserts
}

/** Marks an upload as taken by a receipt, or as free again. A null key matches nothing. */
function markUpload(db: Db, key: string | null, used: boolean) {
  return db
    .update(uploads)
    .set({ used })
    .where(and(eq(uploads.key, key ?? ''), eq(uploads.used, !used)))
}

async function findPhotoKey(db: Db, id: string) {
  const [row] = await db
    .select({ photoKey: receipts.photoKey })
    .from(receipts)
    .where(eq(receipts.id, id))
  return row?.photoKey ?? null
}

async function findSummary(db: Db, id: string) {
  const [row] = await db.select(summaryColumns).from(receipts).where(eq(receipts.id, id))
  return row as ReceiptSummary | undefined
}

/** Cursor for the settled list: the last row's settled time and id. */
function encodeCursor(row: ReceiptSummary): string {
  return btoa(`${row.settledAt}|${row.id}`)
}

function decodeCursor(cursor: string): { settledAt: string; id: string } | null {
  try {
    const [settledAt, id] = atob(cursor).split('|')
    return settledAt && id ? { settledAt, id } : null
  } catch {
    return null
  }
}

export const receiptsApi = new Hono<AppEnv>()

receiptsApi.post('/', async (c) => {
  const body = await readReceiptBody(c)
  if ('error' in body) return apiError(c, 400, body.error!)
  const { input, split } = body

  const db = c.var.db
  const { listId } = input
  // A receipt is linked only to a finished list ("Zaključi in dodaj račun").
  if (listId) {
    const [list] = await db.select({ status: lists.status }).from(lists).where(eq(lists.id, listId))
    if (list?.status !== 'done') return apiError(c, 400, 'invalid_input')
  }
  // Only a photo this person uploaded and no receipt has taken yet.
  const photoKey = input.photoKey ?? null
  if (input.source === 'photo' && !photoKey) return apiError(c, 400, 'invalid_input')
  if (photoKey && !(await isFreeUpload(db, photoKey, c.var.user.id))) {
    return apiError(c, 400, 'invalid_input')
  }
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const saved = db.batch([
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
      listId,
      photoKey,
      ocrProvider: input.source === 'photo' ? input.ocrProvider : null,
      createdBy: c.var.user.id,
      createdAt: now,
      updatedAt: now,
    }),
    ...insertItems(db, id, input.items),
    markUpload(db, photoKey, true),
  ])
  try {
    await saved
  } catch (error) {
    // The other phone added a receipt for this list first (one per list).
    if (listId && (await db.$count(receipts, eq(receipts.listId, listId))) > 0) {
      return apiError(c, 409, 'list_has_receipt')
    }
    // The same photo was saved with another receipt meanwhile.
    if (photoKey && (await db.$count(receipts, eq(receipts.photoKey, photoKey))) > 0) {
      return apiError(c, 400, 'invalid_input')
    }
    throw error
  }
  // The finished list now shows "račun dodan" on the other phone too.
  if (listId) notifyListChanged(c, listId)
  return c.json({ receipt: await findSummary(db, id) }, 201)
})

receiptsApi.get('/', async (c) => {
  const status = receiptStatusSchema.safeParse(c.req.query('status') ?? 'open')
  if (!status.success) return apiError(c, 400, 'invalid_input')
  const db = c.var.db

  if (status.data === 'open') {
    const rows = await db
      .select(summaryColumns)
      .from(receipts)
      .where(eq(receipts.status, 'open'))
      .orderBy(desc(receipts.date), desc(receipts.createdAt))
    return c.json({ receipts: rows as ReceiptSummary[] })
  }

  // Settled: newest settlement first, in pages.
  const cursorText = c.req.query('cursor')
  const cursor = cursorText ? decodeCursor(cursorText) : null
  if (cursorText && !cursor) return apiError(c, 400, 'invalid_input')
  const after = cursor
    ? or(
        lt(receipts.settledAt, cursor.settledAt),
        and(eq(receipts.settledAt, cursor.settledAt), lt(receipts.id, cursor.id)),
      )
    : undefined
  const rows = (await db
    .select(summaryColumns)
    .from(receipts)
    .where(and(eq(receipts.status, 'settled'), after))
    .orderBy(desc(receipts.settledAt), desc(receipts.id))
    .limit(SETTLED_PAGE_SIZE + 1)) as ReceiptSummary[]
  const page = rows.slice(0, SETTLED_PAGE_SIZE)
  const body: ReceiptPage = {
    receipts: page,
    nextCursor: rows.length > SETTLED_PAGE_SIZE ? encodeCursor(page.at(-1)!) : null,
  }
  return c.json(body)
})

receiptsApi.get('/:id', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const [row] = await db
    .select({
      ...summaryColumns,
      archived: receipts.archived,
      listTitle: lists.title,
      photoKey: receipts.photoKey,
    })
    .from(receipts)
    .leftJoin(lists, eq(lists.id, receipts.listId))
    .where(eq(receipts.id, id))
  if (!row) return apiError(c, 404, 'not_found')
  const items = await db
    .select({
      id: receiptItems.id,
      position: receiptItems.position,
      name: receiptItems.name,
      quantityText: receiptItems.quantityText,
      priceCents: receiptItems.priceCents,
      discountCents: receiptItems.discountCents,
      owner: receiptItems.owner,
    })
    .from(receiptItems)
    .where(eq(receiptItems.receiptId, id))
    .orderBy(asc(receiptItems.position))
  const receipt: ReceiptDetail = {
    ...(row as Omit<ReceiptDetail, 'items'>),
    items,
  }
  return c.json({ receipt })
})

/** The receipt's photo, streamed from the private bucket to a signed-in person. */
receiptsApi.get('/:id/photo', async (c) => {
  const key = await findPhotoKey(c.var.db, c.req.param('id'))
  if (!key) return apiError(c, 404, 'not_found')
  const object = await c.env.PHOTOS.get(key, { onlyIf: c.req.raw.headers })
  if (!object) return apiError(c, 404, 'not_found')
  const headers = new Headers({
    'Content-Type': 'image/jpeg',
    'Cache-Control': 'private, max-age=604800',
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    ETag: object.httpEtag,
  })
  // No body: the phone's cached copy (If-None-Match) is still the current one.
  if (!('body' in object)) return new Response(null, { status: 304, headers })
  return new Response(object.body, { headers })
})

/** Either person may edit an open receipt; an edit by the non-creator marks it as edited. */
receiptsApi.patch('/:id', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const current = await findSummary(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.status !== 'open') return apiError(c, 409, 'receipt_settled')

  const body = await readReceiptBody(c)
  if ('error' in body) return apiError(c, 400, body.error!)
  const { input, split } = body
  // A receipt stays what it was made as, and one read from a photo keeps a photo.
  if (input.source !== current.source || (input.source === 'photo' && input.photoKey === null)) {
    return apiError(c, 400, 'invalid_input')
  }

  const me = c.var.user.id
  // Left out keeps the photo, null removes it, a new key replaces it.
  const photo = await findPhotoKey(db, id)
  const nextPhoto = input.photoKey === undefined ? photo : input.photoKey
  const taken = nextPhoto !== photo ? nextPhoto : null
  const released = nextPhoto !== photo ? photo : null
  if (taken && !(await isFreeUpload(db, taken, me))) return apiError(c, 400, 'invalid_input')

  const now = new Date().toISOString()
  const mark = me === current.createdBy ? {} : { editedBy: me, editedAt: now }
  // Guarded by status and photo, so a receipt settled (or given another photo) in the
  // meantime is never changed: the items are then not deleted, the new ones clash on
  // (receipt, position) and the whole batch rolls back.
  const unchanged = sql`${receipts.status} = 'open' AND ${receipts.photoKey} IS ${photo}`
  const stillOpen = and(eq(receipts.id, id), unchanged)
  const batch = db.batch([
    db
      .delete(receiptItems)
      .where(
        and(
          eq(receiptItems.receiptId, id),
          sql`EXISTS (SELECT 1 FROM receipts WHERE id = ${id} AND status = 'open' AND photo_key IS ${photo})`,
        ),
      ),
    ...insertItems(db, id, input.items),
    db
      .update(receipts)
      .set({
        store: input.store,
        description: input.description,
        date: input.date,
        payer: input.payer,
        totalCents: input.totalCents,
        aCents: split.a,
        bCents: split.b,
        sCents: split.s,
        owedCents: split.owed,
        photoKey: nextPhoto,
        updatedAt: now,
        ...mark,
      })
      .where(stillOpen)
      .returning({ id: receipts.id }),
    markUpload(db, taken, true),
    markUpload(db, released, false),
  ])
  const outcome = await batch
    .then(() => 'saved' as const)
    .catch(async (error: unknown) => {
      if ((await findSummary(db, id))?.status !== 'open') return 'settled' as const
      if ((await findPhotoKey(db, id)) !== photo) return 'changed' as const
      if (taken && !(await isFreeUpload(db, taken, me))) return 'photo_taken' as const
      throw error
    })
  if (outcome === 'settled') return apiError(c, 409, 'receipt_settled')
  if (outcome === 'changed') return apiError(c, 409, 'receipts_changed')
  if (outcome === 'photo_taken') return apiError(c, 400, 'invalid_input')
  if (released) await discardPhoto(c, released)
  return c.json({ receipt: await findSummary(db, id) })
})

/** Only the person who created it, and only while it is open. */
receiptsApi.delete('/:id', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const current = await findSummary(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.createdBy !== c.var.user.id) return apiError(c, 403, 'forbidden')
  if (current.status !== 'open') return apiError(c, 409, 'receipt_settled')
  // Its photo is let go in the same transaction, then deleted.
  const [, deleted] = await db.batch([
    db
      .update(uploads)
      .set({ used: false })
      .where(
        sql`${uploads.key} = (SELECT photo_key FROM receipts WHERE id = ${id} AND status = 'open')`,
      ),
    db
      .delete(receipts)
      .where(and(eq(receipts.id, id), eq(receipts.status, 'open')))
      .returning({ id: receipts.id, photoKey: receipts.photoKey }),
  ])
  if (deleted.length === 0) return apiError(c, 409, 'receipt_settled')
  if (deleted[0]!.photoKey) await discardPhoto(c, deleted[0]!.photoKey)
  // Its list can get a receipt again ("Dodaj račun").
  if (current.listId) notifyListChanged(c, current.listId)
  return c.body(null, 204)
})

/** The payer confirms they were paid (or closes a receipt where nothing is owed). */
receiptsApi.post('/:id/settle', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const current = await findSummary(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.payer !== c.var.user.id) return apiError(c, 403, 'forbidden')
  if (current.status !== 'open') return apiError(c, 409, 'receipt_settled')
  const now = new Date().toISOString()
  const settled = await db
    .update(receipts)
    .set({ status: 'settled', settledAt: now, updatedAt: now })
    .where(and(eq(receipts.id, id), eq(receipts.status, 'open')))
    .returning({ id: receipts.id })
  if (settled.length === 0) return apiError(c, 409, 'receipt_settled')
  return c.json({ receipt: await findSummary(db, id) })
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
  const [settled] = await c.var.db
    .select({ count: sql<number>`count(*)` })
    .from(receipts)
    .where(eq(receipts.status, 'settled'))

  const { amountCents, direction } = balanceFor(me, open)
  const paidBy = (mine: boolean) =>
    open.filter((r) => (r.payer === me) === mine).reduce((sum, r) => sum + r.totalCents, 0)
  const body: BalanceInfo = {
    amountCents,
    direction,
    openCount: open.length,
    paidByMeCents: paidBy(true),
    paidByOtherCents: paidBy(false),
    settledCount: settled?.count ?? 0,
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
