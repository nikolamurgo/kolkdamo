import type { ReceiptDraft } from '../../src/shared/receipt-draft.ts'

/** The correct values for one photo, written down by a person. */
export interface ExpectedReceipt {
  photo: string
  /** Every name that counts as right. */
  store: string[]
  date: string
  totalCents: number
  /** Prices after discounts. */
  items: { name: string; priceCents: number }[]
}

/**
 * How much a person would have to fix before saving:
 * - ready: everything is right and the names are understandable
 * - small_fixes: the total is right, with at most two other mistakes
 * - unusable: the total is wrong, or there are more mistakes
 */
export type Grade = 'ready' | 'small_fixes' | 'unusable'

export interface Score {
  grade: Grade
  storeOk: boolean
  dateOk: boolean
  totalOk: boolean
  itemsRight: number
  itemsExpected: number
  mistakes: string[]
}

const MAX_SMALL_FIXES = 2
const SAME_NAME = 0.6

export function scoreDraft(expected: ExpectedReceipt, draft: ReceiptDraft): Score {
  const mistakes: string[] = []
  const storeOk = expected.store.some((name) => sameStore(name, draft.store))
  const dateOk = draft.date === expected.date
  const totalOk = draft.totalCents === expected.totalCents
  if (!storeOk) mistakes.push(`store: "${draft.store ?? '–'}" instead of "${expected.store[0]}"`)
  if (!dateOk) mistakes.push(`date: ${draft.date ?? '–'} instead of ${expected.date}`)

  const { right, mistakes: itemMistakes } = compareItems(expected.items, draft.items)
  mistakes.push(...itemMistakes)

  const grade: Grade =
    !totalOk || mistakes.length > MAX_SMALL_FIXES
      ? 'unusable'
      : mistakes.length > 0
        ? 'small_fixes'
        : 'ready'
  if (!totalOk) {
    mistakes.unshift(`total: ${euros(draft.totalCents)} instead of ${euros(expected.totalCents)}`)
  }
  return {
    grade,
    storeOk,
    dateOk,
    totalOk,
    itemsRight: right,
    itemsExpected: expected.items.length,
    mistakes,
  }
}

type Item = { name: string; priceCents: number }

/** Pairs the items up, best matches first: right, then wrong price, then unclear name. */
function compareItems(expected: Item[], read: Item[]): { right: number; mistakes: string[] } {
  const missing = [...expected]
  const extra = [...read]

  const pairUp = (matches: (a: Item, b: Item) => boolean): [Item, Item][] => {
    const pairs: [Item, Item][] = []
    for (const item of [...missing]) {
      const candidates = extra.filter((other) => matches(item, other))
      if (candidates.length === 0) continue
      const best = candidates.reduce((a, b) =>
        similarity(item.name, b.name) > similarity(item.name, a.name) ? b : a,
      )
      missing.splice(missing.indexOf(item), 1)
      extra.splice(extra.indexOf(best), 1)
      pairs.push([item, best])
    }
    return pairs
  }
  const sameName = (a: Item, b: Item) => similarity(a.name, b.name) >= SAME_NAME
  const samePrice = (a: Item, b: Item) => a.priceCents === b.priceCents

  const right = pairUp((a, b) => sameName(a, b) && samePrice(a, b)).length
  const wrongPrice = pairUp(sameName)
  const wrongName = pairUp(samePrice)
  return {
    right,
    mistakes: [
      ...wrongPrice.map(
        ([a, b]) => `price of ${a.name}: ${euros(b.priceCents)} instead of ${euros(a.priceCents)}`,
      ),
      ...wrongName.map(([a, b]) => `name: "${b.name}" instead of "${a.name}"`),
      ...missing.map((item) => `missing: ${item.name} ${euros(item.priceCents)}`),
      ...extra.map((item) => `extra: ${item.name} ${euros(item.priceCents)}`),
    ],
  }
}

function sameStore(expected: string, read: string | null): boolean {
  const [a, b] = [normalize(expected), normalize(read ?? '')]
  return b !== '' && (a.includes(b) || b.includes(a))
}

/** 0 to 1: how many letter pairs two names share, ignoring case, accents and punctuation. */
export function similarity(a: string, b: string): number {
  const [x, y] = [normalize(a), normalize(b)]
  if (x === y) return 1
  const pairs = (text: string) =>
    Array.from({ length: text.length - 1 }, (_, i) => text.slice(i, i + 2))
  const left = x.length > 1 ? pairs(x) : []
  const right = y.length > 1 ? pairs(y) : []
  const total = left.length + right.length
  if (total === 0) return 0
  let shared = 0
  for (const pair of left) {
    const index = right.indexOf(pair)
    if (index === -1) continue
    right.splice(index, 1)
    shared += 1
  }
  return (2 * shared) / total
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

export function euros(cents: number | null): string {
  return cents === null ? '–' : (cents / 100).toFixed(2)
}
