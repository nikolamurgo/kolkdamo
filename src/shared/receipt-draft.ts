import { z } from 'zod'
import { isIsoDate, MIN_DATE, todayIso } from './dates.ts'
import { attachDiscounts, MAX_AMOUNT_CENTS, sumDifference, type AttachedItem } from './money.ts'

/**
 * What was read from a receipt photo, before anyone has checked it. It is never saved as it
 * is: a person reviews it first.
 */
export interface ReceiptDraft {
  store: string | null
  /** YYYY-MM-DD */
  date: string | null
  /** What was really paid: the printed total minus student meal vouchers. */
  totalCents: number | null
  items: DraftItem[]
  /** Discounts larger than their item, so not taken off. They must be fixed before saving. */
  skippedDiscounts: SkippedDiscount[]
  warnings: DraftWarning[]
}

export interface SkippedDiscount {
  name: string
  /** As a positive number. */
  cents: number
  /** Index in `items` of the item it was printed under. */
  item: number
}

export interface DraftItem {
  name: string
  quantityText: string | null
  /** After discounts. Negative only for a discount with no item before it. */
  priceCents: number
  /** What was taken off, as a positive number. */
  discountCents: number
}

export type DraftWarning =
  | 'store_missing'
  | 'date_missing'
  | 'total_missing'
  | 'no_items'
  /** The items don't add up to the total. */
  | 'sum_mismatch'
  /** A discount is larger than its item, so it was left out. */
  | 'discount_exceeds_item'
  /** A student voucher fits no item, so it was only taken off the total. */
  | 'voucher_unassigned'

const amount = z.number().int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS)
const positiveAmount = z.number().int().min(0).max(MAX_AMOUNT_CENTS)

/**
 * The receipt exactly as printed. The reader only copies: all arithmetic (discounts,
 * vouchers, the sum check) is done by `toDraft`.
 */
export const printedReceiptSchema = z.object({
  store: z.string().nullable(),
  date: z.string().nullable(),
  total_cents: positiveAmount.nullable(),
  lines: z
    .array(
      z.object({
        name: z.string(),
        quantity: z.number().positive().nullable(),
        quantity_text: z.string().nullable(),
        /** The amount at the end of the line; negative for a discount line. */
        amount_cents: amount,
        /** A discount column on the same line, already taken off `amount_cents`. */
        included_discount_cents: positiveAmount.nullable(),
      }),
    )
    .max(200),
  student_voucher_cents: z.array(positiveAmount).max(20),
})
export type PrintedReceipt = z.infer<typeof printedReceiptSchema>

const MAX_STORE = 60
const MAX_NAME = 120
const MAX_QUANTITY_TEXT = 60

/** Turns the printed receipt into a draft: attaches discounts and vouchers and checks the sum. */
export function toDraft(printed: PrintedReceipt, today = todayIso()): ReceiptDraft {
  const warnings = new Set<DraftWarning>()

  const { items: attached, problems } = attachDiscounts(
    printed.lines.map((line) => ({
      name: clean(line.name, MAX_NAME) ?? '?',
      quantityText: clean(line.quantity_text, MAX_QUANTITY_TEXT),
      priceCents: line.amount_cents,
    })),
  )
  if (problems.length > 0) warnings.add('discount_exceeds_item')
  const skippedDiscounts = problems.map(({ line, item }) => ({
    name: clean(printed.lines[line]!.name, MAX_NAME) ?? '?',
    cents: -printed.lines[line]!.amount_cents,
    item,
  }))

  const vouchers = printed.student_voucher_cents.filter((cents) => cents > 0)
  const quantities = attached.map((item) => printed.lines[item.lines[0]!]!.quantity)
  if (!applyVouchers(attached, quantities, vouchers)) warnings.add('voucher_unassigned')

  const items = attached.map((item) => ({
    name: item.name,
    quantityText: item.quantityText,
    priceCents: item.priceCents,
    discountCents:
      item.discountCents + (printed.lines[item.lines[0]!]!.included_discount_cents ?? 0),
  }))

  const store = clean(printed.store, MAX_STORE)
  const date = validDate(printed.date, today)
  const totalCents = paidTotal(printed.total_cents, vouchers)
  if (!store) warnings.add('store_missing')
  if (!date) warnings.add('date_missing')
  if (totalCents === null) warnings.add('total_missing')
  if (items.length === 0) warnings.add('no_items')
  else if (totalCents !== null) {
    const sum = items.reduce((total, item) => total + item.priceCents, 0)
    if (sumDifference(sum, totalCents) !== 0) warnings.add('sum_mismatch')
  }

  return { store, date, totalCents, items, skippedDiscounts, warnings: [...warnings] }
}

/**
 * Takes each student voucher off one meal. A line with quantity 2 is two meals, so it can take
 * two. Lines that name the voucher or a student menu come first, then the dearest ones.
 * Returns false when a voucher fits no meal.
 */
function applyVouchers(
  items: AttachedItem[],
  quantities: (number | null)[],
  vouchers: number[],
): boolean {
  const meals = items
    .flatMap((item, index) => {
      const quantity = quantities[index] ?? 1
      const count = Number.isInteger(quantity) ? Math.min(quantity, vouchers.length) : 1
      const each = Math.floor(item.priceCents / (Number.isInteger(quantity) ? quantity : 1))
      return Array.from({ length: count }, () => ({ item, each, student: isStudentMeal(item) }))
    })
    .sort((a, b) => Number(b.student) - Number(a.student) || b.each - a.each)

  let allPlaced = true
  for (const voucher of [...vouchers].sort((a, b) => b - a)) {
    const index = meals.findIndex((meal) => meal.each >= voucher)
    if (index === -1) {
      allPlaced = false
      continue
    }
    const [meal] = meals.splice(index, 1)
    meal!.item.priceCents -= voucher
    meal!.item.discountCents += voucher
  }
  return allPlaced
}

function isStudentMeal(item: AttachedItem): boolean {
  return /\bbon\b|[šs]tudent/i.test(item.name)
}

function paidTotal(printedTotal: number | null, vouchers: number[]): number | null {
  if (printedTotal === null) return null
  const paid = printedTotal - vouchers.reduce((sum, cents) => sum + cents, 0)
  return paid >= 0 ? paid : null
}

function validDate(date: string | null, today: string): string | null {
  return date && isIsoDate(date) && date >= MIN_DATE && date <= today ? date : null
}

function clean(text: string | null, max: number): string | null {
  return text?.replace(/\s+/g, ' ').trim().slice(0, max).trim() || null
}
