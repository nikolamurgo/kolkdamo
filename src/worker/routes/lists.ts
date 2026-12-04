import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { sortListItems } from '../../shared/lists'
import {
  createListItemSchema,
  createListSchema,
  dueDateSchema,
  listStatusSchema,
  updateListItemSchema,
  updateListSchema,
  type ListDetail,
  type ListItem,
  type ListSummary,
} from '../../shared/schemas'
import type { Db } from '../db'
import { listItems, lists } from '../db/schema'
import { apiError, type AppEnv } from '../http'
import { notifyListChanged } from '../live'

/** How many finished lists the history shows. */
export const DONE_LISTS_LIMIT = 50

const summaryColumns = {
  id: lists.id,
  title: lists.title,
  dueDate: lists.dueDate,
  status: lists.status,
  createdBy: lists.createdBy,
  createdAt: lists.createdAt,
  finishedAt: lists.finishedAt,
  // Written out with the table name: Drizzle leaves it off, and a bare `id` would be the item's.
  itemCount: sql<number>`(SELECT count(*) FROM list_items i WHERE i.list_id = lists.id)`,
  checkedCount: sql<number>`(SELECT count(*) FROM list_items i WHERE i.list_id = lists.id AND i.checked_at IS NOT NULL)`,
  // At most one: receipts.list_id is unique.
  receiptId: sql<string | null>`(SELECT r.id FROM receipts r WHERE r.list_id = lists.id)`,
}

const itemColumns = {
  id: listItems.id,
  name: listItems.name,
  quantity: listItems.quantity,
  unit: listItems.unit,
  addedBy: listItems.addedBy,
  checkedBy: listItems.checkedBy,
  checkedAt: listItems.checkedAt,
  position: listItems.position,
  createdAt: listItems.createdAt,
}

async function findList(db: Db, id: string) {
  const [row] = await db.select(summaryColumns).from(lists).where(eq(lists.id, id))
  return row as ListSummary | undefined
}

/** The list with its items, in the order Seznam shows them. */
async function findDetail(db: Db, id: string): Promise<ListDetail | undefined> {
  const list = await findList(db, id)
  if (!list) return undefined
  const items = (await db
    .select(itemColumns)
    .from(listItems)
    .where(eq(listItems.listId, id))) as ListItem[]
  return { ...list, items: sortListItems(items) }
}

async function findItem(db: Db, listId: string, itemId: string) {
  const [row] = await db
    .select(itemColumns)
    .from(listItems)
    .where(and(eq(listItems.id, itemId), eq(listItems.listId, listId)))
  return row as ListItem | undefined
}

/** True while the list can still be changed. Part of every write, so a finished list never is. */
const listIsActive = (listId: string) =>
  sql`EXISTS (SELECT 1 FROM lists WHERE id = ${listId} AND status = 'active')`

export const listsApi = new Hono<AppEnv>()

listsApi.get('/', async (c) => {
  const status = listStatusSchema.safeParse(c.req.query('status') ?? 'active')
  if (!status.success) return apiError(c, 400, 'invalid_input')
  const db = c.var.db
  const rows =
    status.data === 'active'
      ? // The most urgent first; lists without a due date after them, newest first.
        await db
          .select(summaryColumns)
          .from(lists)
          .where(eq(lists.status, 'active'))
          .orderBy(sql`${lists.dueDate} IS NULL`, asc(lists.dueDate), desc(lists.createdAt))
      : await db
          .select(summaryColumns)
          .from(lists)
          .where(eq(lists.status, 'done'))
          .orderBy(desc(lists.finishedAt), desc(lists.id))
          .limit(DONE_LISTS_LIMIT)
  return c.json({ lists: rows as ListSummary[] })
})

listsApi.post('/', async (c) => {
  const parsed = createListSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const db = c.var.db
  const id = crypto.randomUUID()
  await db.insert(lists).values({
    id,
    title: parsed.data.title,
    dueDate: parsed.data.dueDate,
    createdBy: c.var.user.id,
    createdAt: new Date().toISOString(),
  })
  notifyListChanged(c, id)
  return c.json({ list: await findList(db, id) }, 201)
})

listsApi.get('/:id', async (c) => {
  const list = await findDetail(c.var.db, c.req.param('id'))
  if (!list) return apiError(c, 404, 'not_found')
  return c.json({ list })
})

/** Both people may rename a list or change its due date while it is active. */
listsApi.patch('/:id', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const parsed = updateListSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const current = await findList(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.status !== 'active') return apiError(c, 409, 'list_done')

  const { title, dueDate } = parsed.data
  // A due date that has passed may stay; a changed one must be today or later.
  if (
    dueDate !== undefined &&
    dueDate !== null &&
    dueDate !== current.dueDate &&
    !dueDateSchema.safeParse(dueDate).success
  ) {
    return apiError(c, 400, 'invalid_input')
  }
  const updated = await db
    .update(lists)
    .set({
      ...(title !== undefined && { title }),
      ...(dueDate !== undefined && { dueDate }),
    })
    .where(and(eq(lists.id, id), eq(lists.status, 'active')))
    .returning({ id: lists.id })
  if (updated.length === 0) return apiError(c, 409, 'list_done')
  notifyListChanged(c, id)
  return c.json({ list: await findList(db, id) })
})

/**
 * Either person finishes the shopping. Items not bought are removed (they no longer matter);
 * what was in the basket stays as the list's history. A finished list can't change again.
 */
listsApi.post('/:id/finish', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const current = await findList(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.status !== 'active') return apiError(c, 409, 'list_done')

  const now = new Date().toISOString()
  // One transaction: the items are removed only if this request is the one that finished it.
  const [finished] = await db.batch([
    db
      .update(lists)
      .set({ status: 'done', finishedAt: now })
      .where(and(eq(lists.id, id), eq(lists.status, 'active')))
      .returning({ id: lists.id }),
    db
      .delete(listItems)
      .where(
        and(
          eq(listItems.listId, id),
          isNull(listItems.checkedAt),
          sql`EXISTS (SELECT 1 FROM lists WHERE id = ${id} AND finished_at = ${now})`,
        ),
      ),
  ])
  if (finished.length === 0) return apiError(c, 409, 'list_done')
  notifyListChanged(c, id)
  return c.json({ list: await findDetail(db, id) })
})

/** Only the person who made it, and only while it is active; its items go with it. */
listsApi.delete('/:id', async (c) => {
  const db = c.var.db
  const id = c.req.param('id')
  const current = await findList(db, id)
  if (!current) return apiError(c, 404, 'not_found')
  if (current.createdBy !== c.var.user.id) return apiError(c, 403, 'forbidden')
  if (current.status !== 'active') return apiError(c, 409, 'list_done')
  const deleted = await db
    .delete(lists)
    .where(and(eq(lists.id, id), eq(lists.status, 'active')))
    .returning({ id: lists.id })
  if (deleted.length === 0) return apiError(c, 409, 'list_done')
  notifyListChanged(c, id)
  return c.body(null, 204)
})

/** Adds an item at the end of the list. */
listsApi.post('/:id/items', async (c) => {
  const db = c.var.db
  const listId = c.req.param('id')
  const parsed = createListItemSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const list = await findList(db, listId)
  if (!list) return apiError(c, 404, 'not_found')
  if (list.status !== 'active') return apiError(c, 409, 'list_done')

  const id = crypto.randomUUID()
  const { name, quantity, unit } = parsed.data
  // One statement: the next position, and nothing at all if the list was finished meanwhile.
  const result = await db.run(sql`
    INSERT INTO list_items (id, list_id, name, quantity, unit, added_by, position, created_at)
    SELECT ${id}, ${listId}, ${name}, ${quantity}, ${unit}, ${c.var.user.id},
      (SELECT COALESCE(MAX(position), -1) + 1 FROM list_items WHERE list_id = ${listId}),
      ${new Date().toISOString()}
    WHERE ${listIsActive(listId)}`)
  if (result.meta.changes === 0) return apiError(c, 409, 'list_done')
  notifyListChanged(c, listId)
  return c.json({ item: await findItem(db, listId, id) }, 201)
})

/** Either person ticks, unticks or edits any item of an active list. */
listsApi.patch('/:id/items/:itemId', async (c) => {
  const db = c.var.db
  const listId = c.req.param('id')
  const itemId = c.req.param('itemId')
  const parsed = updateListItemSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const list = await findList(db, listId)
  if (!list || !(await findItem(db, listId, itemId))) return apiError(c, 404, 'not_found')
  if (list.status !== 'active') return apiError(c, 409, 'list_done')

  const { checked, name, quantity, unit } = parsed.data
  const me = c.var.user.id
  // Ticking an item that is already ticked keeps who ticked it first, and when.
  const tick =
    checked === undefined
      ? {}
      : checked
        ? {
            checkedBy: sql`COALESCE(${listItems.checkedBy}, ${me})`,
            checkedAt: sql`COALESCE(${listItems.checkedAt}, ${new Date().toISOString()})`,
          }
        : { checkedBy: null, checkedAt: null }
  const updated = await db
    .update(listItems)
    .set({
      ...(name !== undefined && { name }),
      ...(quantity !== undefined && { quantity }),
      ...(unit !== undefined && { unit }),
      ...tick,
    })
    .where(and(eq(listItems.id, itemId), eq(listItems.listId, listId), listIsActive(listId)))
    .returning({ id: listItems.id })
  if (updated.length === 0) {
    return (await findItem(db, listId, itemId))
      ? apiError(c, 409, 'list_done')
      : apiError(c, 404, 'not_found')
  }
  notifyListChanged(c, listId)
  return c.json({ item: await findItem(db, listId, itemId) })
})

listsApi.delete('/:id/items/:itemId', async (c) => {
  const db = c.var.db
  const listId = c.req.param('id')
  const itemId = c.req.param('itemId')
  const list = await findList(db, listId)
  if (!list || !(await findItem(db, listId, itemId))) return apiError(c, 404, 'not_found')
  if (list.status !== 'active') return apiError(c, 409, 'list_done')
  const deleted = await db
    .delete(listItems)
    .where(and(eq(listItems.id, itemId), eq(listItems.listId, listId), listIsActive(listId)))
    .returning({ id: listItems.id })
  if (deleted.length === 0) {
    // Deleted by the other person meanwhile: it is gone either way.
    return (await findItem(db, listId, itemId)) ? apiError(c, 409, 'list_done') : c.body(null, 204)
  }
  notifyListChanged(c, listId)
  return c.body(null, 204)
})
