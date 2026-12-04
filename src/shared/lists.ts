/** Units a shopping-list item can have (SPEC §6.5). */
export const LIST_UNITS = ['kos', 'kg', 'g', 'l', 'pak.'] as const
export type ListUnit = (typeof LIST_UNITS)[number]

/** The largest amount of one item, and how finely it can be written (0,001). */
export const MAX_LIST_QUANTITY = 9999
export const LIST_QUANTITY_DECIMALS = 3

/** How far ahead a list's due date may be set. */
export const MAX_DUE_DAYS_AHEAD = 730

/** Rounds an amount to the precision the list keeps, so 0.1 + 0.2 stays 0.3. */
export function roundQuantity(quantity: number): number {
  const factor = 10 ** LIST_QUANTITY_DECIMALS
  return Math.round(quantity * factor) / factor
}

/** What one tap on − / + changes: grams go in hundreds, everything else in ones. */
export function quantityStep(unit: ListUnit): number {
  return unit === 'g' ? 100 : 1
}

/** One step up or down from `quantity`, never below one step and never above the limit. */
export function stepQuantity(quantity: number, unit: ListUnit, direction: 1 | -1): number {
  const step = quantityStep(unit)
  if (direction === 1) {
    // From 0,5 kg, + goes to 1, then 2: whole steps.
    const next = Math.floor(quantity / step) * step + step
    return Math.min(roundQuantity(next), MAX_LIST_QUANTITY)
  }
  const next = Math.ceil(quantity / step) * step - step
  return roundQuantity(Math.max(next, step))
}

/** Shopping lists that are due today or earlier are urgent; tomorrow too. */
export function daysUntil(isoDate: string, today: string): number {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)
  return Math.round(ms / 86_400_000)
}

/** The date `days` after `isoDate`, as YYYY-MM-DD. */
export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * The order on Seznam: items still to buy in the order they were added, then the basket with
 * the latest ticked first (so an accidental tick is right there to undo).
 */
export function sortListItems<T extends { position: number; checkedAt: string | null; id: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    if ((a.checkedAt === null) !== (b.checkedAt === null)) return a.checkedAt === null ? -1 : 1
    if (a.checkedAt === null || b.checkedAt === null) return a.position - b.position
    return b.checkedAt.localeCompare(a.checkedAt) || b.position - a.position
  })
}
