import { Hono } from 'hono'
import { canConfirmSettlement, netSettlement, type NetSettlement } from '../../shared/money'
import { settleUpSchema, type Settlement } from '../../shared/schemas'
import type { UserId } from '../../shared/users'
import { apiError, type AppEnv } from '../http'

/** Positive when B owes A: the same sign `netSettlement` works with. */
function netForA(net: NetSettlement): number {
  return net.to === 'A' ? net.amountCents : net.to === 'B' ? -net.amountCents : 0
}

/** The selected ids as one JSON value: D1 allows at most 100 bound parameters. */
const SELECTED = 'SELECT value FROM json_each(?1)'

/**
 * Settles `receiptIds` as one settlement, or nothing. The insert only happens while
 * every selected receipt is still open with the net that was checked; otherwise the
 * receipt update points at a settlement that doesn't exist, the foreign key fails and
 * D1 rolls the whole batch back. Returns false when nothing was settled.
 */
export async function settleReceipts(
  db: D1Database,
  input: {
    id: string
    receiptIds: string[]
    net: NetSettlement
    confirmedBy: UserId
    now: string
  },
): Promise<boolean> {
  const ids = JSON.stringify(input.receiptIds)
  try {
    const [insert] = await db.batch([
      db
        .prepare(
          `INSERT INTO settlements (id, from_user, to_user, amount_cents, confirmed_by, created_at)
           SELECT ?2, ?3, ?4, ?5, ?6, ?7
           WHERE (SELECT count(*) FROM receipts WHERE status = 'open' AND id IN (${SELECTED})) = ?8
             AND (SELECT coalesce(sum(CASE WHEN payer = 'A' THEN owed_cents ELSE -owed_cents END), 0)
                  FROM receipts WHERE status = 'open' AND id IN (${SELECTED})) = ?9`,
        )
        .bind(
          ids,
          input.id,
          input.net.from,
          input.net.to,
          input.net.amountCents,
          input.confirmedBy,
          input.now,
          input.receiptIds.length,
          netForA(input.net),
        ),
      db
        .prepare(
          `UPDATE receipts SET status = 'settled', settled_at = ?2, settlement_id = ?3, updated_at = ?2
           WHERE status = 'open' AND id IN (${SELECTED})`,
        )
        .bind(ids, input.now, input.id),
    ])
    return (insert?.meta.changes ?? 0) === 1
  } catch {
    return false
  }
}

export const settlementsApi = new Hono<AppEnv>()

/** Poravnaj vse: only the person who receives the net amount confirms (anyone at 0 €). */
settlementsApi.post('/', async (c) => {
  const parsed = settleUpSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const { receiptIds, expectedAmountCents, expectedTo } = parsed.data
  const me = c.var.user.id

  const { results: open } = await c.env.DB.prepare(
    `SELECT payer, owed_cents AS owedCents FROM receipts
     WHERE status = 'open' AND id IN (${SELECTED})`,
  )
    .bind(JSON.stringify(receiptIds))
    .all<{ payer: UserId; owedCents: number }>()

  // Every selected receipt must still be open, and the net must be the one shown.
  const net = netSettlement(open)
  if (
    open.length !== receiptIds.length ||
    net.amountCents !== expectedAmountCents ||
    net.to !== expectedTo
  ) {
    return apiError(c, 409, 'receipts_changed')
  }
  if (!canConfirmSettlement(net, me)) return apiError(c, 403, 'forbidden')

  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const settled = await settleReceipts(c.env.DB, { id, receiptIds, net, confirmedBy: me, now })
  if (!settled) return apiError(c, 409, 'receipts_changed')

  const settlement: Settlement = {
    id,
    fromUser: net.from,
    toUser: net.to,
    amountCents: net.amountCents,
    confirmedBy: me,
    createdAt: now,
    receiptCount: receiptIds.length,
  }
  return c.json({ settlement }, 201)
})
