/**
 * All money is integer cents (EUR). Nothing here uses floating-point amounts.
 *
 * A receipt has a payer (A or B) and items, each owned by A, B or S (shared 50/50).
 * The non-payer owes the payer their own items plus half of the shared items,
 * with the half rounded up: half(1463) = 732.
 */
import type { UserId } from './users'

export const OWNERS = ['A', 'B', 'S'] as const
export type Owner = (typeof OWNERS)[number]

export function isOwner(value: unknown): value is Owner {
  return OWNERS.includes(value as Owner)
}

function assertCents(value: number, name = 'amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a whole number of cents, got ${value}`)
  }
}

/** Half of an amount, rounded half up: 1463 → 732, 1462 → 731. */
export function half(cents: number): number {
  assertCents(cents)
  return Math.floor((cents + 1) / 2)
}

export function otherUser(user: UserId): UserId {
  return user === 'A' ? 'B' : 'A'
}

// ---------------------------------------------------------------- receipts

export interface OwnerTotals {
  a: number
  b: number
  s: number
}

/** Sums item prices (after discounts) per owner. */
export function ownerTotals(items: readonly { owner: Owner; priceCents: number }[]): OwnerTotals {
  const totals: OwnerTotals = { a: 0, b: 0, s: 0 }
  for (const item of items) {
    assertCents(item.priceCents, 'item price')
    if (item.owner === 'A') totals.a += item.priceCents
    else if (item.owner === 'B') totals.b += item.priceCents
    else if (item.owner === 'S') totals.s += item.priceCents
    else throw new RangeError(`unknown owner ${String(item.owner)}`)
  }
  return totals
}

export function totalOf(totals: OwnerTotals): number {
  return totals.a + totals.b + totals.s
}

/** What the person who did not pay owes the payer for one receipt. */
export function owedByOther(payer: UserId, totals: OwnerTotals): number {
  const otherOwn = payer === 'A' ? totals.b : totals.a
  return otherOwn + half(totals.s)
}

/**
 * Each person's share of one receipt. The non-payer carries half(s) (the extra
 * odd cent), exactly as in the debt, so a + b always equals the total spent.
 */
export function personShares(payer: UserId, totals: OwnerTotals): { a: number; b: number } {
  const otherShared = half(totals.s)
  const payerShared = totals.s - otherShared
  return payer === 'A'
    ? { a: totals.a + payerShared, b: totals.b + otherShared }
    : { a: totals.a + otherShared, b: totals.b + payerShared }
}

export type ReceiptProblem =
  { kind: 'negative_owner_total'; owner: Owner } | { kind: 'non_positive_total' }

export interface ReceiptSplit extends OwnerTotals {
  total: number
  owed: number
  /** Saving is blocked while this is not empty. */
  problems: ReceiptProblem[]
}

/** Everything that is stored on a receipt row when it is saved. */
export function splitReceipt(
  payer: UserId,
  items: readonly { owner: Owner; priceCents: number }[],
): ReceiptSplit {
  const totals = ownerTotals(items)
  const total = totalOf(totals)
  const problems: ReceiptProblem[] = []
  for (const owner of OWNERS) {
    if (totals[ownerKey(owner)] < 0) problems.push({ kind: 'negative_owner_total', owner })
  }
  if (total <= 0) problems.push({ kind: 'non_positive_total' })
  return { ...totals, total, owed: owedByOther(payer, totals), problems }
}

function ownerKey(owner: Owner): keyof OwnerTotals {
  return owner === 'A' ? 'a' : owner === 'B' ? 'b' : 's'
}

/** Items total minus the total printed on the receipt; 0 means "Vsota se ujema". */
export function sumDifference(itemsTotalCents: number, receiptTotalCents: number): number {
  assertCents(itemsTotalCents)
  assertCents(receiptTotalCents)
  return itemsTotalCents - receiptTotalCents
}

// ---------------------------------------------------------------- discounts

/** A line as read from a receipt; a negative price is a discount ("Popust", "Lidl Plus"). */
export interface ReceiptLine {
  name: string
  quantityText?: string | null
  priceCents: number
}

export interface AttachedItem {
  name: string
  quantityText: string | null
  /** Price after the attached discounts. */
  priceCents: number
  /** Total discount attached to this item, as a positive number. */
  discountCents: number
  /** Indexes of the input lines that make up this item (the item, then its discounts). */
  lines: number[]
  /** Set only for a discount with no item before it: it stays a separate item, shared by default. */
  defaultOwner?: Owner
}

export type DiscountProblem = { kind: 'discount_exceeds_item'; line: number; item: number }

/**
 * Attaches each discount line to the closest preceding item and lowers its price.
 * A discount with no item before it becomes its own item (negative price, owner S).
 * A discount that would take an item below 0 is reported and not applied.
 */
export function attachDiscounts(lines: readonly ReceiptLine[]): {
  items: AttachedItem[]
  problems: DiscountProblem[]
} {
  const items: AttachedItem[] = []
  const problems: DiscountProblem[] = []
  let lastItem: AttachedItem | undefined
  lines.forEach((line, index) => {
    assertCents(line.priceCents, 'line price')
    if (line.priceCents >= 0) {
      lastItem = {
        name: line.name,
        quantityText: line.quantityText ?? null,
        priceCents: line.priceCents,
        discountCents: 0,
        lines: [index],
      }
      items.push(lastItem)
      return
    }
    if (!lastItem) {
      items.push({
        name: line.name,
        quantityText: line.quantityText ?? null,
        priceCents: line.priceCents,
        discountCents: 0,
        lines: [index],
        defaultOwner: 'S',
      })
      return
    }
    const discount = -line.priceCents
    if (discount > lastItem.priceCents) {
      problems.push({ kind: 'discount_exceeds_item', line: index, item: items.indexOf(lastItem) })
      return
    }
    lastItem.priceCents -= discount
    lastItem.discountCents += discount
    lastItem.lines.push(index)
  })
  return { items, problems }
}

// ---------------------------------------------------------------- balance and settling

export interface OpenDebt {
  payer: UserId
  owedCents: number
}

/** Positive: B owes A. Negative: A owes B. */
function netForA(receipts: readonly OpenDebt[]): number {
  let net = 0
  for (const receipt of receipts) {
    assertCents(receipt.owedCents, 'owed')
    if (receipt.owedCents < 0) throw new RangeError('owed cannot be negative')
    net += receipt.payer === 'A' ? receipt.owedCents : -receipt.owedCents
  }
  return net
}

export type BalanceDirection = 'owed_to_me' | 'i_owe' | 'even'

/** The home balance card as seen by `me`: owed to me, I owe, or even. */
export function balanceFor(
  me: UserId,
  receipts: readonly OpenDebt[],
): { amountCents: number; direction: BalanceDirection } {
  const net = netForA(receipts)
  const mine = me === 'A' ? net : -net
  if (mine === 0) return { amountCents: 0, direction: 'even' }
  return { amountCents: Math.abs(mine), direction: mine > 0 ? 'owed_to_me' : 'i_owe' }
}

export type NetSettlement =
  { from: UserId; to: UserId; amountCents: number } | { from: null; to: null; amountCents: 0 }

/** Who pays whom to settle the given receipts at once. */
export function netSettlement(receipts: readonly OpenDebt[]): NetSettlement {
  const net = netForA(receipts)
  if (net === 0) return { from: null, to: null, amountCents: 0 }
  return net > 0
    ? { from: 'B', to: 'A', amountCents: net }
    : { from: 'A', to: 'B', amountCents: -net }
}

/** Only the person who receives the money confirms; at exactly 0 € either person may. */
export function canConfirmSettlement(settlement: NetSettlement, user: UserId): boolean {
  return settlement.to === null || settlement.to === user
}

// ---------------------------------------------------------------- input

/** 100.000 €: the most a single amount can be. */
export const MAX_AMOUNT_CENTS = 10_000_000

/**
 * Reads an amount typed by a person: "12,40", "12.4", "12", "12,", "1 234,50", "12,40 €".
 * Returns cents, or null when it is not a valid amount (more than 2 decimals, letters,
 * negative, over the maximum).
 */
export function parseAmount(input: string): number | null {
  const text = input.replace(/[\s\u00a0€]/g, '')
  const match = /^(\d{1,6})(?:[.,](\d{0,2}))?$/.exec(text)
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return cents <= MAX_AMOUNT_CENTS ? cents : null
}

// ---------------------------------------------------------------- formatting

export type MoneyLocale = 'sl' | 'en'

const formatters: Record<MoneyLocale, Intl.NumberFormat> = {
  sl: new Intl.NumberFormat('sl-SI', { style: 'currency', currency: 'EUR' }),
  en: new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }),
}

/** 1080 → "10,80 €" (sl) or "€10.80" (en). */
export function formatEur(cents: number, locale: MoneyLocale): string {
  assertCents(cents)
  return formatters[locale].format(cents / 100)
}
